import { getSql } from "./db";
import {
  CLINIC_DEMO_TIME,
  SLOT_MINUTES,
  addDays,
  formatFullDateTime,
  getClinicToday,
  getWeekdayIndex,
  getWeekdayLong,
} from "./clinic-config";

export interface DoctorInfo {
  id: string;
  name: string;
  specialty: string;
  working_days: string; // e.g. "1,2,3,4,5"
  start_time: string; // e.g. "10:00"
  end_time: string; // e.g. "13:00"
}

export interface SlotOption {
  doctorId: string;
  doctorName: string;
  date: string;
  time: string;
  label: string;
}

export type SlotCheckFailureReason =
  | "invalid_format"
  | "past"
  | "clinic_closed"
  | "doctor_off"
  | "outside_hours"
  | "same_slot"
  | "booked";

export type SlotCheckResult =
  | { ok: true }
  | { ok: false; reason: SlotCheckFailureReason; message: string };

const WEEKDAY_NAMES_SHORT_LIST = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];

export async function getAllDoctors(): Promise<DoctorInfo[]> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, specialty, working_days, start_time, end_time
    FROM doctors
    ORDER BY CASE id WHEN 'nadia' THEN 1 WHEN 'kashif' THEN 2 WHEN 'amna' THEN 3 ELSE 4 END
  `;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    specialty: String(r.specialty),
    working_days: String(r.working_days),
    start_time: String(r.start_time),
    end_time: String(r.end_time),
  }));
}

export async function getDoctorById(
  doctorId: string
): Promise<DoctorInfo | null> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, specialty, working_days, start_time, end_time
    FROM doctors
    WHERE id = ${doctorId}
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    id: String(r.id),
    name: String(r.name),
    specialty: String(r.specialty),
    working_days: String(r.working_days),
    start_time: String(r.start_time),
    end_time: String(r.end_time),
  };
}

export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTimeString(timeStr: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(timeStr)) return false;
  const [h, m] = timeStr.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function getWorkingDayNumbers(doctor: DoctorInfo): number[] {
  const matches = String(doctor.working_days).match(/\d+/g);
  if (!matches) return [];
  return matches
    .map((s) => Number(s))
    .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6);
}

export function formatDoctorWorkingDays(doctor: DoctorInfo): string {
  return getWorkingDayNumbers(doctor)
    .map((n) => WEEKDAY_NAMES_SHORT_LIST[n] ?? "")
    .filter(Boolean)
    .join(", ");
}

export function isWeekend(dateStr: string): boolean {
  const day = getWeekdayIndex(dateStr);
  return day === 0 || day === 6;
}

export function isDoctorWorkingDay(
  doctor: DoctorInfo,
  dateStr: string
): boolean {
  const day = getWeekdayIndex(dateStr);
  return getWorkingDayNumbers(doctor).includes(day);
}

export function generateDoctorSlots(doctor: DoctorInfo): string[] {
  const start = timeToMinutes(doctor.start_time);
  const end = timeToMinutes(doctor.end_time);
  const slots: string[] = [];
  for (let t = start; t + SLOT_MINUTES <= end; t += SLOT_MINUTES) {
    slots.push(minutesToTime(t));
  }
  return slots;
}

export function isPastDate(dateStr: string): boolean {
  return dateStr < getClinicToday();
}

export function isPastSlot(dateStr: string, timeStr: string): boolean {
  const today = getClinicToday();
  if (dateStr < today) return true;
  if (dateStr === today && timeStr <= CLINIC_DEMO_TIME) return true;
  return false;
}

/**
 * Validates schedule rules (not in the past, not weekend, doctor works that day
 * and hour) without checking database occupancy yet.
 */
export function validateScheduleRules(
  doctor: DoctorInfo,
  dateStr: string,
  timeStr: string
): SlotCheckResult {
  if (!isValidDateString(dateStr) || !isValidTimeString(timeStr)) {
    return {
      ok: false,
      reason: "invalid_format",
      message: "Please provide a valid date and time.",
    };
  }

  if (isPastSlot(dateStr, timeStr)) {
    return {
      ok: false,
      reason: "past",
      message:
        "That date or time is in the past. Please choose a future appointment slot.",
    };
  }

  if (isWeekend(dateStr)) {
    return {
      ok: false,
      reason: "clinic_closed",
      message:
        "ShifaCare Family Clinic is closed on Saturdays and Sundays. Please choose a weekday (Monday to Friday).",
    };
  }

  if (!isDoctorWorkingDay(doctor, dateStr)) {
    return {
      ok: false,
      reason: "doctor_off",
      message: `${doctor.name} (${doctor.specialty}) does not have clinic hours on ${getWeekdayLong(dateStr)}s. Working days: ${formatDoctorWorkingDays(doctor)} (${doctor.start_time}–${doctor.end_time}).`,
    };
  }

  const validSlots = generateDoctorSlots(doctor);
  if (!validSlots.includes(timeStr)) {
    return {
      ok: false,
      reason: "outside_hours",
      message: `${doctor.name} sees patients from ${doctor.start_time} to ${doctor.end_time} in 30-minute slots (${validSlots.join(", ")}).`,
    };
  }

  return { ok: true };
}

/**
 * Full server-side check including database occupancy.
 */
export async function validateSlotRequest(
  doctor: DoctorInfo,
  dateStr: string,
  timeStr: string,
  options?: { excludeAppointmentId?: number }
): Promise<SlotCheckResult> {
  const ruleCheck = validateScheduleRules(doctor, dateStr, timeStr);
  if (!ruleCheck.ok) {
    return ruleCheck;
  }

  const sql = getSql();
  const rows = await sql`
    SELECT id
    FROM appointments
    WHERE doctor_id = ${doctor.id}
      AND date = ${dateStr}
      AND time = ${timeStr}
      AND status = 'BOOKED'
    LIMIT 1
  `;

  if (rows.length > 0) {
    const existingId = Number(rows[0].id);
    if (
      options?.excludeAppointmentId !== undefined &&
      existingId === options.excludeAppointmentId
    ) {
      return {
        ok: false,
        reason: "same_slot",
        message: `Your appointment with ${doctor.name} is already scheduled for ${formatFullDateTime(dateStr, timeStr)}.`,
      };
    }
    return {
      ok: false,
      reason: "booked",
      message: `${doctor.name} is already booked on ${formatFullDateTime(dateStr, timeStr)}.`,
    };
  }

  return { ok: true };
}

export async function getBookedTimesMap(
  doctorId: string,
  startDate: string,
  endDate: string,
  excludeAppointmentId?: number
): Promise<Map<string, Set<string>>> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, date, time
    FROM appointments
    WHERE doctor_id = ${doctorId}
      AND date >= ${startDate}
      AND date <= ${endDate}
      AND status = 'BOOKED'
  `;

  const map = new Map<string, Set<string>>();
  for (const r of rows) {
    if (
      excludeAppointmentId !== undefined &&
      Number(r.id) === excludeAppointmentId
    ) {
      continue;
    }
    const d = String(r.date);
    const t = String(r.time);
    if (!map.has(d)) map.set(d, new Set());
    map.get(d)!.add(t);
  }
  return map;
}

