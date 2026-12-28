// Only run against a fresh, disposable local stack with the repo's default ports.
// Local CLI status arrives on stdin. Never print Auth responses or Mailpit bodies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { request } from "@playwright/test";
import { origin, startAuthServer } from "../../tests/auth-server.mjs";

const status = readFileSync(0, "utf8");
const key = status.match(/^(?:ANON_KEY|PUBLISHABLE_KEY)="?([^"\s]+)"?/m)?.[1];
assert.ok(key, "Local Supabase API key unavailable");
const publishable = status.match(/^PUBLISHABLE_KEY="?(sb_publishable_[^"\s]+)"?/m)?.[1];
const secret = status.match(/^SECRET_KEY="?(sb_secret_[^"\s]+)"?/m)?.[1];
assert.ok(publishable && secret, "Missing local publishable or secret key");

const auth = "http://127.0.0.1:54321/auth/v1";
const mailpit = "http://127.0.0.1:54324/api/v1";
const student = "synthetic.student@sit.singaporetech.edu.sg";
const staff = "synthetic.staff@singaporetech.edu.sg";
const retry = "synthetic.retry@sit.singaporetech.edu.sg";
const fresh = "synthetic.fresh@singaporetech.edu.sg";
const password = randomBytes(5).toString("hex"); // Exactly the staging minimum.

