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
const recoveries = new Map();
const cooldown = new Set();
let recoveryCalls = 0;
let throttleRecovery = false;
let staffPassword = password;
let changedEmail = false;
let resent = false;
let active = true;
let confirmed = true;
let unavailable = false;
let refreshed = false;
let refreshLifetime = 3600;
let throttleRefresh = false;
let throttleHits = 0;
const sessions = new Map();
const challenges = new Set();
let rejectChallenge = false;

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
  if (endpoint === "/rest/v1/rpc/claim_password_recovery") {
    assert.ok(req.headers.apikey === secret);
    if (unavailable) return send({ message: "unavailable" }, 403);
    if (!active || !approved.has(body.candidate) || cooldown.has(body.candidate)) return send(false);
    cooldown.add(body.candidate);
    return send(true);
  }
  assert.equal(req.headers.apikey === publishable, true);
  const captcha = body.gotrue_meta_security?.captcha_token;
  if (["/auth/v1/signup", "/auth/v1/resend", "/auth/v1/recover"].includes(endpoint) ||
      (endpoint === "/auth/v1/token" && body.password)) {
    assert.ok(captcha && !challenges.has(captcha), "Expected a fresh Turnstile response");
    challenges.add(captcha);
    if (rejectChallenge) return send({ error_code: "captcha_failed", message: "provider detail" }, 400);
  } else {
    assert.equal(captcha, undefined);
  }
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
    if (body.password && body.password === (body.email === student ? studentPassword : staffPassword)) return send(session(body.email, 1));
    if (body.refresh_token && sessions.has(body.refresh_token)) {
      if (throttleRefresh) {
        throttleHits++;
        return send({ message: "throttled" }, 429);
      }
      refreshed = true;
      return send(session(sessions.get(body.refresh_token), refreshLifetime));
    }
    const recovery = recoveries.get(body.auth_code);
    if (recovery && body.code_verifier &&
        createHash("sha256").update(body.code_verifier).digest("base64url") === recovery.challenge) {
      recoveries.delete(body.auth_code);
      const result = session(recovery.email);
      // The link spent 20 seconds in transit before the user redeemed it.
      result.user.recovery_sent_at = new Date(Date.now() - 20_000).toISOString();
      return send(result);
    }
  }
  if (endpoint === "/auth/v1/user" && address) {
    if (authStatus !== 200) return send({ message: "unavailable" }, authStatus);
    if (req.method === "PUT") {
      if (updateFailed) return send({ message: "unavailable" }, 503);
      if ((address === student ? studentPassword : staffPassword) === body.password) {
        return send({ message: "reused", error_code: "same_password" }, 422);
      }
      if (address === student) studentPassword = body.password;
      else staffPassword = body.password;
    }
    return send(changedEmail ? { ...user(address), email: "changed@example.invalid" } : user(address));
  }
  if (endpoint === "/auth/v1/recover" && body.code_challenge) {
    recoveryCalls++;
    // Auth can record a new challenge before throttling the send.
    for (const entry of recoveries.values()) {
      if (entry.email === body.email) entry.challenge = body.code_challenge;
    }
    if (throttleRecovery) return send({ message: "cooldown" }, 429);
    if (approved.has(body.email)) {
      const code = randomUUID();
      const link = new URL(url.searchParams.get("redirect_to"));
      assert.equal(link.origin + link.pathname, origin + "/auth/callback");
      assert.ok(link.searchParams.has("sb_flow_id"));
      link.searchParams.set("code", code);
      recoveries.set(code, { link, email: body.email, challenge: body.code_challenge });
    }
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
  app = await startAuthServer(backend, publishable, secret, "synthetic-key");
  const crossSite = await fetch(origin + "/auth/session", {
    method: "POST", headers: { Origin: "https://example.invalid", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "sign-out" }),
  });
  assert.equal(crossSite.status, 403);
  async function publicResponse(action, email, captchaToken = randomUUID(), path = "/auth/attempt") {
    const result = await fetch(origin + path, {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action, email, captchaToken }),
    });
    const cookies = result.headers.getSetCookie().map(cookie =>
      cookie.split("=")[0].replace(/-flow-[\w-]+-code-verifier$/, "-flow-ID-code-verifier"));
    return { status: result.status, cookies, body: await result.json() };
  }
  for (const token of [null, "", " ", "x".repeat(2049), 42]) {
    const result = await publicResponse("forgot-password", student, token);
    assert.equal(result.status, 400);
    assert.equal(result.body.reason, "captcha");
    assert.equal(result.cookies.length, 0);
  }
  assert.equal((await publicResponse("forgot-password", student, randomUUID(), "/auth/session")).status, 400);
  assert.equal((await publicResponse("check", staff)).status, 400);
  assert.equal(cooldown.size, 0);
  rejectChallenge = true;
  assert.deepEqual(await publicResponse("forgot-password", staff),
    await publicResponse("forgot-password", "unlisted@singaporetech.edu.sg"));
  cooldown.clear();
  rejectChallenge = false;
  for (const action of ["forgot-password", "register", "resend"]) {
    const known = await publicResponse(action, student);
    assert.equal(known.status, 200);
    assert.equal(known.cookies.length > 0, action === "forgot-password");
    assert.deepEqual(await publicResponse(action, "unlisted@singaporetech.edu.sg"), known);
    if (action === "forgot-password") {
      assert.deepEqual(await publicResponse(action, student.toUpperCase()), known);
      assert.equal(recoveryCalls, 1);
      throttleRecovery = true;
      assert.deepEqual(await publicResponse(action, staff), known);
      throttleRecovery = false;
      unavailable = true;
      assert.equal((await publicResponse(action, student)).status, 503);
      unavailable = false;
      assert.equal(recoveryCalls, 2);
      recoveries.clear();
      cooldown.clear();
    }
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
  const login = await expired.request.post("/auth/attempt", {
    headers: { Origin: origin }, data: { action: "sign-in", email: staff, password, captchaToken: randomUUID() },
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
  // Never contact the widget provider. Simulate the explicit-render lifecycle.
  const scriptGate = Promise.withResolvers();
  await context.route("https://challenges.cloudflare.com/**", route => scriptGate.promise.then(() => route.fulfill({
    contentType: "application/javascript",
    body: `window.turnstile = {
      render(element, options) {
        if (options.sitekey !== "synthetic-key" || options["response-field"] !== false) throw Error();
        element.style.minWidth = options.size === "compact" ? "150px" : "300px";
        window.challenge = options;
        options.callback(crypto.randomUUID());
        return crypto.randomUUID();
      },
      remove() {}
    };`,
  })));
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const press = name => page.getByRole("button", { name, exact: true }).click({ timeout: 5000 });
  const heading = name => expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
  async function switchTabs() {
    // Headless Chromium keeps background pages visible. Drive both events and
    // require the protected controls to unmount while the tab is hidden.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByText("Checking account access…").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Intake" })).toHaveCount(0);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  const intake = page.getByRole("combobox", { name: "Intake" });
  const shareCode = page.getByRole("textbox", { name: "Share code" });
  async function credentials(email, value = password) {
    await page.getByRole("textbox", { name: "SIT email" }).fill(email);
    await page.getByLabel("Password", { exact: true }).filter({ visible: true }).fill(value);
  }
  const loading = page.waitForRequest("https://challenges.cloudflare.com/**");
  await page.goto("/export?share=BACMODS-7KQ2X", { waitUntil: "domcontentloaded" });
  await heading("Sign in");
  await loading;
  await expect(page.getByText("Open sample planner")).toHaveCount(0);
  await page.getByRole("link", { name: "Register" }).click();
  await heading("Register");
  await page.getByRole("textbox", { name: "SIT email" }).fill(student);
  const sendCode = page.getByRole("button", { name: "Send code" });
  await expect(sendCode).toBeDisabled();
  scriptGate.resolve();
  await expect(sendCode).toBeEnabled();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(() => window.challenge["expired-callback"]());
  await expect(sendCode).toBeDisabled();
  await page.evaluate(() => window.challenge.callback(crypto.randomUUID()));
  rejectChallenge = true;
  await press("Send code");
  await expect(page.getByText(/Security check failed/)).toBeVisible();
  await expect(page.getByText(/provider detail/)).toHaveCount(0);
  rejectChallenge = false;
  await press("Send code");
  await heading("Verify your email");
  await press("Resend code");
  await expect(page.getByText(/for a new code/)).toBeVisible();
  assert.ok(resent);
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("Verification code").fill("111111");
  await page.route("**/auth/attempt", route => route.fulfill({ status: 403, json: { ok: false, reason: "bot" } }),
    { times: 1 });
  await press("Verify email");
  await expect(page.getByText(/verify your browser/)).toBeVisible();
  await expect(page.getByText(/Complete the new check/)).toHaveCount(0);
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
  await intake.selectOption("AY25");
  await shareCode.fill("draft-sheet");
  await switchTabs();
  await expect(intake).toHaveValue("AY25");
  await expect(shareCode).toHaveValue("draft-sheet");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /^Plan:/ }).click();
  await expect(intake).toHaveValue("AY26");
  await expect(shareCode).toHaveValue("");
  await shareCode.fill("discard-on-logout");
  await press("Sign out");
  await heading("Sign in");
  await expect(peer.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await peer.close();
  await page.setViewportSize({ width: 1024, height: 900 });
  await credentials(staff);
  await page.route("**/auth/attempt", route => route.fulfill({ status: 429, body: "Rate limited" }), { times: 1 });
  await press("Sign in");
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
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
  await expect(shareCode).toHaveValue("");
  await intake.selectOption("AY25");
  await shareCode.fill("draft-setup");
  authStatus = 503;
  await switchTabs();
  await expect(page.getByText(/retry automatically/).filter({ visible: true })).toBeVisible();
  await expect(intake).toHaveCount(0);
  authStatus = 200;
  await checkSession(200);
  await expect(intake).toHaveValue("AY25");
  await expect(shareCode).toHaveValue("draft-setup");
  await switchTabs();
  await expect(intake).toHaveValue("AY25");
  await expect(shareCode).toHaveValue("draft-setup");
  await intake.selectOption("AY26");
  await press("Start planning");
  await heading("Modules");
  await expect(page.getByRole("button", { name: "Remove INF2006" })).toHaveCount(0);
  // Next keeps inactive routes in the DOM. Hold each history check so a
  // restored account's planner cannot appear even briefly before approval.
  await page.getByRole("link", { name: "Timetable", exact: true }).click();
  await heading("Timetable");
  async function restore(direction, title, allowed) {
    const gate = Promise.withResolvers();
    const pending = page.waitForRequest(request => request.url() === origin + "/auth/session" &&
      request.method() === "POST" && request.postDataJSON().action === "check");
    await page.route("**/auth/session", async route => {
      await gate.promise;
      await route.continue();
    }, { times: 1 });
    try {
      await page[direction]();
      await pending;
      await expect(page.getByText("Checking account access…").filter({ visible: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toHaveCount(0);
      active = allowed;
    } finally {
      gate.resolve();
    }
    if (allowed) await heading(title);
  }
  await restore("goBack", "Modules", true);
  await restore("goForward", "Timetable", true);
  // Restoration during an outage must wait for a live check. A previous
  // successful visit cannot grant the same offline grace as an active view.
  authStatus = 503;
  await page.goBack();
  await expect(page.getByText(/retry automatically/).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Modules", level: 1 })).toHaveCount(0);
  authStatus = 200;
  await checkSession(200);
  await heading("Modules");
  await restore("goForward", "Timetable", true);
  await restore("goBack", "Modules", false);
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
  const latest = email => Array.from(recoveries.values()).findLast(entry => entry.email === email).link;
  const original = latest(student);
  const flow = original.searchParams.get("sb_flow_id");
  const fresh = await browser.newContext({ baseURL: origin });
  const expiredLink = await fresh.request.get(original.href, { maxRedirects: 0 });
  assert.ok(expiredLink.headers().location.endsWith("/forgot-password?expired=1"));
  const denied = await fresh.request.post("/auth/session", {
    headers: { Origin: origin }, data: { action: "reset-password", flow, password: randomUUID() },
  });
  assert.equal(denied.status(), 400);
  await fresh.close();
  // A throttled second request must preserve the original link.
  const callsBeforeRetry = recoveryCalls;
  throttleRecovery = true;
  const retry = await context.request.post("/auth/attempt", {
    headers: { Origin: origin }, data: { action: "forgot-password", email: student, captchaToken: randomUUID() },
  });
  assert.equal(retry.status(), 200);
  assert.equal(recoveryCalls, callsBeforeRetry);
  throttleRecovery = false;
  await page.clock.install();
  await page.goto(original.href);
  await heading("Reset password");
  assert.ok(!new URL(page.url()).searchParams.has("code"));
  await page.getByLabel("New password").fill("😀".repeat(19));
  await press("Save password");
  await expect(page.getByRole("alert").filter({ hasText: "72 bytes" })).toBeVisible();
  assert.ok(recoveries.has(original.searchParams.get("code")));
  await page.getByLabel("New password").fill(password);
  await press("Save password");
  await expect(page.getByRole("alert").filter({ hasText: "different password" })).toBeVisible();
  await heading("Forgot password?");
  await expect(page.getByLabel("New password")).toHaveCount(0);
  assert.ok(!recoveries.has(original.searchParams.get("code")));
  const countdown = page.getByRole("button", { name: /Send reset link in/ });
  await expect(countdown).toBeDisabled();
  await expect(page).toHaveURL(/\/forgot-password\?retryUntil=\d+$/);
  await page.clock.fastForward(10_000);
  await page.reload();
  await expect(countdown).toBeDisabled();
  await page.getByRole("textbox", { name: "SIT email" }).fill(student);
  await page.locator("form").evaluate(form => form.requestSubmit());
  await page.clock.fastForward(20_000);
  await expect(countdown).toBeDisabled();
  await expect(page.getByText(/If the account is eligible/)).toHaveCount(0);
  assert.equal(recoveryCalls, callsBeforeRetry);
  cooldown.delete(student);
  await page.clock.fastForward(11_000);
  await expect(page.getByRole("button", { name: "Send reset link", exact: true })).toBeEnabled();
  await press("Send reset link");
  await expect(page.getByText(/If the account is eligible/)).toBeVisible();
  assert.equal(recoveryCalls, callsBeforeRetry + 1);
  await expect(page).toHaveURL(origin + "/forgot-password");
  await page.reload();
  await heading("Forgot password?");
  await expect(page.getByRole("alert").filter({ hasText: "different password" })).toHaveCount(0);
  const studentLink = latest(student);
  assert.ok(studentLink.searchParams.get("sb_flow_id") !== flow);
  await page.goto(studentLink.href);
  await heading("Reset password");
  // Start a second account's recovery in the same browser while the first
  // form is open. Both codes and both verifiers must survive independently.
  const other = await context.newPage();
  await other.goto("/forgot-password");
  await other.getByLabel("SIT email").fill(staff);
  await other.getByRole("button", { name: "Send reset link" }).click();
  await expect(other.getByText(/If the account is eligible/)).toBeVisible();
  const staffLink = latest(staff);
  await other.goto(staffLink.href);
  await expect(other.getByLabel("New password")).toBeVisible();
  for (const invalid of ["/auth/callback?code=missing-flow", studentLink.href + "&sb_flow_id=duplicate"]) {
    const bad = await context.request.get(invalid, { maxRedirects: 0 });
    assert.ok(bad.headers().location.endsWith("/forgot-password?expired=1"));
    assert.ok(!bad.headers()["set-cookie"]);
  }
  const replacement = randomUUID();
  await page.getByLabel("New password").fill(replacement);
  await press("Save password");
  await heading("Sign in");
  assert.ok(studentPassword === replacement && staffPassword === password);
  const replay = await context.request.post("/auth/session", {
    headers: { Origin: origin },
    data: { action: "reset-password", flow: studentLink.searchParams.get("sb_flow_id"), password: randomUUID() },
  });
  assert.equal(replay.status(), 400);
  const staffReplacement = randomUUID();
  await other.getByLabel("New password").fill(staffReplacement);
  await other.getByRole("button", { name: "Save password" }).click();
  await expect(other.getByText(/Password updated/)).toBeVisible();
  assert.ok(staffPassword === staffReplacement && studentPassword === replacement);
  assert.ok(!(await context.cookies()).some(c => c.name.startsWith("bacmods-session") || c.name.startsWith("bacmods-reset")));
  await other.close();
  // A signed-out browser must not be able to resume any pending recovery.
  cooldown.clear();
  const clearing = await browser.newContext({ baseURL: origin });
  const submit = data => data.action === "forgot-password"
    ? clearing.request.post("/auth/attempt", { headers: { Origin: origin }, data: { ...data, captchaToken: randomUUID() } })
    : clearing.request.post("/auth/session", { headers: { Origin: origin }, data });
  await Promise.all([student, staff].map(email => submit({ action: "forgot-password", email })));
  const pendingLinks = [latest(student), latest(staff)];
  await Promise.all(pendingLinks.map(link => clearing.request.get(link.href, { maxRedirects: 0 })));
  const resetCookies = async () => (await clearing.cookies()).filter(c => /^bacmods-(recovery|reset)-/.test(c.name));
  const beforeLogout = await resetCookies();
  assert.equal(beforeLogout.length, 4);
  assert.ok(beforeLogout.every(c => c.httpOnly));
  for (let i = 0; i < 6; i++) {
    assert.equal((await submit({ action: "forgot-password", email: student })).status(), 200);
  }
  assert.equal((await submit({ action: "forgot-password", email: staff })).status(), 429);
  assert.equal((await resetCookies()).length, 10); // Eight verifiers and two codes.
  assert.equal((await submit({ action: "sign-out" })).status(), 200);
  assert.equal((await resetCookies()).length, 0);
  for (const link of pendingLinks) {
    const result = await submit({ action: "reset-password", flow: link.searchParams.get("sb_flow_id"), password: randomUUID() });
    assert.equal(result.status(), 400);
  }
  await clearing.close();
  await credentials(student);
  await press("Sign in");
  await expect(page.getByRole("alert").filter({ hasText: "Check your details" })).toBeVisible();
  await credentials(student, replacement);
  await press("Sign in");
  await heading("Modules");
  await expect(page.getByRole("button", { name: "Remove INF2006" })).toBeVisible();
  // Delay a document until the user has signed out elsewhere. The new tab
  // missed the broadcast and must recheck before it can display the old picks.
  const delayed = await context.newPage();
  await delayed.route("**/modules", async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    await page.getByRole("button", { name: /^Plan:/ }).click();
    await press("Sign out");
    await heading("Sign in");
    await route.fulfill({ response });
  }, { times: 1 });
  await delayed.goto("/modules");
  await expect(delayed.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await delayed.close();
  for (const reason of ["update", "suspended"]) {
    const failed = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
    await failed.route("https://challenges.cloudflare.com/**", route => route.abort());
    await failed.goto("/verify-email");
    await expect(failed.getByText(/Security check unavailable/)).toBeVisible();
    await expect(failed.getByRole("button", { name: "Resend code" })).toBeDisabled();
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
