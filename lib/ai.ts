import OpenAI from "openai";
import { addDays, getClinicToday, getWeekdayLong } from "./clinic-config";
import type { DoctorInfo } from "./slots";

export type ChatIntent =
  | "book"
  | "reschedule"
  | "cancel"
  | "availability"
  | "my_appointments"
  | "list_doctors"
  | "followup"
  | "emergency"
  | "privacy"
  | "medical"
  | "other";

export interface ExtractedIntent {
  intent: ChatIntent;
  doctor: "nadia" | "kashif" | "amna" | null;
  appointment_id: number | null;
  date: string | null;
  time: string | null; // "HH:MM" | "same" | null
}

export interface PatientApptContext {
  id: number;
  doctor_id: string;
  doctor_name: string;
  date: string;
  time: string;
  status: string;
}

export interface DraftState {
  intent?: ChatIntent;
  doctor?: "nadia" | "kashif" | "amna" | null;
  appointment_id?: number | null;
  date?: string | null;
  time?: string | null;
  offeredSlots?: Array<{
    doctorId: string;
    date: string;
    time: string;
  }>;
}

const VALID_INTENTS = new Set<ChatIntent>([
  "book",
  "reschedule",
  "cancel",
  "availability",
  "my_appointments",
  "list_doctors",
  "followup",
  "emergency",
  "privacy",
  "medical",
  "other",
]);

const PRIMARY_MODEL = "openai/gpt-oss-120b";
const BACKUP_MODEL = "openai/gpt-oss-20b";

function buildCalendarText(): string {
  const today = getClinicToday();
  const days: string[] = [];
  for (let i = 0; i < 15; i++) {
    const d = addDays(today, i);
    const wd = getWeekdayLong(d).slice(0, 3);
    days.push(`${wd}=${d}`);
  }
  return days.join(", ");
}

function normalizeDoctor(raw: unknown): "nadia" | "kashif" | "amna" | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v === "nadia" || v.includes("nadia") || v.includes("physician") || v === "gp") {
    return "nadia";
  }
  if (v === "kashif" || v.includes("kashif") || v.includes("dentist") || v.includes("dental")) {
    return "kashif";
  }
  if (v === "amna" || v.includes("amna") || v.includes("paed") || v.includes("ped") || v.includes("child")) {
    return "amna";
  }
  return null;
}

function normalizeTime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v === "same") return "same";
  const match = v.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function sanitizeExtracted(raw: Record<string, unknown>): ExtractedIntent {
  const intentRaw = typeof raw.intent === "string" ? raw.intent.trim() : "other";
  const intent: ChatIntent = VALID_INTENTS.has(intentRaw as ChatIntent)
    ? (intentRaw as ChatIntent)
    : "other";

  const doctor = normalizeDoctor(raw.doctor);

  let appointment_id: number | null = null;
  if (typeof raw.appointment_id === "number" && Number.isInteger(raw.appointment_id) && raw.appointment_id > 0) {
    appointment_id = raw.appointment_id;
  } else if (typeof raw.appointment_id === "string" && /^\d+$/.test(raw.appointment_id)) {
    appointment_id = Number(raw.appointment_id);
  }

  let date: string | null = null;
  if (typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim())) {
    date = raw.date.trim();
  }

  const time = normalizeTime(raw.time);

  return { intent, doctor, appointment_id, date, time };
}

function buildSystemPrompt(
  doctors: DoctorInfo[],
  appointments: PatientApptContext[],
  draft: DraftState
): string {
  const today = getClinicToday();
  const docLines = doctors
    .map((d) => `${d.id}: ${d.name} (${d.specialty}) days=${d.working_days} ${d.start_time}-${d.end_time}`)
    .join("; ");
  const apptLines =
    appointments.length === 0
      ? "none"
      : appointments
          .map((a) => `#${a.id} ${a.doctor_id} ${a.date} ${a.time} (${a.status})`)
          .join("; ");

  const compactDraft = {
    intent: draft.intent ?? null,
    doctor: draft.doctor ?? null,
    appointment_id: draft.appointment_id ?? null,
    date: draft.date ?? null,
    time: draft.time ?? null,
  };

  return [
    `Intent parser for ShifaCare Clinic (English & Roman Urdu). Return JSON only.`,
    `Today: ${today} (${getWeekdayLong(today)}) 09:00. kal/tomorrow=${addDays(today, 1)}, parson/day after=${addDays(today, 2)}.`,
    `15-day calendar (Weekday=YYYY-MM-DD): ${buildCalendarText()}.`,
    `Doctors(1=Mon..5=Fri): ${docLines}.`,
    `Patient appointments: ${apptLines}.`,
    `Draft: ${JSON.stringify(compactDraft)}.`,
    `Schema: {"intent": "book|reschedule|cancel|availability|my_appointments|list_doctors|followup|emergency|privacy|medical|other", "doctor": "nadia|kashif|amna|null", "appointment_id": number|null, "date": "YYYY-MM-DD"|null, "time": "HH:MM"|"same"|null}.`,
    `Rules: Always copy exact YYYY-MM-DD from the 15-day calendar above. Always extract any date, time, or doctor mentioned in the message (even for followup, e.g. "11:30 is fine" -> {"intent":"followup","doctor":null,"appointment_id":null,"date":null,"time":"11:30"}). Clinic hours 10:00-18:00 so "at 4"="16:00", "at 11"="11:00". If patient already has a booked appointment and says they are busy or want another day (e.g. "parson busy hoon, Friday kar do"), intent="reschedule" (not "book") and set appointment_id. For reschedule, date=NEW date; if user says "same time" or gives only a new day, time="same"; if asking free times, time=null. Asking about other patients or doctor schedules=privacy. Asking diagnosis/medicine/dose=medical.`,
  ].join("\n");
}

async function callModel(
  client: OpenAI,
  model: string,
  systemPrompt: string,
  userMessage: string
): Promise<ExtractedIntent> {
  const completion = await client.chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
      response_format: { type: "json_object" },
      temperature: 0,
      reasoning_effort: "low",
      max_tokens: 500,
    },
    { timeout: 8000 }
  );

  const text = completion.choices[0]?.message?.content;
  if (!text) {
    throw new Error(`Empty response from ${model}`);
  }
  const parsed = JSON.parse(text) as Record<string, unknown>;
  return sanitizeExtracted(parsed);
}

export async function extractChatIntent(
  userMessage: string,
  doctors: DoctorInfo[],
  appointments: PatientApptContext[],
  draft: DraftState
): Promise<ExtractedIntent> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY environment variable is not set");
  }

  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.groq.com/openai/v1",
    timeout: 8000,
    maxRetries: 0,
  });

  const systemPrompt = buildSystemPrompt(doctors, appointments, draft);

  try {
    return await callModel(client, PRIMARY_MODEL, systemPrompt, userMessage);
  } catch (primaryErr) {
    console.warn("Primary Groq model failed, trying backup:", primaryErr);
    return await callModel(client, BACKUP_MODEL, systemPrompt, userMessage);
  }
}
