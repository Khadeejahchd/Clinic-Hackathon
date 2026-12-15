"use client";

import { useCallback, useEffect, useState } from "react";
import { LogoutButton } from "./LogoutButton";
import { formatFullDate } from "@/lib/clinic-config";

export interface DoctorAppointmentItem {
  id: number;
  patient_id: string;
  patient_name: string;
  date: string;
  time: string;
  status: string;
  reason: string;
}

interface DoctorScheduleProps {
  doctorName: string;
  doctorSpecialty: string;
  doctorScheduleLabel: string;
  clinicDateLabel: string;
  initialAppointments: DoctorAppointmentItem[];
}

export function DoctorSchedule({
  doctorName,
  doctorSpecialty,
  doctorScheduleLabel,
  clinicDateLabel,
  initialAppointments,
}: DoctorScheduleProps) {
  const [appointments, setAppointments] =
    useState<DoctorAppointmentItem[]>(initialAppointments);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/appointments", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.appointments)) {
        setAppointments(data.appointments);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      void refresh();
    }, 10000);
    return () => clearInterval(timer);
  }, [refresh]);

  const bookedCount = appointments.filter((a) => a.status === "BOOKED").length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-sm font-bold text-white">
              S
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900 sm:text-lg">
                {doctorName} — Schedule
              </h1>
              <p className="text-xs text-slate-500">
                {doctorSpecialty} · {doctorScheduleLabel} ·{" "}
                <span className="font-medium text-teal-700">
                  Clinic date: {clinicDateLabel}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              Read-only
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Your Appointments
              </h2>
              <p className="text-xs text-slate-500">
                {bookedCount} booked appointment{bookedCount === 1 ? "" : "s"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 pr-4">Patient</th>
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Time</th>
                  <th className="py-2.5 pr-4">Note</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {appointments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-center text-sm text-slate-500"
                    >
                      You have no scheduled appointments.
                    </td>
                  </tr>
                ) : (
                  appointments.map((appt) => (
                    <tr key={appt.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {appt.patient_name}
                      </td>
                      <td className="py-3 pr-4 text-slate-800">
                        {formatFullDate(appt.date)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-slate-800">
                        {appt.time}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-500">
                        {appt.reason || "—"}
                      </td>
                      <td className="py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            appt.status === "BOOKED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {appt.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
