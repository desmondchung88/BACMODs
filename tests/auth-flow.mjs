// Exercise the built Next app and actual Supabase SDK against a loopback-only
// Auth/PostgREST fixture. No project credentials, inboxes, traces or real mail.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { origin, startAuthServer } from "./auth-server.mjs";
import { chromium, expect } from "@playwright/test";

const student = "synthetic.student@sit.singaporetech.edu.sg";
const staff = "synthetic.staff@singaporetech.edu.sg";
const approved = new Set([student, staff]);
const publishable = "sb_publishable_" + randomUUID();
const secret = "sb_secret_" + randomUUID();
const password = randomUUID();
let studentPassword;
let updateFailed = false;
let authStatus = 200;
let challenge;
let changedEmail = false;
let resent = false;
let callback;
let active = true;
let confirmed = true;
let unavailable = false;
let refreshed = false;
let refreshLifetime = 3600;
let throttleRefresh = false;
let throttleHits = 0;
const sessions = new Map();

function user(email) {
  return { email, id: email === student ? "student-id" : "staff-id", email_confirmed_at: confirmed ? new Date() : null };
}

function session(email, expires = 3600) {
  const token = randomUUID();
  sessions.set(token, email);
  return { user: user(email), token_type: "bearer", access_token: token, refresh_token: token, expires_in: expires };
}

const api = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const endpoint = url.pathname;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
  function send(data, status = 200) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }
  if (endpoint === "/rest/v1/rpc/email_is_eligible") {
    assert.equal(req.headers.apikey === secret, true);
    if (unavailable) return send({ message: "unavailable" }, 403);
    return send(active && approved.has(body.candidate));
  }
  assert.equal(req.headers.apikey === publishable, true);
  const address = sessions.get(req.headers.authorization?.slice(7));
  if (endpoint === "/auth/v1/signup") {
    if (!approved.has(body.email)) return send({ message: "denied" }, 403);
    if (body.email === student) studentPassword ??= body.password;
    return send(user(body.email));
  }
  if (endpoint === "/auth/v1/resend") {
    if (!approved.has(body.email)) return send({ message: "denied" }, 403);
    if (resent) return send({ message: "slow down" }, 429);
    resent = body.type === "signup";
    return send({});
  }
  if (endpoint === "/auth/v1/verify" && body.type === "signup" && body.token === "001234") {
    if (body.email === student) studentPassword = undefined;
    return send(session(body.email));
  }
  if (endpoint === "/auth/v1/token") {
    if (body.password && authStatus !== 200) return send({ message: "unavailable" }, authStatus);
    if (body.password && body.password === (body.email === student ? studentPassword : password)) return send(session(body.email, 1));
    if (body.refresh_token && sessions.has(body.refresh_token)) {
      if (throttleRefresh) {
        throttleHits++;
        return send({ message: "throttled" }, 429);
      }
      refreshed = true;
      return send(session(sessions.get(body.refresh_token), refreshLifetime));
    }
    if (body.auth_code === "synthetic-code" && body.code_verifier &&
        createHash("sha256").update(body.code_verifier).digest("base64url") === challenge) {
      challenge = undefined;
      return send(session(student));
    }
  }
  if (endpoint === "/auth/v1/user" && address) {
    if (authStatus !== 200) return send({ message: "unavailable" }, authStatus);
    if (req.method === "PUT" && address === student) {
      if (updateFailed) return send({ message: "unavailable" }, 503);
      if (studentPassword === body.password) return send({ message: "reused", error_code: "same_password" }, 422);
      studentPassword = body.password;
    }
    return send(changedEmail ? { ...user(address), email: "changed@example.invalid" } : user(address));
  }
  if (endpoint === "/auth/v1/recover" && body.code_challenge) {
    challenge = body.code_challenge;
    callback = url.searchParams.get("redirect_to");
    return send({});
  }
  if (endpoint === "/auth/v1/logout") return send({});
  return send({ message: "denied" }, 400);
});