export async function getFreeSlotsForDate(
  doctor: DoctorInfo,
  dateStr: string,
  excludeAppointmentId?: number
): Promise<string[]> {
  if (!isValidDateString(dateStr)) return [];
  if (isPastDate(dateStr) || isWeekend(dateStr) || !isDoctorWorkingDay(doctor, dateStr)) {
    return [];
  }
  const bookedMap = await getBookedTimesMap(
    doctor.id,
    dateStr,
    dateStr,
    excludeAppointmentId
  );
  const bookedSet = bookedMap.get(dateStr) ?? new Set<string>();
  return generateDoctorSlots(doctor).filter(
    (t) => !isPastSlot(dateStr, t) && !bookedSet.has(t)
  );
}

/**
 * Finds nearest real free slots for a doctor starting from requestedDate (or today).
 * When the requested day has free slots, returns up to 4 slots on that day.
 * When the requested day is closed/off/full, spans up to 2 upcoming working days
 * (e.g., Wed and Fri for Dentist requested on Tuesday).
 */
export async function findNearestFreeSlots(
  doctor: DoctorInfo,
  requestedDate: string,
  requestedTime?: string | null,
  limit = 4,
  excludeAppointmentId?: number
): Promise<SlotOption[]> {
  const today = getClinicToday();
  const startDate =
    isValidDateString(requestedDate) && requestedDate >= today
      ? requestedDate
      : today;
  const horizonDays = 21;
  const endDate = addDays(startDate, horizonDays);

  const bookedMap = await getBookedTimesMap(
    doctor.id,
    startDate,
    endDate,
    excludeAppointmentId
  );

  const allSlots = generateDoctorSlots(doctor);
  const targetMins =
    requestedTime && isValidTimeString(requestedTime)
      ? timeToMinutes(requestedTime)
      : null;

  const sortByProximity = (times: string[]): string[] => {
    if (targetMins === null) return times;
    return [...times].sort((a, b) => {
      const diffA = Math.abs(timeToMinutes(a) - targetMins);
      const diffB = Math.abs(timeToMinutes(b) - targetMins);
      if (diffA !== diffB) return diffA - diffB;
      return a.localeCompare(b);
    });
  };

  const results: SlotOption[] = [];
  let workingDaysUsed = 0;

  for (let offset = 0; offset <= horizonDays; offset++) {
    const day = addDays(startDate, offset);
    if (isWeekend(day) || !isDoctorWorkingDay(doctor, day)) {
      continue;
    }

    const bookedSet = bookedMap.get(day) ?? new Set<string>();
    const free = allSlots.filter(
      (t) => !isPastSlot(day, t) && !bookedSet.has(t)
    );
    if (free.length === 0) continue;

    // If the requested day itself has free slots, offer up to `limit` from that day.
    if (day === startDate) {
      const picked = sortByProximity(free).slice(0, limit).sort();
      for (const t of picked) {
        results.push({
          doctorId: doctor.id,
          doctorName: doctor.name,
          date: day,
          time: t,
          label: formatFullDateTime(day, t),
        });
      }
      return results;
    }

    // Otherwise span across up to 2 working days (max 2 slots per day so both days appear).
    const perDayCap = workingDaysUsed === 0 ? 2 : limit - results.length;
    const picked = sortByProximity(free).slice(0, Math.max(1, perDayCap)).sort();
    for (const t of picked) {
      if (results.length >= limit) break;
      results.push({
        doctorId: doctor.id,
        doctorName: doctor.name,
        date: day,
        time: t,
        label: formatFullDateTime(day, t),
      });
    }
    workingDaysUsed++;
    if (results.length >= limit || workingDaysUsed >= 2) {
      break;
    }
  }

  return results;
}
