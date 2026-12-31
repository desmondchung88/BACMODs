type Environment = Record<string, string | undefined>;

function local(host: string) {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

function validOrigin(value: string, hosted: boolean) {
  try {
    const url = new URL(value);
    return value === url.origin && (url.protocol === "https:" ||
      (!hosted && url.protocol === "http:" && local(url.host)));
  } catch {
    return false;
  }
}

export function settings(env: Environment, host: string) {
  const { APP_URL: origin, AUTH_ENABLED: enabled, SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_URL: publicUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable,
    SUPABASE_SECRET_KEY: secret } = env;
  const hosted = !!(env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL);
  if (!hosted && local(host) && (enabled === undefined || enabled === "false")) {
    return { mode: "sample" } as const;
  }
  if (enabled !== "true" || !origin || !validOrigin(origin, hosted) || !url || url !== publicUrl ||
      !validOrigin(url, hosted) || !publishable?.startsWith("sb_publishable_") ||
      !secret?.startsWith("sb_secret_")) {
    return { mode: "unavailable" } as const;
  }
  const loopback = !hosted && local(host) && local(new URL(origin).host) && local(new URL(url).host);
  const siteKey = env.TURNSTILE_SITE_KEY ?? "";
  if ((!loopback && (!siteKey || /^[123]x0{18}/.test(siteKey))) ||
      (siteKey && !/^[\w-]{3,100}$/.test(siteKey))) return { mode: "unavailable" } as const;
  return { mode: "enabled", origin, url, publishable, secret, siteKey, botId: !loopback } as const;
}

export type AuthSettings = Extract<ReturnType<typeof settings>, { mode: "enabled" }>;
