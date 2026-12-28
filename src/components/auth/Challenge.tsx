"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import Banner from "@/components/ui/Banner";

type Turnstile = {
  render(element: HTMLElement, options: {
    sitekey: string;
    size: "flexible" | "compact";
    "response-field": false;
    callback: (token: string) => void;
    "expired-callback": () => void;
    "timeout-callback": () => void;
    "error-callback": () => void;
  }): string;
  remove(id: string): void;
};

// Next shares one script download across route changes. Resolve every waiting
// form from the same load event, but keep tokens and widgets per mount.
let resolveScript: (api: Turnstile | null) => void;
const script = new Promise<Turnstile | null>(resolve => { resolveScript = resolve; });
function loaded() {
  const api = (window as Window & { turnstile?: Turnstile }).turnstile;
  if (api) resolveScript(api);
}

export default function Challenge({ siteKey, onToken }: {
  siteKey: string; onToken: (token: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setFailed(true), 15_000);
    let active = true;
    function invalidate() {
      if (active) onToken("");
    }
    function fail() {
      invalidate();
      if (active) setFailed(true);
    }
    let remove: (() => void) | undefined;
    script.then(api => {
      if (!active || !container.current) return;
      window.clearTimeout(timeout);
      if (!api) return fail();
      const id = api.render(container.current, {
        sitekey: siteKey, size: container.current.clientWidth < 300 ? "compact" : "flexible",
        "response-field": false,
        callback(token) {
          if (active) {
            setFailed(false);
            onToken(token);
          }
        },
        "expired-callback": invalidate,
        "timeout-callback": invalidate,
        "error-callback": fail,
      });
      remove = () => api.remove(id);
    }).catch(fail);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      onToken("");
      remove?.();
    };
  }, [siteKey, onToken]);

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onLoad={loaded} onReady={loaded} onError={() => resolveScript(null)} />
      <div ref={container} />
      {failed && <Banner variant="error">Security check unavailable. Reload the page to try again.</Banner>}
    </>
  );
}
