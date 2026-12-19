import type { AuthAction } from "@/lib/auth/policy";

export async function postAuth(action: AuthAction, fields?: FormData) {
  const response = await fetch("/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...Object.fromEntries(fields ?? []), action }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Authentication failed");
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
