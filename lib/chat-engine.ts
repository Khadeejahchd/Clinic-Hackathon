import { getSql } from "./db";
import {
  formatFullDate,
  formatFullDateTime,
  getClinicToday,
} from "./clinic-config";
import {
  confirmPendingAction,
  dismissPendingForUser,
} from "./confirm";
import {
  extractChatIntent,
  type ChatIntent,
  type DraftState,
  type ExtractedIntent,
  type PatientApptContext,
} from "./ai";
import {
  findNearestFreeSlots,
  formatDoctorWorkingDays,
  getAllDoctors,
  getFreeSlotsForDate,
  validateScheduleRules,
  validateSlotRequest,
  type DoctorInfo,
  type SlotOption,
} from "./slots";

export interface PendingCardMeta {
  id: number;
  action: "book" | "reschedule" | "cancel";
  doctorId: string;
  doctorName: string;
  doctorSpecialty: string;
  date: string;
  time: string;
  dateLabel: string;
  oldDoctorName?: string;
  oldDateLabel?: string;
}

export interface ChatMessageMeta {
  pending?: PendingCardMeta;
  slots?: SlotOption[];
}

export interface ChatTurnResult {
  message: {
    id: number;
    role: "assistant";
    content: string;
    meta: ChatMessageMeta | null;
  };
  pending: PendingCardMeta | null;
  refreshAppointments: boolean;
}

const EMERGENCY_PATTERNS = [
  /\bchest\s*pain\b/i,
  /\bcan'?t\s*breathe\b/i,
  /\bcannot\s*breathe\b/i,
  /\bdifficulty\s*breathing\b/i,
  /\bshortness\s*of\s*breath\b/i,
  /\bsaans\b/i,
  /\bunconscious\b/i,
  /\bheart\s*attack\b/i,
  /\bdil\s*ka\s*dora\b/i,
];

const CONFIRM_PHRASES = new Set([
  "yes",
  "yes please",
  "yeah",
  "yep",
  "haan",
  "han",
  "haan ji",
  "hanji",
  "confirm",
  "please confirm",
  "kar do",
  "kardo",
  "haan kar do",
  "yes confirm",
  "ok confirm",
]);

const DROP_PHRASES = new Set([
  "no",
  "no thanks",
  "nope",
  "nahi",
  "nahin",
  "leave it",
  "cancel",
  "cancel it",
  "drop it",
  "never mind",
  "nevermind",
  "mat karo",
  "rehne do",
]);

export function isEmergencyText(text: string): boolean {
  return EMERGENCY_PATTERNS.some((re) => re.test(text));
}

function normalizePhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function saveMessage(
  userId: string,
  role: "user" | "assistant",
  content: string,
  meta: ChatMessageMeta | null = null
): Promise<number> {
  const sql = getSql();
  const rows = await sql`
    INSERT INTO messages (user_id, role, content, meta)
    VALUES (${userId}, ${role}, ${content}, ${meta ? JSON.stringify(meta) : null}::jsonb)
    RETURNING id
  `;
  return Number(rows[0].id);
}

async function saveDraft(userId: string, draft: DraftState): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO drafts (user_id, data, updated_at)
    VALUES (${userId}, ${JSON.stringify(draft)}::jsonb, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      data = EXCLUDED.data,
      updated_at = NOW()
  `;
}

async function clearDraft(userId: string): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM drafts WHERE user_id = ${userId}`;
}

