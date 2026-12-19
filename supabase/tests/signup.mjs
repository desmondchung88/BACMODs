// Only run against a fresh, disposable local stack with the repo's default ports.
// Local CLI status arrives on stdin. Never print Auth responses or Mailpit bodies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const status = readFileSync(0, "utf8");
const key = status.match(/^(?:ANON_KEY|PUBLISHABLE_KEY)="?([^"\s]+)"?/m)?.[1];
assert.ok(key, "Local Supabase API key unavailable");

const auth = "http://127.0.0.1:54321/auth/v1";
const mailpit = "http://127.0.0.1:54324/api/v1";
const student = "synthetic.student@sit.singaporetech.edu.sg";
const staff = "synthetic.staff@singaporetech.edu.sg";
const password = randomBytes(5).toString("hex"); // Exactly the staging minimum.

async function post(path, body) {
  return fetch(auth + path, {
    method: "POST",
    redirect: "error",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function verificationCode(email) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await (await fetch(mailpit + "/messages")).json();
    const message = messages.find((m) => m.To.some((to) => to.Address === email));
    if (message) {
      const { HTML, Text } = await (await fetch(mailpit + "/message/" + message.ID)).json();
      // Mail clients may reformat the body. Check visible content without printing
      // the message, confirmation link or code, including when the assertion fails.
      const body = Text || HTML.replace(/<[^>]*>/g, " ");
      assert.ok(body.includes("BACMODS"), `Unexpected template (link: ${HTML.includes("/verify")}, local subject: ${message.Subject.includes("[LOCAL]")})`);
      const code = body.match(/\b[0-9]{6}\b/)?.[0];
      assert.ok(code, `Expected six digits, received ${body.match(/[0-9]{4,}/)?.[0].length ?? 0}`);
      return code;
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
  input: `insert into private.staging_testers (email) values ('${student}'), ('${staff}');`,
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
  const token = await verificationCode(email);
  const verified = await post("/verify", { type: "signup", email, token });
  assert.ok(verified.ok && (await verified.json()).access_token, "Expected a verified session");
  const replay = await post("/verify", { type: "signup", email, token });
  const rejection = await replay.json();
  assert.equal(rejection.error_code ?? rejection.code, "otp_expired", "A code must be single-use");
}
console.log("Direct signup, confirmation and replay checks passed.");
