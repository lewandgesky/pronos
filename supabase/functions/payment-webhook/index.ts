// Edge Function payment-webhook (§8.2). Thin Deno adapter around _shared/payment-webhook.ts,
// which holds the logic and is unit-tested. Called only by the relay (signed, see §9).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handlePaymentWebhook, type RelayEvent } from '../_shared/payment-webhook.ts';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const secret = Deno.env.get('RELAY_SHARED_SECRET');
if (!url || !serviceKey || !secret || secret.length < 32) {
  throw new Error(
    'payment-webhook: missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or RELAY_SHARED_SECRET',
  );
}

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
      db: {
        recordEvent: async (provider: string, key: string, payload: RelayEvent) =>
          (await rpc('fn_record_webhook_event', {
            p_provider: provider,
            p_dedupe_key: key,
            p_payload: payload,
          })) === true,
        confirm: async (order: string, ref: string, amount: number) =>
          String(
            await rpc('fn_confirm_payment', {
              p_order: order,
              p_provider_ref: ref,
              p_amount_xaf: amount,
            }),
          ),
        fail: async (order: string, ref: string) =>
          String(await rpc('fn_fail_payment', { p_order: order, p_provider_ref: ref })),
        markEvent: async (provider: string, key: string, error: string | null) => {
          await rpc('fn_mark_webhook_event', {
            p_provider: provider,
            p_dedupe_key: key,
            p_error: error,
          });
        },
      },
    },
    {
      body,
      headers: {
        'x-timestamp': req.headers.get('x-timestamp'),
        'x-signature': req.headers.get('x-signature'),
      },
    },
  );
  return Response.json(res.body, { status: res.status });
});
