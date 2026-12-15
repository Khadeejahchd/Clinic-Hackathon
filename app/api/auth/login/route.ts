import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getSql } from "@/lib/db";
import {
  getSessionCookieOptions,
  signSessionToken,
  type SessionUser,
  type UserRole,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const sql = getSql();
    const rows = await sql`
      SELECT id, email, name, role, doctor_id, password_hash
      FROM users
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const row = rows[0];
    const valid = await bcrypt.compare(password, String(row.password_hash));
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const user: SessionUser = {
      userId: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      doctorId: row.doctor_id ? String(row.doctor_id) : null,
    };

    const token = await signSessionToken(user);
    const response = NextResponse.json({ user });
    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.nextUrl.protocol === "https:";
    const cookieOpts = getSessionCookieOptions(isHttps);
    response.cookies.set(cookieOpts.name, token, {
      httpOnly: cookieOpts.httpOnly,
      sameSite: cookieOpts.sameSite,
      secure: cookieOpts.secure,
      path: cookieOpts.path,
      maxAge: cookieOpts.maxAge,
    });
    return response;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Unable to sign in right now. Please try again." },
      { status: 500 }
    );
  }
}
