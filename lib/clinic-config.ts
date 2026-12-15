export const CLINIC_NAME = "ShifaCare Family Clinic, Islamabad";
export const CLINIC_TIMEZONE = "Asia/Karachi";
export const CLINIC_DEMO_TIME = "09:00";
export const SLOT_MINUTES = 30;

/**
 * Single source of truth for "today" in the clinic.
 * Defaults to 2026-12-15 if CLINIC_TODAY is not set.
 */
export function getClinicToday(): string {
  const val = process.env.CLINIC_TODAY?.trim();
  if (val && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return val;
  }
  return "2026-12-15";
}

const WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function parseDateUTC(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateISO(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, days: number): string {
  const dt = parseDateUTC(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatDateISO(dt);
}

/** 0 = Sunday, 1 = Monday, ..., 6 = Saturday */
export function getWeekdayIndex(dateStr: string): number {
  return parseDateUTC(dateStr).getUTCDay();
}

export function getWeekdayLong(dateStr: string): string {
  return WEEKDAYS_LONG[getWeekdayIndex(dateStr)];
}

/** e.g. "Friday 18 December 2026" */
export function formatFullDate(dateStr: string): string {
  const dt = parseDateUTC(dateStr);
  const weekday = WEEKDAYS_LONG[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const month = MONTHS_LONG[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  return `${weekday} ${day} ${month} ${year}`;
}

/** e.g. "Friday 18 December 2026 at 11:00" */
export function formatFullDateTime(dateStr: string, timeStr: string): string {
  return `${formatFullDate(dateStr)} at ${timeStr}`;
}

/** e.g. "Tue 15 Dec 2026" */
export function formatShortDate(dateStr: string): string {
  const dt = parseDateUTC(dateStr);
  const weekday = WEEKDAYS_SHORT[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const month = MONTHS_SHORT[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  return `${weekday} ${day} ${month} ${year}`;
}

/** e.g. "Thu 17 Dec 11:00" */
export function formatShortDateTime(dateStr: string, timeStr: string): string {
  const dt = parseDateUTC(dateStr);
  const weekday = WEEKDAYS_SHORT[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const month = MONTHS_SHORT[dt.getUTCMonth()];
  return `${weekday} ${day} ${month} ${timeStr}`;
}
