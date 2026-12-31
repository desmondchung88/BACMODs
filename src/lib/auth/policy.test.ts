import { describe, expect, it } from "vitest";
import { authEndpoint, authRequest, destination, needsCaptcha, plannerPath, recoveryWaitSeconds, returnPath } from "./policy";
import { settings } from "./settings";
import { botCheck } from "./protection";

const email = "sample.user@sit.singaporetech.edu.sg";

describe("auth requests", () => {
  it.each([email, "demo+staff@singaporetech.edu.sg"])("normalises school addresses", value => {
    expect(authRequest.parse({ action: "resend", email: " " + value.toUpperCase() + " " }))
      .toEqual({ action: "resend", email: value });
  });
  it.each(["a@not.singaporetech.edu.sg", email + ".invalid", "a@" + email, "a..b@singaporetech.edu.sg"])
    ("rejects malformed or external addresses", value => {
      expect(authRequest.safeParse({ action: "resend", email: value }).success).toBe(false);
    });
  it("preserves leading zeros and enforces the configured lengths", () => {
    const verify = { action: "verify-email", email, password: "a".repeat(10) };
    expect(authRequest.safeParse({ ...verify, code: "001234" }).success).toBe(true);
    for (const code of ["12345", "1234567", "12A456"]) {
      expect(authRequest.safeParse({ ...verify, code }).success).toBe(false);
    }
    expect(authRequest.safeParse({ action: "verify-email", email, code: "001234" }).success).toBe(false);
    expect(authRequest.parse({ action: "register", email, password: verify.password }))
      .toEqual({ action: "register", email });
  });
  it.each(["verify-email", "reset-password"])("checks characters and UTF-8 bytes for %s", action => {
    const valid = (password: string) => authRequest.safeParse({ action, email, code: "123456", flow: "test-flow", password }).success;
    expect(valid("a".repeat(9))).toBe(false);
    expect(valid("😀".repeat(9))).toBe(false);
    expect(valid("a".repeat(10))).toBe(true);
    expect(valid("a".repeat(72))).toBe(true);
    expect(valid("a".repeat(73))).toBe(false);
    expect(valid("😀".repeat(18))).toBe(true);
    expect(valid("😀".repeat(18) + "x")).toBe(false);
  });
  it.each([undefined, "", "short", "bad;flow", "a".repeat(65), ["test-flow", "other-flow"]])
    ("requires one valid recovery identifier (%s)", flow => {
      expect(authRequest.safeParse({ action: "reset-password", flow, password: "a".repeat(10) }).success).toBe(false);
    });
});

describe("recovery retry after a consumed link", () => {
  const now = Date.parse("2026-01-01T00:01:00Z");
  it.each([[0, 60], [25000, 35], [59999, 1], [60000, 0], [90000, 0]])(
    "rounds up remaining seconds after %i ms", (elapsed, expected) => {
      expect(recoveryWaitSeconds(new Date(now - elapsed).toISOString(), now)).toBe(expected);
    });
  it.each([undefined, "invalid", new Date(now + 1000).toISOString()])(
    "waits one interval for missing or unreliable timestamps (%s)", sentAt => {
      expect(recoveryWaitSeconds(sentAt, now)).toBe(60);
    });
});

describe("hosted configuration", () => {
  const host = "localhost:3000";
  const env = {
    VERCEL: "1", AUTH_ENABLED: "true", APP_URL: "https://demo.invalid", TURNSTILE_SITE_KEY: "synthetic-key",
    SUPABASE_URL: "https://test.invalid", NEXT_PUBLIC_SUPABASE_URL: "https://test.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPABASE_SECRET_KEY: "sb_secret_test",
  };
  it("only allows the sample on a local, non-hosted origin", () => {
    expect(settings({}, host).mode).toBe("sample");
    expect(settings({}, "demo.invalid").mode).toBe("unavailable");
    expect(settings({ VERCEL: "1", AUTH_ENABLED: "false" }, host).mode).toBe("unavailable");
    expect(settings(env, host).mode).toBe("enabled");
  });
  it("fails closed when configuration is missing or cross-project", () => {
    for (const key of [" ", "contains spaces", "1x00000000000000000000AA"]) {
      expect(settings({ ...env, TURNSTILE_SITE_KEY: key }, host).mode).toBe("unavailable");
    }
    expect(settings(env, host)).toMatchObject({ botId: true, siteKey: "synthetic-key" });
    for (const name of Object.keys(env).filter(key => key !== "VERCEL")) {
      expect(settings({ ...env, [name]: "" }, host).mode).toBe("unavailable");
    }
    expect(settings({ ...env, SUPABASE_URL: "https://other.invalid" }, host).mode).toBe("unavailable");
    expect(settings({ ...env, APP_URL: "http://localhost:3000" }, host).mode).toBe("unavailable");
    expect(settings({ ...env, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_SECRET_KEY }, host).mode)
      .toBe("unavailable");
  });
  it("only skips hosted checks for an entirely local fixture", () => {
    const local = { ...env, APP_URL: "http://localhost:3000", VERCEL: "", TURNSTILE_SITE_KEY: "",
      SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };
    expect(settings(local, host)).toMatchObject({ mode: "enabled", botId: false, siteKey: "" });
    expect(settings(local, "demo.invalid").mode).toBe("unavailable");
    expect(settings({ ...local, APP_URL: env.APP_URL }, host).mode).toBe("unavailable");
    expect(settings({ ...local, SUPABASE_URL: env.SUPABASE_URL, NEXT_PUBLIC_SUPABASE_URL: env.SUPABASE_URL },
      host).mode).toBe("unavailable");
  });
});

describe("attempt protection", () => {
  it("separates widget actions, verification and session operations", () => {
    for (const action of ["sign-in", "register", "resend", "forgot-password"] as const) {
      expect(authEndpoint(action)).toBe("/auth/attempt");
      expect(needsCaptcha(action)).toBe(true);
    }
    expect(authEndpoint("verify-email")).toBe("/auth/attempt");
    expect(needsCaptcha("verify-email")).toBe(false);
    for (const action of ["check", "sign-out", "reset-password"] as const) {
      expect(authEndpoint(action)).toBe("/auth/session");
      expect(needsCaptcha(action)).toBe(false);
    }
  });
  it("requires an explicit human verdict even when BotID is unavailable", async () => {
    const human = { isBot: false, isHuman: true, bypassed: false };
    expect(await botCheck(async () => human)).toBe("allowed");
    expect(await botCheck(async () => ({ ...human, isBot: true }))).toBe("blocked");
    expect(await botCheck(async () => ({ ...human, isHuman: false }))).toBe("unavailable");
    expect(await botCheck(async () => ({ ...human, bypassed: true }))).toBe("unavailable");
    expect(await botCheck(async () => { throw new Error(); })).toBe("unavailable");
  });
});

describe("return to planner", () => {
  it.each(["https://example.org", "//example.org", "/\\example.org", "/auth/callback", "/modules/../api", "/setup"])
    ("limits destinations to planner pages", path => expect(plannerPath(path)).toBeNull());
  it("carries a share through setup and keeps the internal destination", () => {
    const target = destination("/export", " bacmods-abc12 ");
    expect(target).toBe("/setup?share=BACMODS-ABC12&next=%2Fexport");
    expect(returnPath(target)).toBe(target);
    expect(returnPath("/setup?next=%2F%2Fexample.org")).toBe("/setup");
    expect(returnPath("/timetable?from=bookmark#saved")).toBe("/timetable?from=bookmark#saved");
  });
});
