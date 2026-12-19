import { NextResponse, type NextRequest } from "next/server";
import { authRequest } from "@/lib/auth/policy";
import { settings } from "@/lib/auth/settings";
import { verifiedAccount } from "@/lib/supabase/server";
import { noStore, sessionClient } from "@/lib/supabase/session";

function reject(status = 400) {
  // Never forward provider errors (including whether a mailbox is listed).
  return NextResponse.json({ ok: false }, { status, headers: noStore });
}

export async function POST(request: NextRequest) {
  const config = settings(process.env, request.nextUrl.host);
  if (config.mode !== "enabled") return reject(503);
  if (request.headers.get("origin") !== config.origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") return reject(403);
  const parsed = authRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reject();

  const input = parsed.data;
  const recovery = input.action === "forgot-password" || input.action === "reset-password";
  // Only commit SDK cookies on success. A failed login or membership check
  // must not replace the current browser session with an ineligible account.
  const response = NextResponse.json({ ok: true }, { headers: noStore });
  const client = sessionClient(config, {
    getAll: () => request.cookies.getAll(),
    setAll(updates) {
      for (const { name, value, options } of updates) {
        response.cookies.set(name, value, options);
      }
    },
  }, recovery);
  const auth = client.auth;
  try {
    switch (input.action) {
      case "sign-out": {
        // Always clear this device even if the remote session already expired.
        await auth.signOut({ scope: "local" }).catch(() => null);
        for (const { name } of request.cookies.getAll()) {
          if (/^bacmods-(session|recovery)([.-]|$)/.test(name)) response.cookies.delete(name);
        }
        response.cookies.delete({ name: "bacmods-reset", path: "/auth/session" });
        return response;
      }
      case "check": {
        const account = await verifiedAccount(config, client);
        if (!account) return reject(401);
        const result = NextResponse.json({ account }, { headers: noStore });
        for (const cookie of response.cookies.getAll()) result.cookies.set(cookie);
        return result;
      }
      case "forgot-password": {
        // Starting PKCE writes verifier cookies. Branching on membership here
        // would disclose the private list through Set-Cookie, even with a generic body.
        await auth.resetPasswordForEmail(input.email, { redirectTo: config.origin + "/auth/callback" });
        return response;
      }
      case "reset-password": {
        const code = request.cookies.get("bacmods-reset")?.value;
        if (!code) return reject();
        const exchange = await auth.exchangeCodeForSession(code);
        if (exchange.error || !await verifiedAccount(config, client)) return reject();
        const { error } = await auth.updateUser({ password: input.password });
        await auth.signOut({ scope: "local" });
        if (error) return reject();
        // Never send a recovery session to the browser.
        const done = NextResponse.json({ ok: true }, { headers: noStore });
        done.cookies.delete({ name: "bacmods-reset", path: "/auth/session" });
        for (const { name } of request.cookies.getAll()) {
          if (name.startsWith("bacmods-recovery")) done.cookies.delete(name);
        }
        return done;
      }
      case "register": {
        const { error, data } = await auth.signUp({ email: input.email, password: input.password });
        if (error || data.session) return reject();
        return response;
      }
      case "resend": {
        const { error } = await auth.resend({ type: "signup", email: input.email });
        return error ? reject() : response;
      }
      case "sign-in": {
        const { error } = await auth.signInWithPassword({ email: input.email, password: input.password });
        if (error?.code === "email_not_confirmed") {
          return NextResponse.json({ verify: true }, { headers: noStore });
        }
        if (error) return reject();
        break;
      }
      case "verify-email": {
        const { error } = await auth.verifyOtp({ type: "signup", email: input.email, token: input.code });
        if (error) return reject();
        break;
      }
    }
    return await verifiedAccount(config, client) ? response : reject(403);
  } catch {
    return reject(503);
  }
}
