import { getSql } from "./db";
import { formatFullDateTime, formatShortDateTime } from "./clinic-config";
import { getDoctorById, validateSlotRequest } from "./slots";

export interface PendingRow {
  id: number;
  user_id: string;
  action: "book" | "reschedule" | "cancel";
  doctor_id: string;
  appointment_id: number | null;
  date: string;
  time: string;
  old_doctor_id: string | null;
  old_date: string | null;
  old_time: string | null;
  reason: string;
}

export type ConfirmResult =
  | {
      ok: true;
      action: "book" | "reschedule" | "cancel";
      message: string;
      appointment: Record<string, unknown>;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === "23505" || e.cause?.code === "23505";
}

export async function dismissPendingForUser(
  userId: string,
  pendingId?: number
): Promise<PendingRow | null> {
  const sql = getSql();
  let deleted: PendingRow | null = null;

  if (typeof pendingId === "number") {
    const rows = await sql`
      DELETE FROM pending
      WHERE id = ${pendingId} AND user_id = ${userId}
      RETURNING *
    `;
    if (rows.length > 0) {
      deleted = rows[0] as unknown as PendingRow;
    }
  } else {
    const rows = await sql`
      DELETE FROM pending
      WHERE user_id = ${userId}
      RETURNING *
    `;
    if (rows.length > 0) {
      deleted = rows[rows.length - 1] as unknown as PendingRow;
    }
  }

  await sql`DELETE FROM drafts WHERE user_id = ${userId}`;
  return deleted;
}

export async function confirmPendingAction(
  userId: string,
  pendingId: number
): Promise<ConfirmResult> {
  const sql = getSql();

  // Atomically delete the pending row owned by the session user to prevent double clicks.
  const deletedRows = await sql`
    DELETE FROM pending
    WHERE id = ${pendingId} AND user_id = ${userId}
    RETURNING *
  `;

  if (deletedRows.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "This confirmation request has expired or was already processed.",
    };
  }

  const pending = deletedRows[0] as unknown as PendingRow;
  await sql`DELETE FROM drafts WHERE user_id = ${userId}`;

  const doctor = await getDoctorById(String(pending.doctor_id));
  if (!doctor) {
    return {
      ok: false,
      status: 400,
      error: "Selected doctor was not found.",
    };
  }

  if (pending.action === "book") {
    const slotCheck = await validateSlotRequest(
      doctor,
      String(pending.date),
      String(pending.time)
    );
    if (!slotCheck.ok) {
      return {
        ok: false,
        status: 409,
        error:
          slotCheck.reason === "booked"
            ? `Sorry, that slot was just taken (${formatFullDateTime(pending.date, pending.time)}). Please choose another slot.`
            : slotCheck.message,
      };
    }

    try {
      const inserted = await sql`
        INSERT INTO appointments (patient_id, doctor_id, date, time, status, reason)
        VALUES (${userId}, ${doctor.id}, ${pending.date}, ${pending.time}, 'BOOKED', ${pending.reason || ""})
        RETURNING *
      `;
      const appt = inserted[0];
      const summary = `Booked ${formatShortDateTime(pending.date, pending.time)} (${doctor.name}) by patient`;

      await sql`
        INSERT INTO change_log (appointment_id, patient_id, doctor_id, action, summary, actor_role)
        VALUES (${appt.id}, ${userId}, ${doctor.id}, 'BOOKED', ${summary}, 'patient')
      `;

      const message = `Confirmed! Your appointment with ${doctor.name} is booked for ${formatFullDateTime(pending.date, pending.time)}.`;
      await sql`
        INSERT INTO messages (user_id, role, content)
        VALUES (${userId}, 'assistant', ${message})
      `;

      return { ok: true, action: "book", message, appointment: appt };
    } catch (err) {
      if (isUniqueViolation(err)) {
        return {
          ok: false,
          status: 409,
          error: `Sorry, that slot was just taken (${formatFullDateTime(pending.date, pending.time)}). Please choose another slot.`,
        };
      }
      throw err;
    }
  }

  if (pending.action === "reschedule") {
    if (!pending.appointment_id) {
      return {
        ok: false,
        status: 400,
        error: "Missing appointment reference for reschedule.",
      };
    }

    const slotCheck = await validateSlotRequest(
      doctor,
      String(pending.date),
      String(pending.time),
      { excludeAppointmentId: Number(pending.appointment_id) }
    );
    if (!slotCheck.ok) {
      return {
        ok: false,
        status: 409,
        error:
          slotCheck.reason === "booked"
            ? `Sorry, that slot was just taken (${formatFullDateTime(pending.date, pending.time)}). Please choose another slot.`
            : slotCheck.message,
      };
    }

    try {
      const updated = await sql`
        UPDATE appointments
        SET doctor_id = ${doctor.id},
            date = ${pending.date},
            time = ${pending.time},
            updated_at = NOW()
        WHERE id = ${pending.appointment_id}
          AND patient_id = ${userId}
          AND status = 'BOOKED'
        RETURNING *
      `;

      if (updated.length === 0) {
        return {
          ok: false,
          status: 409,
          error: "That appointment is no longer active and cannot be rescheduled.",
        };
      }

      const appt = updated[0];
      const oldWhen =
        pending.old_date && pending.old_time
          ? formatShortDateTime(pending.old_date, pending.old_time)
          : "previous time";
      const summary = `Rescheduled from ${oldWhen} to ${formatShortDateTime(pending.date, pending.time)} (${doctor.name}) by patient`;

      await sql`
        INSERT INTO change_log (appointment_id, patient_id, doctor_id, action, summary, actor_role)
        VALUES (${appt.id}, ${userId}, ${doctor.id}, 'RESCHEDULED', ${summary}, 'patient')
      `;

      const message = `Confirmed! Your appointment with ${doctor.name} has been rescheduled to ${formatFullDateTime(pending.date, pending.time)}.`;
      await sql`
        INSERT INTO messages (user_id, role, content)
        VALUES (${userId}, 'assistant', ${message})
      `;

      return { ok: true, action: "reschedule", message, appointment: appt };
    } catch (err) {
      if (isUniqueViolation(err)) {
        return {
          ok: false,
          status: 409,
          error: `Sorry, that slot was just taken (${formatFullDateTime(pending.date, pending.time)}). Please choose another slot.`,
        };
      }
      throw err;
    }
  }

  // pending.action === "cancel"
  if (!pending.appointment_id) {
    return {
      ok: false,
      status: 400,
      error: "Missing appointment reference for cancellation.",
    };
  }

  const cancelled = await sql`
    UPDATE appointments
    SET status = 'CANCELLED',
        updated_at = NOW()
    WHERE id = ${pending.appointment_id}
      AND patient_id = ${userId}
      AND status = 'BOOKED'
    RETURNING *
  `;

  if (cancelled.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "That appointment was already cancelled.",
    };
  }

  const appt = cancelled[0];
  const summary = `Cancelled ${formatShortDateTime(String(appt.date), String(appt.time))} (${doctor.name}) by patient`;

  await sql`
    INSERT INTO change_log (appointment_id, patient_id, doctor_id, action, summary, actor_role)
    VALUES (${appt.id}, ${userId}, ${doctor.id}, 'CANCELLED', ${summary}, 'patient')
  `;

  const message = `Confirmed! Your appointment with ${doctor.name} on ${formatFullDateTime(String(appt.date), String(appt.time))} has been cancelled.`;
  await sql`
    INSERT INTO messages (user_id, role, content)
    VALUES (${userId}, 'assistant', ${message})
  `;

  return { ok: true, action: "cancel", message, appointment: appt };
}
