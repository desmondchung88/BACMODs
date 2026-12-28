import { z } from "zod";

// This is input validation only. The database determines current membership.
const schoolEmail = z.string().trim().toLowerCase().max(254)
  .regex(/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:sit\.)?singaporetech\.edu\.sg$/)
  .refine(email => email.split("@")[0].length <= 64);

export const newPassword = z.string().max(72).refine(value =>
  Array.from(value).length >= 10 && new TextEncoder().encode(value).length <= 72);
// Matches auth-js's URL-safe PKCE flow identifier, never a verifier or auth code.
export const recoveryFlow = z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/);
export const authRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("register"), email: schoolEmail }),
  z.object({ action: z.literal("sign-in"), email: schoolEmail, password: z.string().min(1).max(256) }),
  z.object({ action: z.literal("verify-email"), email: schoolEmail, code: z.string().regex(/^\d{6}$/), password: newPassword }),
  z.object({ action: z.literal("resend"), email: schoolEmail }),
  z.object({ action: z.literal("forgot-password"), email: schoolEmail }),
  z.object({ action: z.literal("reset-password"), flow: recoveryFlow, password: newPassword }),
  z.object({ action: z.literal("sign-out") }),
  z.object({ action: z.literal("check") }),
]);

export type AuthAction = z.infer<typeof authRequest>["action"];

export function authEndpoint(action: AuthAction) {
  return action === "check" || action === "sign-out" || action === "reset-password"
    ? "/auth/session" : "/auth/attempt";
}

export function needsCaptcha(action: AuthAction) {
  return action === "sign-in" || action === "register" || action === "resend" || action === "forgot-password";
}

export const challengeToken = z.string().max(2048).regex(/^\S+$/);

// The database enforces the cooldown. This hint is only for an owner who
// already exchanged a valid recovery code and needs a replacement link.
export function recoveryWaitSeconds(sentAt?: string, now = Date.now()) {
  const sent = Date.parse(sentAt ?? "");
  if (!Number.isFinite(sent) || sent > now) return 60;
  return Math.max(0, Math.ceil((sent + 60_000 - now) / 1000));
}

export function plannerPath(value: string | null | undefined) {
  if (!value || value.length > 1024 || !/^\/(modules|timetable|export)(?:[?#]|$)/.test(value)) return null;
  return /[\\\s]/.test(value) ? null : value;
}

export function destination(path: string, share?: string, next?: string) {
  const code = share?.trim().toUpperCase();
  const page = plannerPath(path) ?? plannerPath(next);
  const params = new URLSearchParams();
  if (code && /^BACMODS-[A-Z0-9]{5}$/.test(code)) params.set("share", code);
  if (page && (params.has("share") || path === "/setup")) params.set("next", page);
  if (params.size) return "/setup?" + params.toString();
  return page ?? (path === "/setup" ? "/setup" : "/modules");
}

// Accept only destinations the planner emits, even on a hand-edited sign-in URL.
export function returnPath(value?: string | null) {
  if (value?.startsWith("/setup?")) {
    const query = new URLSearchParams(value.slice(7));
    return destination("/setup", query.get("share") ?? undefined, query.get("next") ?? undefined);
  }
  return value === "/setup" ? value : plannerPath(value) ?? "/modules";
}