api.listen(0, "127.0.0.1");
await once(api, "listening");
const backend = "http://127.0.0.1:" + api.address().port;
let app;
let browser;
try {
  app = await startAuthServer(backend, publishable, secret);
  const crossSite = await fetch(origin + "/auth/session", {
    method: "POST", headers: { Origin: "https://example.invalid", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "sign-out" }),
  });
  assert.equal(crossSite.status, 403);
  async function publicResponse(action, email) {
    const result = await fetch(origin + "/auth/session", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action, email }),
    });
    const cookies = result.headers.getSetCookie().map(cookie =>
      cookie.split("=")[0].replace(/-flow-[\w-]+-code-verifier$/, "-flow-ID-code-verifier"));
    return { status: result.status, cookies, body: await result.json() };
  }
  for (const action of ["forgot-password", "register", "resend"]) {
    const known = await publicResponse(action, student);
    assert.equal(known.status, 200);
    assert.equal(known.cookies.length > 0, action === "forgot-password");
    assert.deepEqual(await publicResponse(action, "unlisted@singaporetech.edu.sg"), known);
    if (action === "resend") assert.deepEqual(await publicResponse(action, student), known);
  }
  resent = false;
  for (const path of ["/setup", "/export", "/modules", "/timetable"]) {
    const response = await fetch(origin + path, { redirect: "manual" });
    // Next can stream a redirect after headers have already been committed.
    const body = await response.text();
    const target = "returnTo=" + encodeURIComponent(path);
    assert.ok(response.headers.get("location")?.includes(target) ||
      (body.includes("NEXT_REDIRECT") && body.includes(target)));
    assert.doesNotMatch(body, /Start planning|Open sample planner|INF1107/);
    assert.match(response.headers.get("cache-control"), /no-store/);
  }
  browser = await chromium.launch();
  // Exercise a genuinely expired access token. A throttled refresh must not
  // erase the valid refresh cookie before the next successful page load.
  const expired = await browser.newContext({ baseURL: origin });
  refreshLifetime = 1; // The SDK can refresh proactively during sign-in.
  const login = await expired.request.post("/auth/session", {
    headers: { Origin: origin }, data: { action: "sign-in", email: staff, password },
  });
  assert.equal(login.status(), 200);
  await wait(2100);
  throttleRefresh = true;
  const limited = await expired.request.get("/setup");
  assert.ok(throttleHits > 0, "Expected a throttled refresh");
  assert.ok((await limited.text()).includes("Account access is unavailable"));
  assert.ok((await expired.cookies()).some(cookie => cookie.name === "bacmods-session" && cookie.value));
  throttleRefresh = false;
  refreshLifetime = 3600;
  const resumed = await expired.request.post("/auth/session", {
    headers: { Origin: origin }, data: { action: "check" },
  });
  assert.equal(resumed.status(), 200);
  await expired.close();
  refreshed = false;
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const press = name => page.getByRole("button", { name, exact: true }).click({ timeout: 5000 });
  const heading = name => expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
  async function credentials(email, value = password) {
    await page.getByRole("textbox", { name: "SIT email" }).fill(email);
    await page.getByLabel("Password", { exact: true }).filter({ visible: true }).fill(value);
  }
  await page.goto("/export?share=BACMODS-7KQ2X");
  await heading("Sign in");
  await expect(page.getByText("Open sample planner")).toHaveCount(0);
  await page.getByRole("link", { name: "Register" }).click();
  await heading("Register");
  await page.getByRole("textbox", { name: "SIT email" }).fill(student);
  await press("Send code");
  await heading("Verify your email");
  await press("Resend code");
  await expect(page.getByText(/for a new code/)).toBeVisible();
  assert.ok(resent);
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("Verification code").fill("111111");
  await press("Verify email");
  await expect(page.getByRole("alert").filter({ hasText: "Check the code" })).toBeVisible();
  await page.getByLabel("Verification code").fill("001234");
  await press("Verify email");
  await heading("Export");
  assert.ok(studentPassword === password);
  async function checkSession(status) {
    const checked = page.waitForResponse(response => response.url() === origin + "/auth/session");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const result = await checked;
    assert.equal(result.status(), status);
    await result.finished();
  }
  authStatus = 429;
  await checkSession(429);
  await heading("Export");
  authStatus = 503;
  await checkSession(503);
  await heading("Export");
  authStatus = 200;
  unavailable = true;
  await checkSession(503);
  await expect(page.getByText(/retry automatically/)).toBeVisible();
  unavailable = false;
  await checkSession(200);
  await heading("Export");
  const cookies = await context.cookies();
  assert.ok(cookies.some(c => c.name === "bacmods-session" && c.httpOnly));
  const peer = await context.newPage();
  await peer.goto("/modules");
  await expect(peer.getByRole("heading", { name: "Modules", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /^Plan:/ }).click();
  await press("Sign out");
  await heading("Sign in");
  await expect(peer.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await peer.close();
  await page.setViewportSize({ width: 1024, height: 900 });
  await credentials(staff);
  authStatus = 429;
  await press("Sign in");
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
  authStatus = 503;
  await press("Sign in");
  await expect(page.getByText(/Account access is unavailable/)).toBeVisible();
  authStatus = 200;
  await press("Sign in");
  await heading("Plan your BAC timetable");
  assert.ok(refreshed);
  await press("Start planning");
  await heading("Modules");
  await expect(page.getByRole("button", { name: "Remove INF2006" })).toHaveCount(0);
  active = false;
  await checkSession(401);
  await heading("Sign in");
  assert.equal(new URL(page.url()).searchParams.get("returnTo"), "/modules");
  for (const reason of ["unconfirmed", "suspended", "email", "rpc", "auth"]) {
    changedEmail = reason === "email";
    confirmed = reason !== "unconfirmed";
    active = reason !== "suspended";
    unavailable = reason === "rpc";
    authStatus = reason === "auth" ? 503 : 200;
    await page.goto("/timetable");
    if (unavailable || authStatus === 503) await expect(page.getByText(/Account access is unavailable/)).toBeVisible();
    else await heading("Sign in");
  }
  unavailable = false;
  authStatus = 200;
  sessions.clear();
  await page.goto("/timetable?from=bookmark");
  await heading("Sign in");
  await credentials(staff);
  await press("Sign in");
  await heading("Timetable");
  await expect(page).toHaveURL(origin + "/timetable?from=bookmark");
  await page.getByRole("button", { name: /^Plan:/ }).click();
  await press("Sign out");
  await heading("Sign in");
  await page.goto("/forgot-password");
  await page.getByLabel("SIT email").fill(student);
  await press("Send reset link");
  await expect(page.getByText(/If the account is eligible/)).toBeVisible();
  assert.equal(callback, origin + "/auth/callback");
  const fresh = await browser.newContext({ baseURL: origin });
  await fresh.request.get("/auth/callback?code=synthetic-code");
  const denied = await fresh.request.post("/auth/session", {
    headers: { Origin: origin }, data: { action: "reset-password", password: randomUUID() },
  });
  assert.equal(denied.status(), 400);
  await fresh.close();
  await page.goto("/auth/callback?code=synthetic-code");
  await heading("Reset password");
  await page.getByLabel("New password").fill("😀".repeat(19));
  await press("Save password");
  await expect(page.getByRole("alert").filter({ hasText: "72 bytes" })).toBeVisible();
  assert.ok(challenge);
  await page.getByLabel("New password").fill(password);
  await press("Save password");
  await expect(page.getByRole("alert").filter({ hasText: "different password" })).toBeVisible();
  await page.getByRole("link", { name: "Request a new link" }).click();
  await page.getByRole("textbox", { name: "SIT email" }).fill(student);
  await press("Send reset link");
  await expect(page.getByText(/If the account is eligible/)).toBeVisible();
  await page.goto("/auth/callback?code=synthetic-code");
  await heading("Reset password");
  const replacement = randomUUID();
  await page.getByLabel("New password").fill(replacement);
  await press("Save password");
  await heading("Sign in");
  assert.ok(studentPassword === replacement);
  await credentials(student);
  await press("Sign in");
  await expect(page.getByRole("alert").filter({ hasText: "Check your details" })).toBeVisible();
  await credentials(student, replacement);
  await press("Sign in");
  await heading("Modules");
  await expect(page.getByRole("button", { name: "Remove INF2006" })).toBeVisible();
  for (const reason of ["update", "suspended"]) {
    const failed = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
    await failed.goto("/verify-email");
    await failed.getByLabel("SIT email").fill(student);
    await failed.getByLabel("New password").fill(randomUUID());
    await failed.getByLabel("Verification code").fill("001234");
    updateFailed = reason === "update";
    active = reason !== "suspended";
    await failed.getByRole("button", { name: "Verify email" }).click();
    await expect(failed.getByRole("alert").filter({ hasText: /request a reset link/i })).toBeVisible();
    assert.ok(!(await failed.context().cookies()).some(c => c.name.startsWith("bacmods-session")));
    assert.ok(!studentPassword);
    await failed.close();
  }
  console.log("Auth flow passed with synthetic identities and local HTTP fixtures.");
} finally {
  await browser?.close();
  app?.kill();
  api.close();
}
