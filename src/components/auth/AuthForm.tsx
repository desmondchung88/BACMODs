"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Banner from "@/components/ui/Banner";
import Button from "@/components/ui/Button";
import TextInput from "@/components/ui/TextInput";
import { authRequest, returnPath, type AuthAction } from "@/lib/auth/policy";
import { AuthFailure, changeSession, postAuth } from "./session";

export type Step = Exclude<AuthAction, "resend" | "sign-out" | "check">;

const copy = {
  "sign-in": ["Sign in", "Use your SIT email and BACMODS password.", "Sign in"],
  register: ["Register", "Create a BACMODS account with your SIT email.", "Send code"],
  "verify-email": ["Verify your email", "If eligible, enter the six-digit code from your SIT Outlook inbox and choose a BACMODS password.", "Verify email"],
  "forgot-password": ["Forgot password?", "We’ll send a reset link to your SIT inbox. Open it in this browser.", "Send reset link"],
  "reset-password": ["Reset password", "Choose a new password for BACMODS.", "Save password"],
};
const errors = {
  "sign-in": "Couldn’t sign in. Check your details and tester access, then try again.",
  register: "Couldn’t register. Check your SIT email and try again.",
  "verify-email": "Check the code and your email. If the code expired, request a new one.",
  resend: "Couldn’t send a new code. Wait a minute and try again.",
  "forgot-password": "Couldn’t request a reset link. Try again later.",
  "reset-password": "Couldn’t reset your password. Request a fresh link and try again in the same browser.",
};
const linkClass = "focus-ring rounded-chip font-medium text-primary underline underline-offset-2";

export default function AuthForm({ step, flow }: { step: Step; flow?: string }) {
  const params = useSearchParams();
  const target = returnPath(params.get("returnTo"));
  const query = params.has("returnTo") ? "?returnTo=" + encodeURIComponent(target) : "";
  const [screen, setScreen] = useState(step);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(params.has("expired") ? "That link expired. Request another one." : "");
  const [title, intro, action] = copy[screen];
  const registering = screen === "register";
  const verifying = screen === "verify-email";
  const resetting = screen === "reset-password";
  const forgot = screen === "forgot-password";
  const choosingPassword = verifying || resetting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const request = submitter?.id === "resend" ? "resend" : screen;
    const fields = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    const parsed = authRequest.safeParse({ action: request, ...Object.fromEntries(fields) });
    if (!parsed.success) {
      setError(choosingPassword && parsed.error.issues.some(issue => issue.path[0] === "password")
        ? "Use at least 10 characters and at most 72 bytes. Some characters use several bytes."
        : "Check your SIT email and the required fields.");
      return;
    }
    if (request === "resend") {
      fields.delete("code");
      fields.delete("password");
    }
    setBusy(true);
    try {
      const result = await postAuth(request, fields);
      if (request === "resend") {
        setNotice("If eligible, check your SIT Outlook inbox for a new code. Allow a minute between requests.");
      } else if (forgot) {
        setNotice("If the account is eligible, check your SIT Outlook inbox for a reset link. Allow a minute between requests.");
      } else if (registering || result.verify) {
        setScreen("verify-email");
      } else if (resetting) {
        setScreen("sign-in");
        setNotice("Password updated. Sign in with your new password.");
      } else {
        changeSession(target);
      }
    } catch (failure) {
      if (failure instanceof AuthFailure && failure.reason === "recover") {
        setScreen("forgot-password");
        setError("Email verified. Once you have access, request a reset link to set your password.");
      } else if (failure instanceof AuthFailure && failure.reason === "reused") {
        setError("Choose a different password. Request a new link to try again.");
      } else if (failure instanceof AuthFailure && failure.status === 429) {
        setError(forgot
          ? "Too many pending reset requests. Use an existing link or try again in 15 minutes."
          : "Too many attempts. Wait a minute and try again.");
      } else if (!(failure instanceof AuthFailure) || failure.status >= 500) {
        setError("Account access is unavailable. Try again later.");
      } else {
        setError(errors[request]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 rounded-sheet border border-line bg-card p-5 sm:p-8 lg:mt-8">
      <div className="flex flex-col gap-2" aria-live="polite">
        <h1 className="text-heading">{title}</h1>
        <p className="text-body text-fg-secondary">{intro}</p>
      </div>
      {notice && <Banner>{notice}</Banner>}
      {error && <Banner variant="error">{error}</Banner>}
      <form method="post" onSubmit={submit} className="flex flex-col gap-4">
        {resetting && <input type="hidden" name="flow" value={flow} />}
        {!resetting && <TextInput label="SIT email" name="email" type="email" autoComplete="email" required
          helper={registering ? "Use your approved SIT student or staff address." : undefined} />}
        {verifying && (
          <TextInput label="Verification code" name="code" autoComplete="one-time-code" inputMode="numeric"
            maxLength={6} pattern="[0-9]{6}" required />
        )}
        {!registering && !forgot && (
          <TextInput key={screen} name="password" label={choosingPassword ? "New password" : "Password"} type="password"
            autoComplete={choosingPassword ? "new-password" : "current-password"} required
            minLength={choosingPassword ? 10 : 1} maxLength={256}
            helper={choosingPassword ? "Use at least 10 characters and at most 72 bytes." : undefined} />
        )}
        <Button type="submit" size="large" fullWidth disabled={busy}>{busy ? "Please wait…" : action}</Button>
        {verifying && <Button type="submit" id="resend" variant="secondary" disabled={busy} formNoValidate>Resend code</Button>}
      </form>
      {screen === "sign-in" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-body text-fg-secondary">
          <Link className={linkClass} href={"/forgot-password" + query}>Forgot password?</Link>
          <span>New to BACMODS? <Link className={linkClass} href={"/register" + query}>Register</Link></span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-4">
          <Link className={linkClass} href={"/" + query}>Back to sign in</Link>
          {resetting && <Link className={linkClass} href="/forgot-password">Request a new link</Link>}
        </div>
      )}
    </div>
  );
}
