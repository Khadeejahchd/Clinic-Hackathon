import bcrypt from "bcryptjs";
import { getSql } from "./db";
import { ensureSchema } from "./schema";

export const SEED_DOCTORS = [
  {
    id: "nadia",
    name: "Dr. Nadia Rehman",
    specialty: "General Physician",
    working_days: "1,2,3,4,5",
    start_time: "10:00",
    end_time: "13:00",
  },
  {
    id: "kashif",
    name: "Dr. Kashif Mir",
    specialty: "Dentist",
    working_days: "1,3,5",
    start_time: "15:00",
    end_time: "18:00",
  },
  {
    id: "amna",
    name: "Dr. Amna Farooq",
    specialty: "Paediatrician",
    working_days: "2,4",
    start_time: "11:00",
    end_time: "14:00",
  },
] as const;

export const SEED_USERS = [
  {
    id: "reception",
    email: "reception@shifacare.example",
    name: "Reception Desk",
    role: "reception",
    doctor_id: null,
  },
  {
    id: "bilal",
    email: "bilal@shifacare.example",
    name: "Bilal Hassan",
    role: "patient",
    doctor_id: null,
  },
  {
    id: "usama",
    email: "usama@shifacare.example",
    name: "Usama Tariq",
    role: "patient",
    doctor_id: null,
  },
  {
    id: "rabia",
    email: "rabia@shifacare.example",
    name: "Rabia Anwar",
    role: "patient",
    doctor_id: null,
  },
  {
    id: "hira",
    email: "hira@shifacare.example",
    name: "Hira Siddiqui",
    role: "patient",
    doctor_id: null,
  },
  {
    id: "nadia",
    email: "nadia@shifacare.example",
    name: "Dr. Nadia Rehman",
    role: "doctor",
    doctor_id: "nadia",
  },
  {
    id: "kashif",
    email: "kashif@shifacare.example",
    name: "Dr. Kashif Mir",
    role: "doctor",
    doctor_id: "kashif",
  },
  {
    id: "amna",
    email: "amna@shifacare.example",
    name: "Dr. Amna Farooq",
    role: "doctor",
    doctor_id: "amna",
  },
] as const;

export const SEED_APPOINTMENTS = [
  {
    patient_id: "bilal",
    doctor_id: "nadia",
    date: "2026-12-17",
    time: "11:00",
    reason: "Routine consultation",
  },
  {
    patient_id: "usama",
    doctor_id: "kashif",
    date: "2026-12-16",
    time: "16:00",
    reason: "Dental checkup",
  },
  {
    patient_id: "rabia",
    doctor_id: "amna",
    date: "2026-12-17",
    time: "11:00",
    reason: "For her child",
  },
] as const;

/**
 * Clears appointments, chats, drafts, pending items, and change history,
 * then restores the 3 initial demo appointments.
 */
export async function resetDemoData() {
  const sql = getSql();

  await sql`DELETE FROM pending`;
  await sql`DELETE FROM drafts`;
  await sql`DELETE FROM messages`;
  await sql`DELETE FROM change_log`;
  await sql`DELETE FROM appointments`;

  for (const appt of SEED_APPOINTMENTS) {
    await sql`
      INSERT INTO appointments (patient_id, doctor_id, date, time, status, reason)
      VALUES (${appt.patient_id}, ${appt.doctor_id}, ${appt.date}, ${appt.time}, 'BOOKED', ${appt.reason})
    `;
  }
}

export async function seedDatabase() {
  await ensureSchema();
  const sql = getSql();
  const passwordHash = await bcrypt.hash("Demo123!", 10);

  for (const doc of SEED_DOCTORS) {
    await sql`
      INSERT INTO doctors (id, name, specialty, working_days, start_time, end_time)
      VALUES (${doc.id}, ${doc.name}, ${doc.specialty}, ${doc.working_days}, ${doc.start_time}, ${doc.end_time})
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        specialty = EXCLUDED.specialty,
        working_days = EXCLUDED.working_days,
        start_time = EXCLUDED.start_time,
        end_time = EXCLUDED.end_time
    `;
  }

  for (const user of SEED_USERS) {
    await sql`
      INSERT INTO users (id, email, name, role, doctor_id, password_hash)
      VALUES (${user.id}, ${user.email}, ${user.name}, ${user.role}, ${user.doctor_id}, ${passwordHash})
      ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        name = EXCLUDED.name,
        role = EXCLUDED.role,
        doctor_id = EXCLUDED.doctor_id,
        password_hash = EXCLUDED.password_hash
    `;
  }

  await resetDemoData();
}
