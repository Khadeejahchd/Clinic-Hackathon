import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getSql } from "@/lib/db";
import { confirmPendingAction, dismissPendingForUser } from "@/lib/confirm";

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.role !== "patient") {
      return NextResponse.json(
        { error: "Only patients can confirm appointment changes." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const pendingId = Number(body?.pendingId);
    const decision = body?.decision === "cancel" ? "cancel" : "confirm";

    if (!Number.isInteger(pendingId) || pendingId <= 0) {
      return NextResponse.json(
        { error: "Valid pendingId is required." },
        { status: 400 }
      );
    }

    if (decision === "cancel") {
      const deleted = await dismissPendingForUser(session.userId, pendingId);
      if (!deleted) {
        return NextResponse.json(
          { error: "Pending confirmation not found." },
          { status: 404 }
        );
      }
      const message = "Okay, I've cancelled that request. Nothing was changed.";
      const sql = getSql();
      await sql`
        INSERT INTO messages (user_id, role, content)
        VALUES (${session.userId}, 'assistant', ${message})
      `;
      return NextResponse.json({ ok: true, cancelled: true, message });
    }

    const result = await confirmPendingAction(session.userId, pendingId);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      ok: true,
      action: result.action,
      message: result.message,
      appointment: result.appointment,
    });
  } catch (err) {
    console.error("Confirm error:", err);
    return NextResponse.json(
      { error: "Failed to process confirmation. Please try again." },
      { status: 500 }
    );
  }
}