async function createPendingRow(params: {
  userId: string;
  action: "book" | "reschedule" | "cancel";
  doctor: DoctorInfo;
  appointmentId: number | null;
  date: string;
  time: string;
  oldDoctor?: DoctorInfo | null;
  oldDate?: string | null;
  oldTime?: string | null;
}): Promise<PendingCardMeta> {
  const sql = getSql();
  await sql`DELETE FROM pending WHERE user_id = ${params.userId}`;
  const rows = await sql`
    INSERT INTO pending (
      user_id, action, doctor_id, appointment_id, date, time,
      old_doctor_id, old_date, old_time, reason
    )
    VALUES (
      ${params.userId},
      ${params.action},
      ${params.doctor.id},
      ${params.appointmentId},
      ${params.date},
      ${params.time},
      ${params.oldDoctor ? params.oldDoctor.id : null},
      ${params.oldDate ?? null},
      ${params.oldTime ?? null},
      ''
    )
    RETURNING id
  `;
  return {
    id: Number(rows[0].id),
    action: params.action,
    doctorId: params.doctor.id,
    doctorName: params.doctor.name,
    doctorSpecialty: params.doctor.specialty,
    date: params.date,
    time: params.time,
    dateLabel: formatFullDateTime(params.date, params.time),
    oldDoctorName: params.oldDoctor?.name,
    oldDateLabel:
      params.oldDate && params.oldTime
        ? formatFullDateTime(params.oldDate, params.oldTime)
        : undefined,
  };
}

function formatApptsList(appts: PatientApptContext[]): string {
  if (appts.length === 0) {
    return "You currently have no booked appointments.";
  }
  const lines = appts.map(
    (a, idx) =>
      `${idx + 1}. ${a.doctor_name} on ${formatFullDateTime(a.date, a.time)}`
  );
  return `Your upcoming appointments:\n${lines.join("\n")}`;
}

function formatDoctorsList(doctors: DoctorInfo[]): string {
  return doctors
    .map(
      (d) =>
        `• ${d.name} (${d.specialty}) — ${formatDoctorWorkingDays(d)}, ${d.start_time}–${d.end_time}`
    )
    .join("\n");
}

function toSlotOptions(doctor: DoctorInfo, date: string, times: string[]): SlotOption[] {
  return times.map((t) => ({
    doctorId: doctor.id,
    doctorName: doctor.name,
    date,
    time: t,
    label: formatFullDateTime(date, t),
  }));
}

async function assistantReply(
  userId: string,
  content: string,
  meta: ChatMessageMeta | null = null,
  refreshAppointments = false
): Promise<ChatTurnResult> {
  const id = await saveMessage(userId, "assistant", content, meta);
  return {
    message: { id, role: "assistant", content, meta },
    pending: meta?.pending ?? null,
    refreshAppointments,
  };
}

export async function loadPatientAppointments(
  userId: string
): Promise<PatientApptContext[]> {
  const sql = getSql();
  const rows = await sql`
    SELECT a.id, a.doctor_id, d.name AS doctor_name, a.date, a.time, a.status
    FROM appointments a
    JOIN doctors d ON d.id = a.doctor_id
    WHERE a.patient_id = ${userId} AND a.status = 'BOOKED'
    ORDER BY a.date ASC, a.time ASC
  `;
  return rows.map((r) => ({
    id: Number(r.id),
    doctor_id: String(r.doctor_id),
    doctor_name: String(r.doctor_name),
    date: String(r.date),
    time: String(r.time),
    status: String(r.status),
  }));
}

function mergeWithDraft(
  ai: ExtractedIntent,
  draft: DraftState
): {
  intent: ChatIntent;
  doctor: "nadia" | "kashif" | "amna" | null;
  appointment_id: number | null;
  date: string | null;
  time: string | null;
} {
  const transactional = new Set<ChatIntent>([
    "book",
    "reschedule",
    "cancel",
    "availability",
  ]);

  let intent: ChatIntent = ai.intent;
  if (intent === "followup") {
    intent = draft.intent && transactional.has(draft.intent) ? draft.intent : "book";
  }

  // If the user started a completely different transactional intent, don't mix old draft fields.
  const canInheritDraft =
    ai.intent === "followup" ||
    !draft.intent ||
    draft.intent === intent ||
    (draft.intent === "availability" && intent === "book");

  let doctor = ai.doctor ?? (canInheritDraft ? draft.doctor ?? null : null);
  const appointment_id =
    ai.appointment_id ?? (canInheritDraft ? draft.appointment_id ?? null : null);
  let date = ai.date ?? (canInheritDraft ? draft.date ?? null : null);
  const time = ai.time ?? (canInheritDraft ? draft.time ?? null : null);

  // If time matches an offered slot and the user didn't explicitly give a different date, use that slot's date.
  if (
    canInheritDraft &&
    time &&
    time !== "same" &&
    Array.isArray(draft.offeredSlots) &&
    draft.offeredSlots.length > 0 &&
    !ai.date
  ) {
    const matched = draft.offeredSlots.find(
      (s) => s.time === time && (!ai.doctor || s.doctorId === ai.doctor)
    );
    if (matched) {
      date = matched.date;
      if (
        matched.doctorId === "nadia" ||
        matched.doctorId === "kashif" ||
        matched.doctorId === "amna"
      ) {
        doctor = matched.doctorId;
      }
    }
  }

  return { intent, doctor, appointment_id, date, time };
}

