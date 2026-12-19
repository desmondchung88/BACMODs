import { NextResponse, type NextRequest } from "next/server";
import type { SetAllCookies } from "@supabase/ssr";
import { settings } from "@/lib/auth/settings";
import { noStore, sessionClient } from "@/lib/supabase/session";

// Refresh before Server Components render. Never authorise from cookie contents.
export async function proxy(request: NextRequest) {
  const config = settings(process.env, request.nextUrl.host);
  if (config.mode !== "enabled") return NextResponse.next();

  const changes: Parameters<SetAllCookies>[0] = [];
  const client = sessionClient(config, {
    getAll: () => request.cookies.getAll(),
    setAll(updates) { changes.push(...updates); },
  });
  // A throttled refresh can queue a cookie deletion in the SDK. Preserve the
  // original session on transient failure. The page still verifies live access.
  const { error } = await client.auth.getSession();
  if (error && (!error.status || error.status === 429 || error.status === 408 || error.status >= 500)) {
    changes.length = 0;
  }
  for (const { name, value } of changes) request.cookies.set(name, value);
  const response = changes.length ? NextResponse.next({ request }) : NextResponse.next();
  for (const { name, value, options } of changes) response.cookies.set(name, value, options);
  for (const [key, value] of Object.entries(noStore)) response.headers.set(key, value);
  return response;
}

export const config = {
  matcher: ["/", "/setup", "/modules", "/timetable", "/export", "/register", "/verify-email",
    "/forgot-password", "/reset-password"],
};
