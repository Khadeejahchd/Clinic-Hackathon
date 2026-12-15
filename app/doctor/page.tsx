import { redirect } from "next/navigation";
import { getRoleHomePath, getSession } from "@/lib/auth";
import { formatShortDate, getClinicToday } from "@/lib/clinic-config";
import { getSql } from "@/lib/db";
import { formatDoctorWorkingDays, getDoctorById } from "@/lib/slots";
import {
  DoctorSchedule,
  type DoctorAppointmentItem,
} from "@/components/DoctorSchedule";

export default async function DoctorPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "doctor") redirect(getRoleHomePath(session.role));

  const doctor = session.doctorId
    ? await getDoctorById(session.doctorId)
    : null;

  const sql = getSql();
  const rows = session.doctorId
    ? await sql`
        SELECT
          a.id, a.patient_id, u.name AS patient_name,
          a.date, a.time, a.status, a.reason
        FROM appointments a
        JOIN users u ON u.id = a.patient_id
        WHERE a.doctor_id = ${session.doctorId}
        ORDER BY CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END, a.date ASC, a.time ASC
      `
    : [];

  const initialAppointments: DoctorAppointmentItem[] = rows.map((r) => ({
    id: Number(r.id),
    patient_id: String(r.patient_id),
    patient_name: String(r.patient_name),
    date: String(r.date),
    time: String(r.time),
    status: String(r.status),
    reason: String(r.reason ?? ""),
  }));

  const scheduleLabel = doctor
    ? `${formatDoctorWorkingDays(doctor)} · ${doctor.start_time}–${doctor.end_time}`
    : "";

  return (
    <DoctorSchedule
      doctorName={doctor?.name ?? session.name}
      doctorSpecialty={doctor?.specialty ?? "Doctor"}
      doctorScheduleLabel={scheduleLabel}
      clinicDateLabel={formatShortDate(getClinicToday())}
      initialAppointments={initialAppointments}
    />
  );
}
