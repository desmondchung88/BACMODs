// Only run against a fresh, disposable local stack with the repo's default ports.
// Local CLI status arrives on stdin. Never print Auth responses or Mailpit bodies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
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
  return fetch(origin + "/auth/session", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
}

// An abandoned direct signup must be safe to restart from the app. Wait for
// the configured resend interval and require a genuinely new Mailpit message.
assert.ok((await post("/signup", { email: retry, password })).ok);
const first = await verificationCode(retry);
const afterCooldown = Date.now() + 61_000;
const app = await startAuthServer("http://127.0.0.1:54321", publishable, secret);
try {
  for (const email of [fresh, retry]) {
    if (email === retry) await wait(Math.max(0, afterCooldown - Date.now()));
    const registration = await appRequest("register", { email });
    assert.equal(registration.status, 200);
    assert.ok(!registration.headers.has("set-cookie"));
    const { code } = await verificationCode(email, first.id);
    const chosen = randomBytes(16).toString("hex");
    const verified = await appRequest("verify-email", { email, code, password: chosen });
    assert.equal(verified.status, 200, "Next.js verification and password setup");
    assert.ok(verified.headers.getSetCookie().some(value => value.startsWith("bacmods-session")));
    assert.equal((await appRequest("sign-in", { email, password })).status, 400);
    const login = await appRequest("sign-in", { email, password: chosen });
    assert.equal(login.status, 200);
    assert.ok(login.headers.getSetCookie().some(value => value.startsWith("bacmods-session")));
  }
  console.log("Fresh and repeated Next.js registration passed with disposable Supabase.");
} finally {
  app.kill();
}
