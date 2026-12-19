import { NextResponse, type NextRequest } from "next/server";
import { settings } from "@/lib/auth/settings";
import { noStore } from "@/lib/supabase/session";

// Remove the one-use code from the URL before showing the form. Do not
// issue a session on GET or rely on a user-supplied destination.
export function GET(request: NextRequest) {
  const config = settings(process.env, request.nextUrl.host);
  if (config.mode !== "enabled") return new Response(null, { status: 503, headers: noStore });
  const code = request.nextUrl.searchParams.get("code");
  const valid = code && /^[a-zA-Z0-9_-]{1,512}$/.test(code);
  const path = valid ? "/reset-password" : "/forgot-password?expired=1";
  const response = NextResponse.redirect(new URL(path, config.origin), { status: 303, headers: noStore });
  response.cookies.set("bacmods-reset", valid ? code : "", {
    httpOnly: true, secure: config.origin.startsWith("https:"), sameSite: "lax",
    path: "/auth/session", maxAge: valid ? 300 : 0,
  });
  return response;
}
