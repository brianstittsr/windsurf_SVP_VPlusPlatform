import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase-admin";

const SESSION_COOKIE = "__session"; // must match middleware.ts
const SESSION_MAX_AGE_SECONDS = 55 * 60; // ID tokens live ~1h; stay under it

/**
 * POST /api/auth/session — verifies the caller's Firebase ID token and sets
 * an httpOnly `__session` cookie holding it. The cookie is a presence-only
 * navigation gate for middleware.ts; real verification still happens on
 * every API route and in Firestore rules.
 */
export async function POST(req: NextRequest) {
  if (!adminAuth) {
    return NextResponse.json({ error: "Auth is not configured" }, { status: 503 });
  }
  const authorization = req.headers.get("authorization") || "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await adminAuth.verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const res = NextResponse.json({ data: { ok: true } });
  res.cookies.set(SESSION_COOKIE, idToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}

/** DELETE /api/auth/session — clears the session cookie on sign-out. */
export async function DELETE() {
  const res = NextResponse.json({ data: { ok: true } });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
