import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getSql } from "@/lib/db";
import { getAllDoctors } from "@/lib/slots";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sql = getSql();

    if (session.role === "patient") {
      const appointments = await sql`
        SELECT
          a.id,
          a.patient_id,
          a.doctor_id,
          d.name AS doctor_name,
          d.specialty AS doctor_specialty,
          a.date,
          a.time,
          a.status,
          a.reason,
          a.updated_at
        FROM appointments a
        JOIN doctors d ON d.id = a.doctor_id
        WHERE a.patient_id = ${session.userId}
        ORDER BY
          CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END,
          a.date ASC,
          a.time ASC
      `;
      return NextResponse.json({ appointments });
    }

    if (session.role === "doctor") {
      if (!session.doctorId) {
        return NextResponse.json({ appointments: [] });
      }
      const appointments = await sql`
        SELECT
          a.id,
          a.patient_id,
          u.name AS patient_name,
          a.doctor_id,
          d.name AS doctor_name,
          d.specialty AS doctor_specialty,
          a.date,
          a.time,
          a.status,
          a.reason,
          a.updated_at
        FROM appointments a
        JOIN users u ON u.id = a.patient_id
        JOIN doctors d ON d.id = a.doctor_id
        WHERE a.doctor_id = ${session.doctorId}
        ORDER BY
          CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END,
          a.date ASC,
          a.time ASC
      `;
      return NextResponse.json({ appointments });
    }

    // Reception sees all appointments (with optional doctorId & date filters) + change_log
    const doctorIdFilter = request.nextUrl.searchParams.get("doctorId")?.trim() || "";
    const dateFilter = request.nextUrl.searchParams.get("date")?.trim() || "";

    const appointments = await sql`
      SELECT
        a.id,
        a.patient_id,
        u.name AS patient_name,
        u.email AS patient_email,
        a.doctor_id,
        d.name AS doctor_name,
        d.specialty AS doctor_specialty,
        a.date,
        a.time,
        a.status,
        a.reason,
        a.updated_at
      FROM appointments a
      JOIN users u ON u.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      WHERE (${doctorIdFilter} = '' OR a.doctor_id = ${doctorIdFilter})
        AND (${dateFilter} = '' OR a.date = ${dateFilter})
      ORDER BY
        CASE WHEN a.status = 'BOOKED' THEN 0 ELSE 1 END,
        a.date ASC,
        a.time ASC
    `;

    const history = await sql`
      SELECT
        c.id,
        c.appointment_id,
        c.patient_id,
        u.name AS patient_name,
        c.doctor_id,
        d.name AS doctor_name,
        c.action,
        c.summary,
        c.actor_role,
        c.created_at
      FROM change_log c
      JOIN users u ON u.id = c.patient_id
      JOIN doctors d ON d.id = c.doctor_id
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 50
    `;

    const doctors = await getAllDoctors();

    return NextResponse.json({ appointments, history, doctors });
  } catch (err) {
    console.error("Appointments GET error:", err);
    return NextResponse.json(
      { error: "Failed to load appointments." },
      { status: 500 }
    );
  }
}
