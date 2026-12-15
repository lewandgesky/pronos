import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { paymentStatusSchema, toByteaHex } from '@pronostics/shared';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getWebEnv } from '../env.ts';
import { claimPaymentSession } from '../session/index.ts';
import type { PaymentDeps } from './handlers.ts';

/**
 * Real adapters for the payment routes (server only). Database: service_role RPCs. Provider: the
 * Edge Functions payment-create and payment-verify (Fapshi), called with the service key.
 * Returns null in the local in-memory mode, where payments are unavailable.
 */
let client: SupabaseClient | undefined;

export function getPaymentDeps(): PaymentDeps | null {
  const env = getWebEnv();
  if (env.CONTENT_SOURCE === 'memory') return null;
  const {
    SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: key,
    PHONE_HMAC_PEPPER: pepper,
    PUBLIC_APP_URL: appUrl,
  } = env;
  if (!url || !key || !pepper || !appUrl) throw new Error('Payment env missing');
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const db = client;

  return {
    pepper,
    rateLimit: async (rateKey, limit, windowSeconds) => {
      const res = await db.rpc('rate_limit_hit', {
        p_key: rateKey,
        p_limit: limit,
        p_window: `${String(windowSeconds)} seconds`,
      });
      if (res.error) throw new Error('rate limit check failed');
      return z.boolean().parse(res.data as unknown);
    },
    createOrder: async (phoneHashHex, plan, refCode) => {
      const res = await db.rpc('fn_create_payment', {
        p_phone_hash: toByteaHex(phoneHashHex),
        p_plan: plan,
        p_ref_code: refCode,
      });
      if (res.error) throw new Error('order creation failed');
      const data = res.data as unknown;
      const [row] = z
        .array(z.object({ order_id: z.uuid(), amount_xaf: z.number().int().positive() }))
        .length(1)
        .parse(data);
      if (!row) throw new Error('order creation failed');
      return { orderId: row.order_id, amountXaf: row.amount_xaf };
    },
    requestProvider: async (input) => {
      const res = await fetch(`${url}/functions/v1/payment-create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error('provider unavailable');
      return z.object({ paymentUrl: z.url() }).parse(await res.json());
    },
    paymentStatus: async (orderId) => {
      const res = await db.rpc('fn_payment_status', { p_order: orderId });
      if (res.error) throw new Error('status read failed');
      return paymentStatusSchema.nullable().parse(res.data as unknown);
    },
    verifyPayment: async (orderId) => {
      const res = await fetch(`${url}/functions/v1/payment-verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ orderId }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error('verification unavailable');
    },
    claimSession: (orderId, label) => claimPaymentSession(orderId, label),
    returnUrl: (orderId) => `${appUrl}/pay/return?order=${orderId}`,
  };
}

export async function clientIp(): Promise<string | null> {
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim();
  return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}
