import { redirect } from "next/navigation";
import { getRoleHomePath, getSession } from "@/lib/auth";
import { formatShortDate, getClinicToday } from "@/lib/clinic-config";
import { LogoutButton } from "@/components/LogoutButton";

export default async function PatientPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "patient") redirect(getRoleHomePath(session.role));

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            ShifaCare Family Clinic
          </h1>
          <p className="text-xs text-slate-500">
            Signed in as {session.name} ({session.email}) · Clinic date:{" "}
            {formatShortDate(getClinicToday())}
          </p>
        </div>
        <LogoutButton />
      </header>
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        Patient portal login verified. Booking assistant and appointments will be added in Phase 4.
      </section>
    </main>
  );
}
