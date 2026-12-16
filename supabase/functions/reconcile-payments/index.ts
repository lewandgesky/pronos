// Edge Function reconcile-payments. Thin Deno adapter around _shared/reconcile-payments.ts
// (unit-tested). Called every hour by pg_cron through pg_net, with RECONCILE_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleReconcilePayments } from '../_shared/reconcile-payments.ts';
import { providerFromEnv } from '../_shared/provider-from-env.ts';
import { settleDb } from '../_shared/settle-db.ts';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const secret = Deno.env.get('RECONCILE_SECRET') ?? '';
if (!url || !serviceKey) {
  throw new Error('reconcile-payments: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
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
  const res = await handleReconcilePayments(
    {
      secret,
      provider,
      db: {
        ...settleDb(rpc),
        candidates: async (limit: number) => {
          const rows = (await rpc('fn_reconcile_candidates', { p_limit: limit })) as {
            order_id: string;
            provider_ref: string;
          }[];
          return rows.map((r) => ({ orderId: r.order_id, transId: r.provider_ref }));
        },
      },
    },
    { authorization: req.headers.get('authorization') },
  );
  console.log(JSON.stringify({ fn: 'reconcile-payments', status: res.status, ...res.body }));
  return Response.json(res.body, { status: res.status });
});
