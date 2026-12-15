import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getSql } from "@/lib/db";
import {
  processPatientChatTurn,
  type PendingCardMeta,
} from "@/lib/chat-engine";
import { formatFullDateTime } from "@/lib/clinic-config";
import { getAllDoctors } from "@/lib/slots";

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.role !== "patient") {
      return NextResponse.json(
        { error: "Chat is only available for patients." },
        { status: 403 }
      );
    }

    const sql = getSql();
    const [messageRows, pendingRows, doctors] = await Promise.all([
      sql`
        SELECT id, role, content, meta, created_at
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
    let activePending: PendingCardMeta | null = null;
    if (pendingRows.length > 0) {
      const p = pendingRows[0];
      const doc = doctorMap.get(String(p.doctor_id));
      const oldDoc = p.old_doctor_id
        ? doctorMap.get(String(p.old_doctor_id))
        : undefined;
      if (doc) {
        activePending = {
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

    return NextResponse.json({
      messages: messageRows.map((m) => ({
        id: Number(m.id),
        role: String(m.role),
        content: String(m.content),
        meta: m.meta ?? null,
      })),
      activePending,
    });
  } catch (err) {
    console.error("Chat GET error:", err);
    return NextResponse.json(
      { error: "Failed to load chat history." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "patient") {
    return NextResponse.json(
      { error: "Only patients can use the booking assistant." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const message =
    typeof body?.message === "string" ? body.message.trim() : "";

  if (!message) {
    return NextResponse.json(
      { error: "Please enter a message." },
      { status: 400 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (payload: unknown) => {
        controller.enqueue(encoder.encode(JSON.stringify(payload) + "\n"));
      };

      try {
        const result = await processPatientChatTurn(
          session.userId,
          message,
          (statusText) => {
            emit({ type: "status", text: statusText });
          }
        );
        emit({ type: "result", ...result });
      } catch (err) {
        console.error("Chat POST error:", err);
        emit({
          type: "error",
          error:
            "Sorry, the AI assistant could not process your request right now. Please try again. Nothing was changed.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
