import { redirect } from "next/navigation";
import { getRoleHomePath, getSession } from "@/lib/auth";
import {
  formatFullDateTime,
  formatShortDate,
  getClinicToday,
} from "@/lib/clinic-config";
import { getSql } from "@/lib/db";
import { getAllDoctors } from "@/lib/slots";
import type { ChatMessageMeta, PendingCardMeta } from "@/lib/chat-engine";
import {
  PatientPortal,
  type ChatMessageItem,
  type PatientAppointment,
} from "@/components/PatientPortal";

export default async function PatientPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "patient") redirect(getRoleHomePath(session.role));

  const sql = getSql();
  const [apptRows, msgRows, pendingRows, doctors] = await Promise.all([
    sql`
      SELECT
        a.id, a.patient_id, a.doctor_id,
        d.name AS doctor_name, d.specialty AS doctor_specialty,
        a.date, a.time, a.status, a.reason
      FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = ${session.userId}
      ORDER BY CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END, a.date ASC, a.time ASC
    `,
    sql`
      SELECT id, role, content, meta
      FROM messages
      WHERE user_id = ${session.userId}
      ORDER BY id ASC
      LIMIT 100
    `,
    sql`
      SELECT *
      FROM pending
      WHERE user_id = ${session.userId}
      ORDER BY id DESC
      LIMIT 1
    `,
    getAllDoctors(),
  ]);

  const doctorMap = new Map(doctors.map((d) => [d.id, d]));

  const initialAppointments: PatientAppointment[] = apptRows.map((r) => ({
    id: Number(r.id),
    patient_id: String(r.patient_id),
    doctor_id: String(r.doctor_id),
    doctor_name: String(r.doctor_name),
    doctor_specialty: String(r.doctor_specialty),
    date: String(r.date),
    time: String(r.time),
    status: String(r.status),
    reason: String(r.reason ?? ""),
  }));

  const initialMessages: ChatMessageItem[] = msgRows.map((m) => ({
    id: Number(m.id),
    role: String(m.role) as "user" | "assistant",
    content: String(m.content),
    meta: (m.meta as ChatMessageMeta | null) ?? null,
  }));

  let initialPending: PendingCardMeta | null = null;
  if (pendingRows.length > 0) {
    const p = pendingRows[0];
    const doc = doctorMap.get(String(p.doctor_id));
    const oldDoc = p.old_doctor_id
      ? doctorMap.get(String(p.old_doctor_id))
      : undefined;
    if (doc) {
      initialPending = {
        id: Number(p.id),
        action: String(p.action) as "book" | "reschedule" | "cancel",
        doctorId: doc.id,
        doctorName: doc.name,
        doctorSpecialty: doc.specialty,
        date: String(p.date),
        time: String(p.time),
        dateLabel: formatFullDateTime(String(p.date), String(p.time)),
        oldDoctorName: oldDoc?.name,
        oldDateLabel:
          p.old_date && p.old_time
            ? formatFullDateTime(String(p.old_date), String(p.old_time))
            : undefined,
      };
    }
  }

  return (
    <PatientPortal
      patientName={session.name}
      patientEmail={session.email}
      clinicDateLabel={formatShortDate(getClinicToday())}
      initialAppointments={initialAppointments}
      initialMessages={initialMessages}
      initialPending={initialPending}
      doctors={doctors}
    />
  );
}
