"use client";

import { useEffect, useRef, useState } from "react";
import { LogoutButton } from "./LogoutButton";
import { formatFullDateTime } from "@/lib/clinic-config";
import type { ChatMessageMeta, PendingCardMeta } from "@/lib/chat-engine";
import type { DoctorInfo, SlotOption } from "@/lib/slots";

export interface PatientAppointment {
  id: number;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialty: string;
  date: string;
  time: string;
  status: string;
  reason: string;
}

export interface ChatMessageItem {
  id: number;
  role: "user" | "assistant";
  content: string;
  meta: ChatMessageMeta | null;
}

interface PatientPortalProps {
  patientName: string;
  patientEmail: string;
  clinicDateLabel: string;
  initialAppointments: PatientAppointment[];
  initialMessages: ChatMessageItem[];
  initialPending: PendingCardMeta | null;
  doctors: DoctorInfo[];
}

const QUICK_PROMPTS = [
  "Show my appointments",
  "Book Dr. Nadia on Friday at 11",
  "Available doctors & timings",
];

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatDays(workingDays: string): string {
  const nums = workingDays.match(/\d+/g) ?? [];
  return nums.map((n) => WEEKDAY_SHORT[Number(n)] ?? "").filter(Boolean).join(", ");
}

export function PatientPortal({
  patientName,
  patientEmail,
  clinicDateLabel,
  initialAppointments,
  initialMessages,
  initialPending,
  doctors,
}: PatientPortalProps) {
  const [appointments, setAppointments] =
    useState<PatientAppointment[]>(initialAppointments);
  const [messages, setMessages] = useState<ChatMessageItem[]>(initialMessages);
  const [activePending, setActivePending] = useState<PendingCardMeta | null>(
    initialPending
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const localIdRef = useRef(-1);

  function nextLocalId() {
    localIdRef.current -= 1;
    return localIdRef.current;
  }

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, statusText, activePending]);

  async function refreshAppointments() {
    try {
      const res = await fetch("/api/appointments", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.appointments)) {
        setAppointments(data.appointments);
      }
    } catch {
      // Ignore transient refresh failure
    }
  }

  async function sendChatMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setErrorBanner(null);
    setSending(true);
    setStatusText("Sending...");
    setInput("");

    const tempUserId = nextLocalId();
    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: "user", content: trimmed, meta: null },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          errData?.error || "Unable to reach the assistant right now."
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const clean = line.trim();
          if (!clean) continue;
          const event = JSON.parse(clean);
          if (event.type === "status") {
            setStatusText(String(event.text));
          } else if (event.type === "error") {
            setErrorBanner(
              String(
                event.error ||
                  "Sorry, something went wrong. Nothing was changed."
              )
            );
          } else if (event.type === "result") {
            setMessages((prev) => [...prev, event.message]);
            setActivePending(event.pending ?? null);
            if (event.refreshAppointments) {
              await refreshAppointments();
            }
          }
        }
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "Network error. Please try again. Nothing was changed."
      );
    } finally {
      setSending(false);
      setStatusText(null);
    }
  }

  async function handleConfirmDecision(
    pendingId: number,
    decision: "confirm" | "cancel"
  ) {
    if (confirmingId !== null) return;
    setConfirmingId(pendingId);
    setErrorBanner(null);

    try {
      const res = await fetch("/api/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId, decision }),
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorBanner(
          data?.error || "Could not process confirmation. Please try again."
        );
        setActivePending(null);
        return;
      }

      setActivePending(null);
      if (data.message) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextLocalId(),
            role: "assistant",
            content: String(data.message),
            meta: null,
          },
        ]);
      }
      await refreshAppointments();
    } catch {
      setErrorBanner("Network error while confirming. Please try again.");
    } finally {
      setConfirmingId(null);
    }
  }

  function handleSlotClick(slot: SlotOption) {
    if (sending) return;
    const msg = slot.label.includes("·")
      ? slot.label
      : `${slot.doctorName} on ${formatFullDateTime(slot.date, slot.time)}`;
    void sendChatMessage(msg);
  }

  const bookedAppts = appointments.filter((a) => a.status === "BOOKED");
  const cancelledAppts = appointments.filter((a) => a.status === "CANCELLED");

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
                ShifaCare Family Clinic
              </h1>
              <p className="text-xs text-slate-500">
                {patientName} ({patientEmail}) ·{" "}
                <span className="font-medium text-teal-700">
                  Clinic date: {clinicDateLabel}
                </span>
              </p>
            </div>
          </div>
          <LogoutButton />
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-12">
        {/* Chat Panel */}
        <section className="flex h-[75vh] min-h-[480px] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Booking Assistant
              </h2>
              <p className="text-xs text-slate-500">
                Type in English or Roman Urdu (e.g. &quot;parson busy hoon, Friday kar do&quot;)
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-700">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
              Online
            </span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p className="font-medium text-slate-900">
                  Assalam-o-Alaikum, {patientName}!
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Tell me if you want to book, reschedule, or cancel an appointment. Nothing is saved until you press Confirm.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendChatMessage(prompt)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === "user";
              const msgPending = msg.meta?.pending;
              const isCurrentPending =
                Boolean(msgPending) && activePending?.id === msgPending?.id;
              const slots = msg.meta?.slots ?? [];

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      isUser
                        ? "bg-teal-600 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    {msg.content}
                  </div>

                  {/* Clickable slot options */}
                  {!isUser && slots.length > 0 && (
                    <div className="mt-2 flex max-w-[92%] flex-wrap gap-1.5">
                      {slots.map((slot) => (
                        <button
                          key={`${slot.doctorId}-${slot.date}-${slot.time}`}
                          type="button"
                          disabled={sending}
                          onClick={() => handleSlotClick(slot)}
                          className="rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                        >
                          {slot.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Active confirmation card */}
                  {!isUser && isCurrentPending && msgPending && (
                    <div className="mt-2 w-full max-w-md rounded-xl border-2 border-teal-500 bg-white p-3.5 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-teal-700">
                          Confirm {msgPending.action}
                        </span>
                        <span className="text-xs text-slate-500">
                          {msgPending.doctorSpecialty}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-slate-900">
                        {msgPending.doctorName}
                      </p>
                      {msgPending.oldDateLabel && (
                        <p className="mt-1 text-xs text-slate-500">
                          Current: {msgPending.oldDoctorName} ·{" "}
                          {msgPending.oldDateLabel}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs font-medium text-slate-800">
                        {msgPending.action === "cancel"
                          ? `Appointment: ${msgPending.dateLabel}`
                          : msgPending.action === "reschedule"
                          ? `New time: ${msgPending.dateLabel}`
                          : `Time: ${msgPending.dateLabel}`}
                      </p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          disabled={confirmingId !== null}
                          onClick={() =>
                            void handleConfirmDecision(msgPending.id, "confirm")
                          }
                          className="flex-1 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                        >
                          {confirmingId === msgPending.id
                            ? "Saving..."
                            : "Confirm"}
                        </button>
                        <button
                          type="button"
                          disabled={confirmingId !== null}
                          onClick={() =>
                            void handleConfirmDecision(msgPending.id, "cancel")
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {sending && statusText && (
              <div className="flex items-center gap-2 text-xs text-teal-700">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-teal-600" />
                <span>{statusText}</span>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {errorBanner}
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendChatMessage(input);
            }}
            className="flex gap-2 border-t border-slate-100 p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Type your message (e.g. Move my appointment to Friday)..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </section>

        {/* My Appointments + Clinic Info Sidebar */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                My appointments
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                {bookedAppts.length} active
              </span>
            </div>

            {bookedAppts.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                You have no upcoming booked appointments.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {bookedAppts.map((appt) => (
                  <li
                    key={appt.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {appt.doctor_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {appt.doctor_specialty}
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        BOOKED
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-medium text-slate-800">
                      {formatFullDateTime(appt.date, appt.time)}
                    </p>
                    {appt.reason && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        Note: {appt.reason}
                      </p>
                    )}
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          void sendChatMessage(
                            `Reschedule my ${appt.doctor_name} appointment`
                          )
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700 disabled:opacity-50"
                      >
                        Reschedule
                      </button>
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          void sendChatMessage(
                            `Cancel my ${appt.doctor_name} appointment`
                          )
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:border-red-300 hover:bg-red-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {cancelledAppts.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">
                  Cancelled ({cancelledAppts.length})
                </p>
                <ul className="mt-1.5 space-y-1">
                  {cancelledAppts.map((appt) => (
                    <li
                      key={appt.id}
                      className="text-xs text-slate-400 line-through"
                    >
                      {appt.doctor_name} ·{" "}
                      {formatFullDateTime(appt.date, appt.time)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Clinic Doctors &amp; Timings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              30-minute slots · Closed Saturday &amp; Sunday
            </p>
            <ul className="mt-3 space-y-2">
              {doctors.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-800">{doc.name}</p>
                    <p className="text-slate-500">{doc.specialty}</p>
                  </div>
                  <div className="text-right text-slate-600">
                    <p className="font-medium">{formatDays(doc.working_days)}</p>
                    <p>
                      {doc.start_time}–{doc.end_time}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </main>
    </div>
  );
}
