import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import type { ActionDeps } from './actions.ts';
import { MemoryAdminDb } from './dev/memory-admin-db.ts';
import { getAdminEnv, isDevMode } from './env.ts';
import type { AdminDb, AuthPort } from './ports.ts';
import { SupabaseAdminDb } from './supabase/admin-db.ts';
import { ACTIVITY_COOKIE, parseActivity, sessionFromClaims } from './supabase/claims.ts';

/** Wires the real adapters (or the dev stand-ins) for one request. Server only. */

/** Supabase client bound to the admin's auth cookies (publishable key, never service_role). */
export async function createAuthClient(): Promise<SupabaseClient> {
  const env = getAdminEnv();
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) throw new Error('Supabase env missing');
  const store = await cookies();
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // Server components cannot set cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

let serviceClient: SupabaseClient | undefined;

/** service_role client: database access for the admin_* functions only (INV-09: server only). */
export function getServiceClient(): SupabaseClient {
  const env = getAdminEnv();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase env missing');
  serviceClient ??= createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return serviceClient;
}

const DEV_PEPPER = 'dev-only-pepper-never-used-outside-next-dev-0000';

let devDb: MemoryAdminDb | undefined;

function getDb(): AdminDb {
  const env = getAdminEnv();
  if (isDevMode(env) && env.ADMIN_DEV_MODE !== 'off') {
    devDb ??= new MemoryAdminDb(env.ADMIN_DEV_MODE);
    return devDb;
  }
  return new SupabaseAdminDb(getServiceClient());
}

function getAuth(): AuthPort {
  if (isDevMode()) {
    const now = Date.now();
    return {
      getSession: () =>
        Promise.resolve({
          userId: '00000000-0000-4000-a000-00000000dev1',
          aal: 'aal2',
          authenticatedAt: now,
          lastActivityAt: now,
        }),
    };
  }
  return {
    getSession: async () => {
      const client = await createAuthClient();
      const { data, error } = await client.auth.getClaims();
      if (error || !data) return null;
      const activity = parseActivity((await cookies()).get(ACTIVITY_COOKIE)?.value);
      return sessionFromClaims(data.claims, activity);
    },
  };
}

async function clientIp(): Promise<string | null> {
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim();
  return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

export async function getActionDeps(): Promise<ActionDeps> {
  const env = getAdminEnv();
  // Dev mode has no real subscriber: a fixed throwaway pepper lets the code form be tried out.
  const pepper = isDevMode(env) ? DEV_PEPPER : (env.PHONE_HMAC_PEPPER ?? null);
  return { auth: getAuth(), db: getDb(), ip: await clientIp(), now: Date.now, pepper };
}
