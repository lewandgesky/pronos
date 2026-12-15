// Edge Function payment-webhook (§8.2). Thin Deno adapter around _shared/payment-webhook.ts,
// which holds the logic and is unit-tested. Called by Fapshi with the dashboard secret in the
// `x-wh-secret` header (FAPSHI_WEBHOOK_SECRET).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handlePaymentWebhook } from '../_shared/payment-webhook.ts';
import { providerFromEnv } from '../_shared/provider-from-env.ts';
import { settleDb } from '../_shared/settle-db.ts';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const secret = Deno.env.get('FAPSHI_WEBHOOK_SECRET');
if (!url || !serviceKey || !secret || secret.length < 32) {
  throw new Error(
    'payment-webhook: missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or FAPSHI_WEBHOOK_SECRET (32+)',
  );
}
const provider = providerFromEnv((name) => Deno.env.get(name));

const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`rpc ${fn} failed`);
  return data;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const body = await req.text();
  if (body.length > 16_384) return new Response(null, { status: 413 });

  const res = await handlePaymentWebhook(
    {
      secret,
      provider,
      db: {
        ...settleDb(rpc),
        recordEvent: async (
          provider: string,
          key: string,
          payload: { transId: string; status: string },
        ) =>
          (await rpc('fn_record_webhook_event', {
            p_provider: provider,
            p_dedupe_key: key,
            p_payload: payload,
          })) === true,
        markEvent: async (provider: string, key: string, error: string | null) => {
          await rpc('fn_mark_webhook_event', {
            p_provider: provider,
            p_dedupe_key: key,
            p_error: error,
          });
        },
      },
    },
    { body, secretHeader: req.headers.get('x-wh-secret') },
  );
  return Response.json(res.body, { status: res.status });
});
