import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "__session";

/**
 * Presence-only auth gate for /portal/**. Requests without a `__session`
 * cookie are bounced to /sign-in before any client render — removing the
 * unauthenticated flash that useRequireAuth's effect-based redirect caused.
 *
 * Security note: the cookie's mere presence is NOT proof of a valid session
 * (an expired or forged token still passes this check). Real authorization
 * is enforced independently on every API route via ID-token verification
 * and in Firestore security rules; this gate only improves UX.
 */
export function middleware(req: NextRequest) {
  if (req.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/portal/:path*"],
};
