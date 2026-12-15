// Edge Function payment-verify. Thin Deno adapter around _shared/payment-verify.ts (unit-tested).
// Called only by the web BFF with the service key while the return page polls a pending order.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handlePaymentVerify } from '../_shared/payment-verify.ts';
import { providerFromEnv } from '../_shared/provider-from-env.ts';
import { settleDb } from '../_shared/settle-db.ts';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !serviceKey) {
  throw new Error('payment-verify: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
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
  if (body.length > 1_024) return new Response(null, { status: 413 });

  const res = await handlePaymentVerify(
    {
      serviceKey,
      provider,
      db: {
        ...settleDb(rpc),
        providerRef: async (orderId: string) => {
          const ref = await rpc('fn_payment_provider_ref', { p_order: orderId });
          return typeof ref === 'string' ? ref : null;
        },
      },
    },
    { body, authorization: req.headers.get('authorization') },
  );
  return Response.json(res.body, { status: res.status });
});
