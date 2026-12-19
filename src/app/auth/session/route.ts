import { NextResponse, type NextRequest } from "next/server";
import { isAuthError, type AuthError } from "@supabase/supabase-js";
import { authRequest } from "@/lib/auth/policy";
import { settings } from "@/lib/auth/settings";
import { verifiedAccount } from "@/lib/supabase/server";
import { noStore, sessionClient } from "@/lib/supabase/session";

function reject(status = 400, reason?: "reused" | "recover") {
  // Never forward provider errors (including whether a mailbox is listed).
  return NextResponse.json({ ok: false, reason }, { status, headers: noStore });
}

function providerStatus(error: AuthError) {
  if (error.status === 429) return 429;
  return !error.status || error.status >= 500 || error.status === 408 ? 503 : 400;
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
        let result;
        try {
          const account = await verifiedAccount(config, client);
          if (!account) return reject(401);
          result = NextResponse.json({ account }, { headers: noStore });
        } catch (error) {
          result = reject(isAuthError(error) ? providerStatus(error) : 503);
        }
        // A token rotation may succeed before the eligibility RPC fails.
        // Keep the replacement session, but ignore a throttled refresh's deletion.
        const cookies = response.cookies.getAll();
        if (cookies.some(cookie => cookie.value)) {
          for (const cookie of cookies) result.cookies.set(cookie);
        }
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
        if (exchange.error) return reject(providerStatus(exchange.error));
        if (!exchange.data.session || !await verifiedAccount(config, client)) return reject();
        const { error } = await auth.updateUser({ password: input.password });
        await auth.signOut({ scope: "local" }).catch(() => null);
        if (error) return reject(providerStatus(error), error.code === "same_password" ? "reused" : undefined);
        // Never send a recovery session to the browser.
        const done = NextResponse.json({ ok: true }, { headers: noStore });
        done.cookies.delete({ name: "bacmods-reset", path: "/auth/session" });
        for (const { name } of request.cookies.getAll()) {
          if (name.startsWith("bacmods-recovery")) done.cookies.delete(name);
        }
        return done;
      }
      case "register":
      case "resend": {
        // Never accept a caller-selected password before inbox verification.
        // Supabase requires a password to send the signup (not magic link) template.
        const { error } = input.action === "register"
          ? await auth.signUp({ email: input.email, password: crypto.randomUUID() })
          : await auth.resend({ type: "signup", email: input.email });
        if (error && providerStatus(error) === 503) return reject(503);
        // The hook denial and per-address cooldown must look like success,
        // including headers. Discard SDK cookies (signup OTP needs no PKCE).
        return NextResponse.json({ ok: true }, { headers: noStore });
      }
      case "sign-in": {
        const { error } = await auth.signInWithPassword({ email: input.email, password: input.password });
        if (error?.code === "email_not_confirmed") {
          return NextResponse.json({ verify: true }, { headers: noStore });
        }
        if (error) return reject(providerStatus(error));
        break;
      }
      case "verify-email": {
        const { data, error } = await auth.verifyOtp({ type: "signup", email: input.email, token: input.code });
        if (error) return reject(providerStatus(error));
        if (!data.session || data.user?.email?.toLowerCase() !== input.email) return reject();
        // First confirmation clears the untrusted password in the database.
        // Only release this session after the verified owner sets a new one.
        try {
          if (await verifiedAccount(config, client) !== data.user.id) return reject(403, "recover");
          const update = await auth.updateUser({ password: input.password });
          if (update.error) return reject(providerStatus(update.error), "recover");
          return response;
        } catch {
          return reject(503, "recover");
        }
      }
    }
    return await verifiedAccount(config, client) ? response : reject(403);
  } catch (error) {
    return reject(isAuthError(error) ? providerStatus(error) : 503);
  }
}
