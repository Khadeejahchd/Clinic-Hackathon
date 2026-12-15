"use client";

import { useCallback, useEffect, useState } from "react";
import { LogoutButton } from "./LogoutButton";
import { formatFullDate } from "@/lib/clinic-config";
import type { DoctorInfo } from "@/lib/slots";

export interface ReceptionAppointment {
  id: number;
  patient_id: string;
  patient_name: string;
  patient_email: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialty: string;
  date: string;
  time: string;
  status: string;
  reason: string;
}

export interface ChangeLogEntry {
  id: number;
  action: string;
  summary: string;
  patient_name: string;
  doctor_name: string;
  actor_role: string;
  created_at: string;
}

interface ReceptionDashboardProps {
  receptionName: string;
  receptionEmail: string;
  clinicDateLabel: string;
  initialAppointments: ReceptionAppointment[];
  initialHistory: ChangeLogEntry[];
  doctors: DoctorInfo[];
}

export function ReceptionDashboard({
  receptionName,
  receptionEmail,
  clinicDateLabel,
  initialAppointments,
  initialHistory,
  doctors,
}: ReceptionDashboardProps) {
  const [appointments, setAppointments] =
    useState<ReceptionAppointment[]>(initialAppointments);
  const [history, setHistory] = useState<ChangeLogEntry[]>(initialHistory);
  const [doctorFilter, setDoctorFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(
    async (docId: string, dateVal: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (docId) params.set("doctorId", docId);
        if (dateVal) params.set("date", dateVal);
        const qs = params.toString();
        const res = await fetch(`/api/appointments${qs ? `?${qs}` : ""}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.appointments)) {
          setAppointments(data.appointments);
        }
        if (Array.isArray(data.history)) {
          setHistory(data.history);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Auto-refresh every 8 seconds so live changes from patients appear automatically
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchData(doctorFilter, dateFilter);
    }, 8000);
    return () => clearInterval(timer);
  }, [doctorFilter, dateFilter, fetchData]);

  function handleDoctorChange(val: string) {
    setDoctorFilter(val);
    void fetchData(val, dateFilter);
  }

  function handleDateChange(val: string) {
    setDateFilter(val);
    void fetchData(doctorFilter, val);
  }

  async function handleResetDemo() {
    if (resetting) return;
    setResetting(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/reset", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Failed to reset demo data.");
        return;
      }
      setDoctorFilter("");
      setDateFilter("");
      await fetchData("", "");
      setNotice("Demo data reset to the 3 initial appointments.");
    } catch {
      setError("Network error while resetting demo data.");
    } finally {
      setResetting(false);
    }
  }

  const bookedCount = appointments.filter((a) => a.status === "BOOKED").length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-sm font-bold text-white">
              S
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900 sm:text-lg">
                ShifaCare Reception Desk
              </h1>
              <p className="text-xs text-slate-500">
                {receptionName} ({receptionEmail}) ·{" "}
                <span className="font-medium text-teal-700">
                  Clinic date: {clinicDateLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleResetDemo()}
              disabled={resetting}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {resetting ? "Resetting..." : "Reset demo data"}
            </button>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-5">
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {/* Filters + Appointments Table */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                All Appointments
              </h2>
              <p className="text-xs text-slate-500">
                {bookedCount} booked · {appointments.length} total shown
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by doctor"
                value={doctorFilter}
                onChange={(e) => handleDoctorChange(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="">All doctors</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.specialty})
                  </option>
                ))}
              </select>

              <input
                aria-label="Filter by date"
                type="date"
                value={dateFilter}
                onChange={(e) => handleDateChange(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-teal-600 focus:outline-none"
              />

              {(doctorFilter || dateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setDoctorFilter("");
                    setDateFilter("");
                    void fetchData("", "");
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Clear filters
                </button>
              )}

              <button
                type="button"
                onClick={() => void fetchData(doctorFilter, dateFilter)}
                disabled={loading}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loading ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 pr-4">Patient</th>
                  <th className="py-2.5 pr-4">Doctor</th>
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Time</th>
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
                      No appointments match the selected filters.
                    </td>
                  </tr>
                ) : (
                  appointments.map((appt) => (
                    <tr key={appt.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">
                          {appt.patient_name}
                        </p>
                        {appt.reason && (
                          <p className="text-xs text-slate-500">
                            {appt.reason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-800">
                          {appt.doctor_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {appt.doctor_specialty}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-slate-800">
                        {formatFullDate(appt.date)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-slate-800">
                        {appt.time}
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

        {/* Change History */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Change History
          </h2>
          <p className="text-xs text-slate-500">
            Every booking, reschedule, and cancellation made by patients
          </p>

          {history.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
              No changes recorded yet since the last reset.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {history.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                        item.action === "BOOKED"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.action === "RESCHEDULED"
                          ? "bg-sky-100 text-sky-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {item.action}
                    </span>
                    <span className="font-medium text-slate-900">
                      {item.patient_name}:
                    </span>
                    <span className="text-slate-700">{item.summary}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
