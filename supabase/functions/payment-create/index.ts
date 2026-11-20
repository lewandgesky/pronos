// Edge Function payment-create. Thin Deno adapter around _shared/payment-create.ts (unit-tested).
// Called only by the web BFF with the service key; JWT verification is disabled for this
// function in config.toml because the check is an explicit constant-time key comparison.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handlePaymentCreate } from '../_shared/payment-create.ts';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const relaySecret = Deno.env.get('RELAY_SHARED_SECRET');
const relayUrl = Deno.env.get('RELAY_URL');
if (!url || !serviceKey || !relaySecret || relaySecret.length < 32 || !relayUrl) {
  throw new Error(
    'payment-create: missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RELAY_SHARED_SECRET or RELAY_URL',
  );
}

const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const body = await req.text();
  if (body.length > 16_384) return new Response(null, { status: 413 });

  const res = await handlePaymentCreate(
    {
      serviceKey,
      relaySecret,
      relayUrl,
      fetch,
      attachProviderRef: async (orderId: string, providerRef: string) => {
        const { error } = await db.rpc('fn_attach_provider_ref', {
          p_order: orderId,
          p_provider_ref: providerRef,
        });
        if (error) throw new Error('attach failed');
      },
    },
    { body, authorization: req.headers.get('authorization') },
  );
  return Response.json(res.body, { status: res.status });
});
