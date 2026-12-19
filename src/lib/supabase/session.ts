import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import type { AuthSettings } from "@/lib/auth/settings";

export const noStore = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" };

// Only the server uses the SDK. Forms never receive access or refresh tokens.
export function sessionClient(config: AuthSettings, cookies: CookieMethodsServer, recovery = false) {
  return createServerClient(config.url, config.publishable, {
    cookieOptions: {
      name: recovery ? "bacmods-recovery" : "bacmods-session",
      httpOnly: true,
      secure: config.origin.startsWith("https:"),
      sameSite: "lax",
      path: "/",
    },
    cookies,
    global: { fetch: uncached },
  });
}

export function uncached(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { ...init, cache: "no-store" });
}
