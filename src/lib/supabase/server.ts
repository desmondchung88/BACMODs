import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { settings, type AuthSettings } from "@/lib/auth/settings";
import { sessionClient, uncached } from "./session";

// Never attach a user's cookies or Authorization header to the privileged RPC.
async function decision(config: AuthSettings, rpc: "email_is_eligible" | "claim_password_recovery", email: string) {
  const server = createClient(config.url, config.secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: uncached },
  });
  const { data, error } = await server.rpc(rpc, { candidate: email });
  if (error || typeof data !== "boolean") throw new Error("Auth policy unavailable");
  return data === true;
}

export function claimRecovery(config: AuthSettings, email: string) {
  return decision(config, "claim_password_recovery", email);
}

export async function verifiedAccount(config: AuthSettings, client: SupabaseClient) {
  const { data: { user }, error } = await client.auth.getUser();
  // Missing/expired credentials are a denial. Transport errors, server errors
  // and throttling cannot tell us whether this session is still valid.
  if (error) {
    if (error.status && [400, 401, 403, 404, 422].includes(error.status)) return null;
    throw error;
  }
  if (!user?.email_confirmed_at || !user.email) return null;
  return await decision(config, "email_is_eligible", user.email) ? user.id : null;
}

export async function pageAccess() {
  const config = settings(process.env, (await headers()).get("host") ?? "");
  if (config.mode !== "enabled") return config;
  const jar = await cookies();
  try {
    const client = sessionClient(config, {
      getAll: () => jar.getAll(),
      setAll() { /* Proxy persists refreshed cookies. */ },
    });
    const account = await verifiedAccount(config, client);
    return { mode: "enabled", account, siteKey: config.siteKey } as const;
  } catch {
    return { mode: "unavailable" } as const;
  }
}
