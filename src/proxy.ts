import { NextResponse, type NextRequest } from "next/server";
import { settings } from "@/lib/auth/settings";
import { noStore, sessionClient } from "@/lib/supabase/session";

// Refresh before Server Components render. Never authorise from cookie contents.
export async function proxy(request: NextRequest) {
  const config = settings(process.env, request.nextUrl.host);
  if (config.mode !== "enabled") return NextResponse.next();

  let response = NextResponse.next();
  const client = sessionClient(config, {
    getAll: () => request.cookies.getAll(),
    setAll(updates) {
      for (const { name, value } of updates) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of updates) response.cookies.set(name, value, options);
    },
  });
  // Ignore the result. The page independently calls getUser and checks eligibility.
  await client.auth.getSession();
  for (const [key, value] of Object.entries(noStore)) response.headers.set(key, value);
  return response;
}

export const config = {
  matcher: ["/", "/setup", "/modules", "/timetable", "/export", "/register", "/verify-email",
    "/forgot-password", "/reset-password"],
};
