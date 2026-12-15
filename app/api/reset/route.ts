import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resetDemoData } from "@/lib/seed-data";

export async function POST() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.role !== "reception") {
      return NextResponse.json(
        { error: "Only reception can reset demo data." },
        { status: 403 }
      );
    }

    await resetDemoData();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Reset error:", err);
    return NextResponse.json(
      { error: "Failed to reset demo data." },
      { status: 500 }
    );
  }
}
