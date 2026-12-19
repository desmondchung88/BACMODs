"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createPlanStore, PlanContext } from "@/hooks/use-plan";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { changeSession, postAuth, sessionEvent } from "./session";

const SignedIn = createContext(false);

// Preserve unsaved edits between client-side navigations in the same tab.
// Server renders get a fresh store and never read storage.
let current: { account: string | null; store: ReturnType<typeof createPlanStore> } | undefined;
function tabStore(account: string | null) {
  if (typeof window === "undefined") return createPlanStore(account);
  if (!current || current.account !== account) current = { account, store: createPlanStore(account) };
  return current.store;
}

export default function PlannerSession({ account, children }: {
  account: string | null;
  children: React.ReactNode;
}) {
  const [store] = useState(() => tabStore(account));
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    function leave() {
      document.body.hidden = true;
      window.location.replace("/");
    }
    async function check() {
      if (document.hidden || !navigator.onLine) return;
      const result = await postAuth("check").catch(() => null);
      if (!cancelled && result?.account !== account) leave();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    function storage(event: StorageEvent) {
      if (event.key === sessionEvent) leave();
    }
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(sessionEvent) : null;
    if (channel) channel.onmessage = leave;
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
  }, [account]);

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
