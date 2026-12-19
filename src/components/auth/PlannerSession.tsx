"use client";

import { createContext, useContext, useLayoutEffect, useState } from "react";
import { createPlanStore, PlanContext } from "@/hooks/use-plan";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { AuthFailure, changeSession, postAuth, sessionEvent } from "./session";
import Banner from "@/components/ui/Banner";

const SignedIn = createContext(false);

// Preserve unsaved edits between client-side navigations in the same tab.
// Server renders get a fresh store and never read storage.
let current: { account: string | null; store: ReturnType<typeof createPlanStore> } | undefined;
function tabStore(account: string | null) {
  if (typeof window === "undefined") return createPlanStore(account);
  if (!current || current.account !== account) current = { account, store: createPlanStore(account) };
  return current.store;
}

export default function PlannerSession({ account, target, children }: {
  account: string | null;
  target: string;
  children: React.ReactNode;
}) {
  const [store] = useState(() => tabStore(account));
  const [access, setAccess] = useState<"checking" | "ready" | "paused">(account ? "checking" : "ready");
  useLayoutEffect(() => {
    if (!account) return;
    let cancelled = false;
    let pending: AbortController | undefined;
    let failures = 0;
    function leave(returnTo?: string) {
      cancelled = true;
      pending?.abort();
      document.body.hidden = true;
      window.location.replace(returnTo ? "/?returnTo=" + encodeURIComponent(returnTo) : "/");
    }
    async function check() {
      if (cancelled || document.hidden || pending) return;
      if (!navigator.onLine) {
        setAccess(previous => previous === "ready" ? previous : "paused");
        return;
      }
      const attempt = new AbortController();
      pending = attempt;
      try {
        const result = await postAuth("check", undefined, attempt.signal);
        if (cancelled || attempt.signal.aborted) return;
        if (!result.account) throw new Error("Missing account");
        if (result.account !== account) return leave();
        failures = 0;
        setAccess("ready");
      } catch (error) {
        if (cancelled || attempt.signal.aborted) return;
        if (error instanceof AuthFailure && [401, 403].includes(error.status)) return leave(target);
        // Preserve in-memory picks through outages. After repeated failures
        // withhold the planner until a successful server check resumes it.
        const pause = navigator.onLine && ++failures >= 3;
        setAccess(previous => previous === "ready" && !pause ? "ready" : "paused");
      } finally {
        if (pending === attempt) pending = undefined;
      }
    }
    function hide() {
      pending?.abort();
      pending = undefined;
      setAccess("checking");
    }
    function visibility() {
      if (document.hidden) hide();
      else void check();
    }
    function leavingDocument() {
      // The browser may snapshot the DOM before React processes a state update.
      document.body.hidden = true;
      hide();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    function storage(event: StorageEvent) {
      if (event.key === sessionEvent) leave();
    }
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(sessionEvent) : null;
    if (channel) channel.onmessage = () => leave();
    window.addEventListener("storage", storage);
    window.addEventListener("pagehide", leavingDocument);
    window.addEventListener("pageshow", restored);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(check, 60_000);
    void check();
    return () => {
      cancelled = true;
      // Next Activity retains state across Back/Forward. Revoke the rendered
      // view synchronously on deactivation, keeping the tab's plan store.
      hide();
      channel?.close();
      window.clearInterval(timer);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", leavingDocument);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [account, target]);

  if (access === "checking") return <main className="mx-auto max-w-120 p-4" role="status">Checking account access…</main>;
  if (access === "paused") return <main className="mx-auto max-w-120 p-4">
    <Banner variant="error">Account access is unavailable. We’ll retry automatically.</Banner>
  </main>;
  return <SignedIn value={!!account}><PlanContext value={store}>{children}</PlanContext></SignedIn>;
}

export function SignOut() {
  const signedIn = useContext(SignedIn);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!signedIn) return null;
  async function signOut() {
    setBusy(true);
    try {
      await postAuth("sign-out");
      changeSession("/");
    } catch {
      toast("Couldn’t sign out. Check your connection and try again.");
      setBusy(false);
    }
  }
  return <Button variant="secondary" onClick={signOut} disabled={busy}>Sign out</Button>;
}
