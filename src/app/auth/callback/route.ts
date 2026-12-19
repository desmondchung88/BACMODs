import { NextResponse, type NextRequest } from "next/server";
import { recoveryFlow } from "@/lib/auth/policy";
import { settings } from "@/lib/auth/settings";
import { noStore } from "@/lib/supabase/session";

// Remove the one-use code from the URL before showing the form. Do not
// issue a session on GET or rely on a user-supplied destination.
export function GET(request: NextRequest) {
  const config = settings(process.env, request.nextUrl.host);
  if (config.mode !== "enabled") return new Response(null, { status: 503, headers: noStore });
  const params = request.nextUrl.searchParams;
  const codes = params.getAll("code");
  const ids = params.getAll("sb_flow_id");
  const flow = recoveryFlow.safeParse(ids[0]);
  const options = { status: 303, headers: noStore };
  if (codes.length !== 1 || !/^[a-zA-Z0-9_-]{1,512}$/.test(codes[0]) ||
      ids.length !== 1 || !flow.success ||
      !request.cookies.has(`bacmods-recovery-flow-${flow.data}-code-verifier`)) {
    return NextResponse.redirect(new URL("/forgot-password?expired=1", config.origin), options);
  }
  const response = NextResponse.redirect(new URL("/reset-password?flow=" + flow.data, config.origin), options);
  response.cookies.set("bacmods-reset-" + flow.data, codes[0], {
    httpOnly: true, secure: config.origin.startsWith("https:"), sameSite: "lax",
    path: "/auth/session", maxAge: 300,
  });
  return response;
}
