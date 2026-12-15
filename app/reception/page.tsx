import { redirect } from "next/navigation";
import { getRoleHomePath, getSession } from "@/lib/auth";
import { formatShortDate, getClinicToday } from "@/lib/clinic-config";
import { getSql } from "@/lib/db";
import { getAllDoctors } from "@/lib/slots";
import {
  ReceptionDashboard,
  type ChangeLogEntry,
  type ReceptionAppointment,
} from "@/components/ReceptionDashboard";

export default async function ReceptionPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "reception") redirect(getRoleHomePath(session.role));

  const sql = getSql();
  const [apptRows, historyRows, doctors] = await Promise.all([
    sql`
      SELECT
        a.id, a.patient_id, u.name AS patient_name, u.email AS patient_email,
        a.doctor_id, d.name AS doctor_name, d.specialty AS doctor_specialty,
        a.date, a.time, a.status, a.reason
      FROM appointments a
      JOIN users u ON u.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      ORDER BY CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END, a.date ASC, a.time ASC
    `,
    sql`
      SELECT
        c.id, c.action, c.summary,
        u.name AS patient_name, d.name AS doctor_name,
        c.actor_role, c.created_at
      FROM change_log c
      JOIN users u ON u.id = c.patient_id
      JOIN doctors d ON d.id = c.doctor_id
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 50
    `,
    getAllDoctors(),
  ]);

  const initialAppointments: ReceptionAppointment[] = apptRows.map((r) => ({
    id: Number(r.id),
    patient_id: String(r.patient_id),
    patient_name: String(r.patient_name),
    patient_email: String(r.patient_email),
    doctor_id: String(r.doctor_id),
    doctor_name: String(r.doctor_name),
    doctor_specialty: String(r.doctor_specialty),
    date: String(r.date),
    time: String(r.time),
    status: String(r.status),
    reason: String(r.reason ?? ""),
  }));

  const initialHistory: ChangeLogEntry[] = historyRows.map((h) => ({
    id: Number(h.id),
    action: String(h.action),
    summary: String(h.summary),
    patient_name: String(h.patient_name),
    doctor_name: String(h.doctor_name),
    actor_role: String(h.actor_role),
    created_at: new Date(String(h.created_at)).toISOString(),
  }));

  return (
    <ReceptionDashboard
      receptionName={session.name}
      receptionEmail={session.email}
      clinicDateLabel={formatShortDate(getClinicToday())}
      initialAppointments={initialAppointments}
      initialHistory={initialHistory}
      doctors={doctors}
    />
  );
}
