import { authEndpoint, type AuthAction } from "@/lib/auth/policy";

export class AuthFailure extends Error {
  constructor(readonly status: number, readonly reason?: string, readonly retryAfter?: number) {
    super("Authentication failed");
  }
}

export async function postAuth(action: AuthAction, fields?: FormData, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(action === "check" ? 10_000 : 30_000);
  const response = await fetch(authEndpoint(action), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...Object.fromEntries(fields ?? []), action }),
    cache: "no-store",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new AuthFailure(response.status, detail?.reason, detail?.retryAfter);
  }
  return await response.json() as { ok?: boolean; verify?: boolean; account?: string };
}

export const sessionEvent = "bacmods:session-change";

export function changeSession(path: string) {
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(sessionEvent);
    channel.postMessage("changed");
    channel.close();
  } else {
    try { localStorage.setItem(sessionEvent, String(Date.now())); } catch { /* Focus check still runs. */ }
  }
  // Discard the router cache and the old account's in-memory plan.
  window.location.replace(path);
}