export async function processPatientChatTurn(
  userId: string,
  rawMessage: string,
  onStatus: (text: string) => void
): Promise<ChatTurnResult> {
  const sql = getSql();
  const message = rawMessage.trim();

  // Save the user's chat message first.
  await saveMessage(userId, "user", message);

  // 1. Emergency words (checked before AI)
  if (isEmergencyText(message)) {
    onStatus("Checking emergency guidance...");
    await sql`DELETE FROM pending WHERE user_id = ${userId}`;
    await clearDraft(userId);
    return assistantReply(
      userId,
      "If you are having chest pain, difficulty breathing, unconsciousness, or a possible heart attack, please call 1122 immediately or go to the nearest emergency room right now. No booking has been made."
    );
  }

  // 2. Check active pending confirmation
  const pendingRows = await sql`
    SELECT * FROM pending
    WHERE user_id = ${userId}
    ORDER BY id DESC
    LIMIT 1
  `;

  if (pendingRows.length > 0) {
    const pendingRow = pendingRows[0];
    const norm = normalizePhrase(message);

    if (CONFIRM_PHRASES.has(norm)) {
      onStatus("Confirming your appointment...");
      const res = await confirmPendingAction(userId, Number(pendingRow.id));
      if (!res.ok) {
        return assistantReply(userId, res.error, null, false);
      }
      // confirmPendingAction already inserted the confirmation message into messages.
      const latestMsgRows = await sql`
        SELECT id FROM messages WHERE user_id = ${userId} ORDER BY id DESC LIMIT 1
      `;
      return {
        message: {
          id: Number(latestMsgRows[0]?.id ?? 0),
          role: "assistant",
          content: res.message,
          meta: null,
        },
        pending: null,
        refreshAppointments: true,
      };
    }

    if (DROP_PHRASES.has(norm)) {
      onStatus("Cancelling pending request...");
      await dismissPendingForUser(userId, Number(pendingRow.id));
      return assistantReply(
        userId,
        "Okay, I've cancelled that request. Nothing was changed."
      );
    }

    // Any other message drops the old pending item and proceeds to AI.
    await sql`DELETE FROM pending WHERE user_id = ${userId}`;
  }

  // 3. Call AI for intent extraction
  onStatus("Understanding your request...");
  const [doctors, bookedAppts, draftRows] = await Promise.all([
    getAllDoctors(),
    loadPatientAppointments(userId),
    sql`SELECT data FROM drafts WHERE user_id = ${userId} LIMIT 1`,
  ]);
  const doctorMap = new Map(doctors.map((d) => [d.id, d]));
  const draft: DraftState = (draftRows[0]?.data as DraftState) || {};

  const ai = await extractChatIntent(message, doctors, bookedAppts, draft);

  // Non-transactional intents handled right away
  if (ai.intent === "emergency") {
    await clearDraft(userId);
    return assistantReply(
      userId,
      "If you are having chest pain, difficulty breathing, unconsciousness, or a possible heart attack, please call 1122 immediately or go to the nearest emergency room right now. No booking has been made."
    );
  }

  if (ai.intent === "privacy") {
    onStatus("Checking privacy policy...");
    return assistantReply(
      userId,
      `For patient privacy, I cannot share other patients' appointments or doctor schedules. Here is your own schedule:\n\n${formatApptsList(bookedAppts)}`
    );
  }

  if (ai.intent === "medical") {
    return assistantReply(
      userId,
      "I am a clinic booking assistant and cannot provide medical diagnoses, medicine names, or dosages. Please book a consultation with one of our doctors if you would like medical advice."
    );
  }

  if (ai.intent === "my_appointments") {
    onStatus("Checking your appointments...");
    return assistantReply(userId, formatApptsList(bookedAppts));
  }

  if (ai.intent === "list_doctors") {
    return assistantReply(
      userId,
      `Here are our doctors at ShifaCare Family Clinic:\n${formatDoctorsList(doctors)}`
    );
  }

  if (ai.intent === "other") {
    return assistantReply(
      userId,
      `I can help you book, reschedule, or cancel an appointment, or check doctor availability at ShifaCare Family Clinic.\n\nDoctors:\n${formatDoctorsList(doctors)}`
    );
  }

  // 4. Merge with saved draft
  const merged = mergeWithDraft(ai, draft);
  const doctor = merged.doctor ? doctorMap.get(merged.doctor) ?? null : null;

  // Emit specific loading status before DB availability checks
  if (doctor && merged.date) {
    onStatus(
      `Checking ${doctor.name}'s availability on ${formatFullDate(merged.date)}...`
    );
  } else if (doctor) {
    onStatus(`Checking ${doctor.name}'s schedule...`);
  } else if (merged.intent === "cancel" || merged.intent === "reschedule") {
    onStatus("Checking your appointments...");
  } else {
    onStatus("Checking clinic schedule...");
  }

  // 5 & 6. Execute deterministic booking / reschedule / cancel / availability logic
  if (merged.intent === "cancel") {
    if (bookedAppts.length === 0) {
      await clearDraft(userId);
      return assistantReply(userId, "You have no booked appointments to cancel.");
    }

    let target: PatientApptContext | undefined;
    if (merged.appointment_id) {
      target = bookedAppts.find((a) => a.id === merged.appointment_id);
    }
    if (!target && bookedAppts.length === 1) {
      target = bookedAppts[0];
    }
    if (!target) {
      const filtered = bookedAppts.filter(
        (a) =>
          (!merged.doctor || a.doctor_id === merged.doctor) &&
          (!merged.date || a.date === merged.date)
      );
      if (filtered.length === 1) {
        target = filtered[0];
      }
    }

    if (!target) {
      await saveDraft(userId, { intent: "cancel" });
      return assistantReply(
        userId,
        `You have multiple booked appointments. Which one would you like to cancel?\n\n${formatApptsList(bookedAppts)}`
      );
    }

    const doc = doctorMap.get(target.doctor_id)!;
    const pendingCard = await createPendingRow({
      userId,
      action: "cancel",
      doctor: doc,
      appointmentId: target.id,
      date: target.date,
      time: target.time,
    });
    await clearDraft(userId);
    return assistantReply(
      userId,
      `Please confirm if you want to cancel your appointment with ${doc.name} on ${formatFullDateTime(target.date, target.time)}.`,
      { pending: pendingCard }
    );
  }

  if (merged.intent === "reschedule") {
    if (bookedAppts.length === 0) {
      await clearDraft(userId);
      return assistantReply(
        userId,
        "You have no active appointments to reschedule. Would you like to book a new appointment?"
      );
    }

    let target: PatientApptContext | undefined;
    if (merged.appointment_id) {
      target = bookedAppts.find((a) => a.id === merged.appointment_id);
    }
    if (!target && bookedAppts.length === 1) {
      target = bookedAppts[0];
    }
    if (!target && merged.doctor) {
      const byDoc = bookedAppts.filter((a) => a.doctor_id === merged.doctor);
      if (byDoc.length === 1) target = byDoc[0];
    }

    if (!target) {
      await saveDraft(userId, {
        intent: "reschedule",
        date: merged.date,
        time: merged.time,
      });
      return assistantReply(
        userId,
        `You have multiple booked appointments. Which one would you like to reschedule?\n\n${formatApptsList(bookedAppts)}`
      );
    }

    // Reschedule keeps the doctor unless explicitly changed
    const targetDoctorId = merged.doctor ?? target.doctor_id;
    const targetDoc = doctorMap.get(targetDoctorId) ?? doctorMap.get(target.doctor_id)!;
    const oldDoc = doctorMap.get(target.doctor_id)!;

    let resolvedTime = merged.time;
    if (resolvedTime === "same") {
      resolvedTime = target.time;
    }

    if (!merged.date) {
      await saveDraft(userId, {
        intent: "reschedule",
        appointment_id: target.id,
        doctor: targetDoc.id as "nadia" | "kashif" | "amna",
        time: resolvedTime,
      });
      return assistantReply(
        userId,
        `What new date would you like for your appointment with ${targetDoc.name}? (${formatDoctorWorkingDays(targetDoc)}, ${targetDoc.start_time}–${targetDoc.end_time})`
      );
    }

    if (!resolvedTime) {
      const freeTimes = await getFreeSlotsForDate(
        targetDoc,
        merged.date,
        target.id
      );
      if (freeTimes.length > 0) {
        const slots = toSlotOptions(targetDoc, merged.date, freeTimes);
        await saveDraft(userId, {
          intent: "reschedule",
          appointment_id: target.id,
          doctor: targetDoc.id as "nadia" | "kashif" | "amna",
          date: merged.date,
          offeredSlots: slots.map((s) => ({
            doctorId: s.doctorId,
            date: s.date,
            time: s.time,
          })),
        });
        return assistantReply(
          userId,
          `Here are the free times with ${targetDoc.name} on ${formatFullDate(merged.date)}. Please pick one:`,
          { slots }
        );
      }

      const ruleCheck = validateScheduleRules(
        targetDoc,
        merged.date,
        targetDoc.start_time
      );
      const nearest = await findNearestFreeSlots(
        targetDoc,
        merged.date,
        target.time,
        4,
        target.id
      );
      await saveDraft(userId, {
        intent: "reschedule",
        appointment_id: target.id,
        doctor: targetDoc.id as "nadia" | "kashif" | "amna",
        date: merged.date,
        offeredSlots: nearest.map((s) => ({
          doctorId: s.doctorId,
          date: s.date,
          time: s.time,
        })),
      });
      const reasonMsg = !ruleCheck.ok
        ? ruleCheck.message
        : `${targetDoc.name} has no free slots on ${formatFullDate(merged.date)}.`;
      return assistantReply(
        userId,
        `${reasonMsg} Here are the nearest available slots:`,
        { slots: nearest }
      );
    }

    const slotCheck = await validateSlotRequest(
      targetDoc,
      merged.date,
      resolvedTime,
      { excludeAppointmentId: target.id }
    );
    if (!slotCheck.ok) {
      const nearest = await findNearestFreeSlots(
        targetDoc,
        merged.date,
        resolvedTime,
        4,
        target.id
      );
      await saveDraft(userId, {
        intent: "reschedule",
        appointment_id: target.id,
        doctor: targetDoc.id as "nadia" | "kashif" | "amna",
        date: merged.date,
        time: null,
        offeredSlots: nearest.map((s) => ({
          doctorId: s.doctorId,
          date: s.date,
          time: s.time,
        })),
      });
      return assistantReply(
        userId,
        `${slotCheck.message} Here are the nearest available slots:`,
        { slots: nearest }
      );
    }

    const pendingCard = await createPendingRow({
      userId,
      action: "reschedule",
      doctor: targetDoc,
      appointmentId: target.id,
      date: merged.date,
      time: resolvedTime,
      oldDoctor: oldDoc,
      oldDate: target.date,
      oldTime: target.time,
    });
    await clearDraft(userId);
    return assistantReply(
      userId,
      `Please confirm rescheduling your appointment:\n• Current: ${oldDoc.name} on ${formatFullDateTime(target.date, target.time)}\n• New: ${targetDoc.name} on ${formatFullDateTime(merged.date, resolvedTime)}`,
      { pending: pendingCard }
    );
  }

  // BOOK or AVAILABILITY
  const effectiveTime = merged.time === "same" ? null : merged.time;

  if (merged.intent === "availability") {
    if (!doctor) {
      if (merged.date) {
        const allOffered: SlotOption[] = [];
        const sections: string[] = [];
        for (const d of doctors) {
          const free = await getFreeSlotsForDate(d, merged.date);
          if (free.length > 0) {
            sections.push(`${d.name}: ${free.join(", ")}`);
            for (const t of free.slice(0, 2)) {
              allOffered.push({
                doctorId: d.id,
                doctorName: d.name,
                date: merged.date,
                time: t,
                label: `${d.name} · ${formatFullDateTime(merged.date, t)}`,
              });
            }
          }
        }
        if (sections.length === 0) {
          return assistantReply(
            userId,
            `No doctors are available on ${formatFullDate(merged.date)}. Clinic hours are Monday to Friday:\n${formatDoctorsList(doctors)}`
          );
        }
        await saveDraft(userId, {
          intent: "book",
          date: merged.date,
          offeredSlots: allOffered.map((s) => ({
            doctorId: s.doctorId,
            date: s.date,
            time: s.time,
          })),
        });
        return assistantReply(
          userId,
          `Available doctors on ${formatFullDate(merged.date)}:\n${sections.join("\n")}\n\nPick a slot below if you'd like to book:`,
          { slots: allOffered }
        );
      }
      return assistantReply(
        userId,
        `Here are our clinic doctors and hours:\n${formatDoctorsList(doctors)}\n\nTell me which doctor and date you'd like to check.`
      );
    }

    const checkDate = merged.date ?? getClinicToday();
    if (merged.date && effectiveTime) {
      const slotCheck = await validateSlotRequest(doctor, merged.date, effectiveTime);
      if (slotCheck.ok) {
        const oneSlot = toSlotOptions(doctor, merged.date, [effectiveTime]);
        await saveDraft(userId, {
          intent: "book",
          doctor: doctor.id as "nadia" | "kashif" | "amna",
          date: merged.date,
          offeredSlots: oneSlot.map((s) => ({
            doctorId: s.doctorId,
            date: s.date,
            time: s.time,
          })),
        });
        return assistantReply(
          userId,
          `Yes, ${doctor.name} is available on ${formatFullDateTime(merged.date, effectiveTime)}. Click below to book it:`,
          { slots: oneSlot }
        );
      }
      const nearest = await findNearestFreeSlots(doctor, merged.date, effectiveTime, 4);
      await saveDraft(userId, {
        intent: "book",
        doctor: doctor.id as "nadia" | "kashif" | "amna",
        date: merged.date,
        offeredSlots: nearest.map((s) => ({
          doctorId: s.doctorId,
          date: s.date,
          time: s.time,
        })),
      });
      return assistantReply(
        userId,
        `${slotCheck.message} Here are the nearest available slots:`,
        { slots: nearest }
      );
    }

    const freeOnDay = merged.date ? await getFreeSlotsForDate(doctor, merged.date) : [];
    if (merged.date && freeOnDay.length > 0) {
      const slots = toSlotOptions(doctor, merged.date, freeOnDay);
      await saveDraft(userId, {
        intent: "book",
        doctor: doctor.id as "nadia" | "kashif" | "amna",
        date: merged.date,
        offeredSlots: slots.map((s) => ({
          doctorId: s.doctorId,
          date: s.date,
          time: s.time,
        })),
      });
      return assistantReply(
        userId,
        `${doctor.name} has the following free slots on ${formatFullDate(merged.date)}:`,
        { slots }
      );
    }

    const nearest = await findNearestFreeSlots(doctor, checkDate, effectiveTime, 4);
    await saveDraft(userId, {
      intent: "book",
      doctor: doctor.id as "nadia" | "kashif" | "amna",
      date: merged.date,
      offeredSlots: nearest.map((s) => ({
        doctorId: s.doctorId,
        date: s.date,
        time: s.time,
      })),
    });
    const prefix = merged.date
      ? (() => {
          const r = validateScheduleRules(doctor, merged.date, doctor.start_time);
          return !r.ok ? r.message : `${doctor.name} is fully booked on ${formatFullDate(merged.date)}.`;
        })()
      : `Here are the next available slots for ${doctor.name}:`;
    return assistantReply(userId, `${prefix} Available slots:`, { slots: nearest });
  }

  // BOOK intent
  if (!doctor) {
    await saveDraft(userId, {
      intent: "book",
      date: merged.date,
      time: effectiveTime,
    });
    return assistantReply(
      userId,
      `Which doctor would you like to book with?\n${formatDoctorsList(doctors)}`
    );
  }

  if (!merged.date) {
    await saveDraft(userId, {
      intent: "book",
      doctor: doctor.id as "nadia" | "kashif" | "amna",
      time: effectiveTime,
    });
    return assistantReply(
      userId,
      `What date would you like to book with ${doctor.name}? (${formatDoctorWorkingDays(doctor)}, ${doctor.start_time}–${doctor.end_time})`
    );
  }

  if (!effectiveTime) {
    const freeTimes = await getFreeSlotsForDate(doctor, merged.date);
    if (freeTimes.length > 0) {
      const slots = toSlotOptions(doctor, merged.date, freeTimes);
      await saveDraft(userId, {
        intent: "book",
        doctor: doctor.id as "nadia" | "kashif" | "amna",
        date: merged.date,
        offeredSlots: slots.map((s) => ({
          doctorId: s.doctorId,
          date: s.date,
          time: s.time,
        })),
      });
      return assistantReply(
        userId,
        `Here are the free times with ${doctor.name} on ${formatFullDate(merged.date)}. Please choose one:`,
        { slots }
      );
    }

    const ruleCheck = validateScheduleRules(doctor, merged.date, doctor.start_time);
    const nearest = await findNearestFreeSlots(doctor, merged.date, null, 4);
    await saveDraft(userId, {
      intent: "book",
      doctor: doctor.id as "nadia" | "kashif" | "amna",
      date: merged.date,
      offeredSlots: nearest.map((s) => ({
        doctorId: s.doctorId,
        date: s.date,
        time: s.time,
      })),
    });
    const reasonMsg = !ruleCheck.ok
      ? ruleCheck.message
      : `${doctor.name} has no free slots on ${formatFullDate(merged.date)}.`;
    return assistantReply(
      userId,
      `${reasonMsg} Here are the nearest available slots:`,
      { slots: nearest }
    );
  }

  const slotCheck = await validateSlotRequest(doctor, merged.date, effectiveTime);
  if (!slotCheck.ok) {
    const nearest = await findNearestFreeSlots(
      doctor,
      merged.date,
      effectiveTime,
      4
    );
    await saveDraft(userId, {
      intent: "book",
      doctor: doctor.id as "nadia" | "kashif" | "amna",
      date: merged.date,
      time: null,
      offeredSlots: nearest.map((s) => ({
        doctorId: s.doctorId,
        date: s.date,
        time: s.time,
      })),
    });
    return assistantReply(
      userId,
      `${slotCheck.message} Here are the nearest available slots:`,
      { slots: nearest }
    );
  }

  const pendingCard = await createPendingRow({
    userId,
    action: "book",
    doctor,
    appointmentId: null,
    date: merged.date,
    time: effectiveTime,
  });
  await clearDraft(userId);
  return assistantReply(
    userId,
    `Please confirm booking your appointment with ${doctor.name} (${doctor.specialty}) on ${formatFullDateTime(merged.date, effectiveTime)}.`,
    { pending: pendingCard }
  );
}
