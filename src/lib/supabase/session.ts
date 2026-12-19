import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import type { AuthSettings } from "@/lib/auth/settings";

export const noStore = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" };

// Only the server uses the SDK. Forms never receive access or refresh tokens.
export function sessionClient(config: AuthSettings, cookies: CookieMethodsServer,
  mode: "session" | "recovery" | "suppressed-recovery" = "session") {
  const recovery = mode !== "session";
  return createServerClient(config.url, config.publishable, {
    auth: { experimental: { appendPkceFlowIdToRedirects: recovery } },
    cookieOptions: {
      name: recovery ? "bacmods-recovery" : "bacmods-session",
      httpOnly: true,
      secure: config.origin.startsWith("https:"),
      sameSite: "lax",
      path: "/",
    },
    cookies,
    // Let the SDK create an identical verifier cookie for a denied or duplicate
    // request, but stop before Auth can supersede an earlier challenge.
    global: { fetch: mode === "suppressed-recovery"
      ? async () => Response.json({ message: "Cooldown" }, { status: 429 })
      : uncached },
  });
}

export function uncached(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { ...init, cache: "no-store" });
}
