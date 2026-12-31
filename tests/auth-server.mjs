import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

export const origin = "http://127.0.0.1:3217";

export async function startAuthServer(backend, publishable, secret, siteKey = "") {
  // Never send test credentials to an existing process on the fixture port.
  const probe = createServer().listen(3217, "127.0.0.1");
  await once(probe, "listening");
  await new Promise(resolve => probe.close(resolve));
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3217"], {
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, APP_URL: origin, AUTH_ENABLED: "true", TURNSTILE_SITE_KEY: siteKey,
      SUPABASE_URL: backend, NEXT_PUBLIC_SUPABASE_URL: backend,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: secret },
  });
  // Retain only diagnostic codes. Raw SDK errors and URLs may include secrets.
  let diagnostic = "no startup error code";
  for (const stream of [app.stdout, app.stderr]) {
    stream.on("data", chunk => {
      const code = chunk.toString().match(/\b(EADDRINUSE|EACCES|ENOENT|MODULE_NOT_FOUND|ECONNREFUSED)\b/);
      if (code) diagnostic = code[0];
    });
  }
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && app.exitCode === null && !app.signalCode) {
    const result = await fetch(origin, { signal: AbortSignal.timeout(1500), redirect: "error" }).catch(() => null);
    if (result?.ok && app.exitCode === null) return app;
    if (result) diagnostic = "HTTP " + result.status;
    await wait(250);
  }
  app.kill();
  throw new Error(`Next.js failed readiness (exit ${app.exitCode ?? "timeout"}, ${diagnostic})`);
}
