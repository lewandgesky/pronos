import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getWebEnv } from './env.ts';

/** Shared service_role client for the BFF (server only, ADR-02). Null in the in-memory mode. */
let client: SupabaseClient | undefined;

export function getServiceDb(): SupabaseClient | null {
  const env = getWebEnv();
  if (env.CONTENT_SOURCE === 'memory') return null;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase env missing');
  client ??= createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

/** Calls a SQL function and returns its raw result; throws a generic error (no internals). */
export async function rpc(
  db: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const res = await db.rpc(fn, args);
  if (res.error) throw new Error(`rpc ${fn} failed`);
  return res.data as unknown;
}
