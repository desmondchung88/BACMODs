"use client";

import { createContext, useContext, useEffect, useState } from "react";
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
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    let checking = false;
    let failures = 0;
    function leave(returnTo?: string) {
      document.body.hidden = true;
      window.location.replace(returnTo ? "/?returnTo=" + encodeURIComponent(returnTo) : "/");
    }
    async function check() {
      if (document.hidden || !navigator.onLine || checking) return;
      checking = true;
      try {
        const result = await postAuth("check");
        if (cancelled) return;
        if (!result.account) throw new Error("Missing account");
        if (result.account !== account) return leave();
        failures = 0;
        setPaused(false);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthFailure && [401, 403].includes(error.status)) return leave(target);
        // Preserve in-memory picks through outages. After repeated failures
        // withhold the planner until a successful server check resumes it.
        if (navigator.onLine && ++failures >= 3) setPaused(true);
      } finally {
        checking = false;
      }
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
    window.addEventListener("pageshow", restored);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 60_000);
    return () => {
      cancelled = true;
      channel?.close();
      window.clearInterval(timer);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [account, target]);

  if (paused) return <main className="mx-auto max-w-120 p-4">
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