async function post(path, body) {
  return fetch(auth + path, {
    method: "POST",
    redirect: "error",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function verificationCode(email, previousId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await (await fetch(mailpit + "/messages")).json();
    const message = messages.find((m) => m.ID !== previousId && m.To.some((to) => to.Address === email));
    if (message) {
      const { HTML, Text } = await (await fetch(mailpit + "/message/" + message.ID)).json();
      // Mail clients may reformat the body. Check visible content without printing
      // the message, confirmation link or code, including when the assertion fails.
      const body = Text || HTML.replace(/<[^>]*>/g, " ");
      assert.ok(body.includes("BACMODS"), `Unexpected template (link: ${HTML.includes("/verify")}, local subject: ${message.Subject.includes("[LOCAL]")})`);
      const code = body.match(/\b[0-9]{6}\b/)?.[0];
      assert.ok(code, `Expected six digits, received ${body.match(/[0-9]{4,}/)?.[0].length ?? 0}`);
      return { code, id: message.ID };
    }
    await wait(250);
  }
  assert.fail("Local confirmation email did not arrive");
}

// These rows exist only in the disposable runner. Never seed a hosted tester.
execFileSync("docker", [
  "exec", "-i", "supabase_db_BACMOD", "psql", "-X", "-U", "postgres",
  "-d", "postgres", "-v", "ON_ERROR_STOP=1",
], {
  input: `insert into private.staging_testers (email) values ('${student}'), ('${staff}'), ('${retry}'), ('${fresh}');`,
  stdio: ["pipe", "ignore", "ignore"],
});

const weak = await post("/signup", { email: student, password: password.slice(1) });
assert.equal(weak.status, 422, "Nine characters must fail the password check");

for (const email of ["unlisted@sit.singaporetech.edu.sg", "unlisted@singaporetech.edu.sg", "tester@example.org"]) {
  const denied = await post("/signup", { email, password });
  assert.equal(denied.status, 403, "Direct signup must enforce the hook");
}

for (const email of [student, staff]) {
  const signup = await post("/signup", { email, password });
  assert.ok(signup.ok, `Approved signup returned ${signup.status}`);
  assert.ok(!(await signup.json()).access_token, "No session before verification");
  const { code: token } = await verificationCode(email);
  const verified = await post("/verify", { type: "signup", email, token });
  assert.ok(verified.ok && (await verified.json()).access_token, "Expected a verified session");
  // Stop between confirmation and password setup. Even if the app fails here,
  // the password supplied before inbox verification must already be unusable.
  const old = await post("/token?grant_type=password", { email, password });
  assert.equal(old.status, 400, "Pre-confirmation password must be unusable");
  const replay = await post("/verify", { type: "signup", email, token });
  const rejection = await replay.json();
  assert.equal(rejection.error_code ?? rejection.code, "otp_expired", "A code must be single-use");
}
console.log("Direct signup, confirmation and replay checks passed.");

async function appRequest(action, fields) {
  return fetch(origin + "/auth/attempt", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
}

async function recoveryLink(email) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await (await fetch(mailpit + "/messages")).json();
    const message = messages.find(m => m.To.some(to => to.Address === email) && !m.Subject.includes("[LOCAL]"));
    if (message) {
      const { HTML } = await (await fetch(mailpit + "/message/" + message.ID)).json();
      const href = HTML.match(/href=["']([^"']+)["']/i)?.[1]?.replaceAll("&amp;", "&");
      assert.ok(href && URL.canParse(href), "Missing local recovery link");
      const link = new URL(href);
      assert.ok(["localhost", "127.0.0.1"].includes(link.hostname) && link.port === "54321" &&
        link.protocol === "http:" && link.pathname === "/auth/v1/verify", "Expected local Supabase link");
      link.hostname = "127.0.0.1";
      return link;
    }
    await wait(250);
  }
  assert.fail("Local recovery email did not arrive");
}

async function checkRecovery(retryPassword) {
  // Race separate server requests against the real database, without sending mail.
  const claims = await Promise.all([staff, staff.toUpperCase()].map(async candidate => {
    const response = await fetch("http://127.0.0.1:54321/rest/v1/rpc/claim_password_recovery", {
      method: "POST", redirect: "error", headers: { apikey: secret, "Content-Type": "application/json" },
      body: JSON.stringify({ candidate }),
    });
    assert.ok(response.ok, "Recovery claim failed");
    return response.json();
  }));
  assert.deepEqual(claims.sort(), [false, true], "Expected one successful concurrent claim");
  // Use one browser cookie jar for all accounts. Follow each redirect manually
  // so only the local Auth server and Next app ever receive a request.
  const jar = await request.newContext({ baseURL: origin, timeout: 15_000 });
  const submit = data => jar.post(data.action === "forgot-password" ? "/auth/attempt" : "/auth/session",
    { headers: { Origin: origin }, data, maxRedirects: 0 });
  try {
    const resets = [];
    for (const email of [student, fresh, retry]) {
      const begin = { action: "forgot-password", email };
      assert.equal((await submit(begin)).status(), 200);
      const link = await recoveryLink(email);
      if (email === student) assert.equal((await submit(begin)).status(), 200);
      const result = await fetch(link, { redirect: "manual" });
      const location = result.headers.get("location");
      assert.ok(location && URL.canParse(location), "Missing Auth redirect");
      const callback = new URL(location);
      assert.ok(callback.origin === origin && callback.pathname === "/auth/callback" &&
        callback.searchParams.has("code") && callback.searchParams.has("sb_flow_id"), "Invalid Auth redirect");
      const form = await jar.get(callback.href, { maxRedirects: 0 });
      const flow = callback.searchParams.get("sb_flow_id");
      assert.ok(form.headers().location === origin + "/reset-password?flow=" + flow, "Missing reset form");
      if (email === retry) {
        const rejected = await submit({ action: "reset-password", flow, password: retryPassword });
        assert.equal(rejected.status(), 400, "Expected password reuse rejection");
        const { reason, retryAfter } = await rejected.json();
        assert.ok(reason === "reused" && Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 60,
          "Missing password reuse cooldown");
        const replay = await submit({ action: "reset-password", flow, password: randomBytes(16).toString("hex") });
        assert.equal(replay.status(), 400, "Consumed recovery code must stay invalid");
        assert.equal((await submit({ action: "check" })).status(), 401, "Rejected reset leaked a session");
        continue;
      }
      resets.push({ email, flow, password: randomBytes(16).toString("hex") });
    }
    for (const { email, flow, password } of resets) {
      const saved = await submit({ action: "reset-password", flow, password });
      assert.equal(saved.status(), 200, "Recovery failed");
      assert.equal((await submit({ action: "check" })).status(), 401, "Recovery leaked a planner session");
      assert.equal((await appRequest("sign-in", { email, password })).status, 200, "Wrong account updated");
    }
  } finally {
    await jar.dispose();
  }
}

// An abandoned direct signup must be safe to restart from the app. Wait for
// the configured resend interval and require a genuinely new Mailpit message.
assert.ok((await post("/signup", { email: retry, password })).ok);
const first = await verificationCode(retry);
const afterCooldown = Date.now() + 61_000;
const app = await startAuthServer("http://127.0.0.1:54321", publishable, secret);
try {
  const retryPassword = randomBytes(16).toString("hex");
  for (const email of [fresh, retry]) {
    if (email === retry) await wait(Math.max(0, afterCooldown - Date.now()));
    const registration = await appRequest("register", { email });
    assert.equal(registration.status, 200);
    assert.ok(!registration.headers.has("set-cookie"));
    const { code } = await verificationCode(email, first.id);
    const chosen = email === retry ? retryPassword : randomBytes(16).toString("hex");
    const verified = await appRequest("verify-email", { email, code, password: chosen });
    assert.equal(verified.status, 200, "Next.js verification and password setup");
    assert.ok(verified.headers.getSetCookie().some(value => value.startsWith("bacmods-session")));
    assert.equal((await appRequest("sign-in", { email, password })).status, 400);
    const login = await appRequest("sign-in", { email, password: chosen });
    assert.equal(login.status, 200);
    assert.ok(login.headers.getSetCookie().some(value => value.startsWith("bacmods-session")));
  }
  console.log("Fresh and repeated Next.js registration passed with disposable Supabase.");
  await checkRecovery(retryPassword).catch(error => {
    // A transport error may include the single-use URL. Only print assertion messages.
    if (error instanceof assert.AssertionError) throw error;
    assert.fail("Local recovery transport failed");
  });
  console.log("Overlapping Next.js recovery passed with disposable Supabase and Mailpit.");
} finally {
  app.kill();
}
