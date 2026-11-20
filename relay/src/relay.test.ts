import { describe, expect, it, vi } from 'vitest';
import { signRequest } from '../../supabase/functions/_shared/relay-signature.ts';
import { forwardDue, nextDelaySeconds, STUCK_AFTER_SECONDS } from './forwarder.ts';
import type { Logger } from './logger.ts';
import { MockPaymentProvider } from './provider/mock.ts';
import { createRelayServer } from './server.ts';
import { RelayStore } from './store.ts';
import { processProviderWebhook } from './webhook.ts';

const SECRET = 's'.repeat(48);
const ORDER = '00000000-0000-4000-8000-000000000001';
const NOW = 1_800_000_000;

function quietLogger() {
  const lines: { level: string; msg: string; fields: Record<string, unknown> | undefined }[] = [];
  const logger: Logger = { log: (level, msg, fields) => lines.push({ level, msg, fields }) };
  return { logger, lines };
}

async function createdPayment(provider: MockPaymentProvider, store: RelayStore, scenario?: string) {
  const { providerRef } = await provider.createPayment({
    orderId: ORDER,
    amountXaf: 600,
    phone: '+237677123456',
    returnUrl: 'http://localhost:3000/pay/return',
    webhookUrl: 'http://relay.test/webhooks/moneyfusion',
    metadata: scenario ? { mockScenario: scenario } : {},
  });
  store.rememberPayment(providerRef, ORDER, 600, NOW);
  return providerRef;
}

describe('retry schedule (§9: 1 min, 5 min, 30 min, 2 h, alert after 24 h)', () => {
  it('waits 1 min, 5 min, 30 min, then 2 h between attempts', () => {
    expect([1, 2, 3, 4, 5, 9].map(nextDelaySeconds)).toEqual([60, 300, 1800, 7200, 7200, 7200]);
  });
});

describe('provider webhook processing', () => {
  it('re-verifies with the provider and queues one signed-ready event without phone (INV-03)', async () => {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const ref = await createdPayment(provider, store);
    const outcome = await processProviderWebhook(store, provider, ref, NOW);
    expect(outcome).toBe('queued');
    const [item] = store.due(NOW);
    expect(JSON.parse(item?.body ?? '{}')).toEqual({
      eventId: `moneyfusion:${ref}:confirmed`,
      orderId: ORDER,
      providerRef: ref,
      status: 'confirmed',
      amountXaf: 600,
    });
    expect(item?.body).not.toContain('677123456');
  });

  it('T-01: ten webhook deliveries queue a single event', async () => {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const ref = await createdPayment(provider, store, 'replay');
    for (let i = 0; i < provider.webhookDeliveries(ref); i += 1) {
      await processProviderWebhook(store, provider, ref, NOW);
    }
    expect(store.due(NOW)).toHaveLength(1);
  });

  it('never trusts the webhook: the amount comes from verifyPayment (INV-05)', async () => {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const ref = await createdPayment(provider, store, 'wrong_amount');
    await processProviderWebhook(store, provider, ref, NOW);
    const queued = JSON.parse(store.due(NOW)[0]?.body ?? '{}') as { amountXaf?: number };
    expect(queued.amountXaf).not.toBe(600);
  });

  it('does not forward a payment that is still pending', async () => {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const ref = await createdPayment(provider, store, 'late_confirmation');
    expect(await processProviderWebhook(store, provider, ref, NOW)).toBe('pending');
    expect(store.due(NOW)).toHaveLength(0);
    provider.confirmLate(ref);
    expect(await processProviderWebhook(store, provider, ref, NOW)).toBe('queued');
  });

  it('ignores a reference the relay never created', async () => {
    const store = new RelayStore(':memory:');
    expect(
      await processProviderWebhook(store, new MockPaymentProvider(), 'mock_unknown', NOW),
    ).toBe('unknown');
  });
});

describe('forwarding to Supabase with retries', () => {
  async function queued() {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const ref = await createdPayment(provider, store);
    await processProviderWebhook(store, provider, ref, NOW);
    return store;
  }

  it('signs each delivery and marks it delivered on 2xx', async () => {
    const store = await queued();
    const fetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-signature']).toMatch(/^[0-9a-f]{64}$/);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    const { logger } = quietLogger();
    await forwardDue(
      store,
      { fetch, url: 'http://supabase.test/hook', secret: SECRET, logger },
      NOW,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(store.due(NOW + 100_000)).toHaveLength(0);
  });

  it('retries after 1 min, 5 min, 30 min, 2 h, and alerts once after 24 h', async () => {
    const store = await queued();
    const fetch = vi.fn(() => Promise.resolve(new Response('down', { status: 503 })));
    const { logger, lines } = quietLogger();
    const deps = { fetch, url: 'http://supabase.test/hook', secret: SECRET, logger };

    let t = NOW;
    await forwardDue(store, deps, t);
    expect(store.due(t + 59)).toHaveLength(0);
    expect(store.due(t + 60)).toHaveLength(1);
    for (const wait of [60, 300, 1800, 7200]) {
      t += wait;
      await forwardDue(store, deps, t);
    }
    expect(store.due(t + 7199)).toHaveLength(0);
    expect(store.due(t + 7200)).toHaveLength(1);

    t = NOW + STUCK_AFTER_SECONDS + 1;
    await forwardDue(store, deps, t);
    await forwardDue(store, deps, t + 7200);
    expect(lines.filter((l) => l.msg === 'webhook_forward_stuck')).toHaveLength(1);
  });
});

describe('relay HTTP server', () => {
  function server() {
    const store = new RelayStore(':memory:');
    const provider = new MockPaymentProvider();
    const { logger, lines } = quietLogger();
    const app = createRelayServer({
      provider,
      store,
      logger,
      secret: SECRET,
      publicUrl: 'http://relay.test',
      mockMode: true,
      now: () => NOW,
    });
    return { app, store, provider, lines };
  }

  const createBody = JSON.stringify({
    orderId: ORDER,
    amountXaf: 600,
    phone: '+237677123456',
    returnUrl: 'http://localhost:3000/pay/return?order=' + ORDER,
  });

  it('GET /healthz', async () => {
    const res = await server().app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
  });

  it('creates a payment for a signed call from the Edge Function', async () => {
    const { app, store } = server();
    const res = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: {
        'content-type': 'application/json',
        ...(await signRequest(SECRET, createBody, NOW)),
      },
      payload: createBody,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ providerRef: string; paymentUrl: string }>();
    expect(store.orderFor(body.providerRef)).toEqual({ orderId: ORDER, amountXaf: 600 });
    expect(res.body).not.toContain('677123456');
  });

  it('rejects an unsigned call', async () => {
    const res = await server().app.inject({
      method: 'POST',
      url: '/payments',
      headers: { 'content-type': 'application/json' },
      payload: createBody,
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a stale signature (older than 5 minutes)', async () => {
    const res = await server().app.inject({
      method: 'POST',
      url: '/payments',
      headers: {
        'content-type': 'application/json',
        ...(await signRequest(SECRET, createBody, NOW - 301)),
      },
      payload: createBody,
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects the replay of an identical signed request', async () => {
    const { app } = server();
    const headers = {
      'content-type': 'application/json',
      ...(await signRequest(SECRET, createBody, NOW)),
    };
    expect(
      (await app.inject({ method: 'POST', url: '/payments', headers, payload: createBody }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: '/payments', headers, payload: createBody }))
        .statusCode,
    ).toBe(401);
  });

  it('answers the provider webhook fast with 200 and processes it', async () => {
    const { app, store, provider } = server();
    const ref = await createdPayment(provider, store);
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks/moneyfusion',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        event: 'payin.session.completed',
        tokenPay: ref,
        numeroSend: '677123456',
      }),
    });
    expect(res.statusCode).toBe(200);
    await vi.waitFor(() => {
      expect(store.due(NOW)).toHaveLength(1);
    });
  });

  it('never logs the phone number sent by the provider (INV-03)', async () => {
    const { app, lines } = server();
    await app.inject({
      method: 'POST',
      url: '/webhooks/moneyfusion',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ tokenPay: 'mock_unknown', numeroSend: '+237677123456' }),
    });
    expect(JSON.stringify(lines)).not.toContain('677123456');
  });
});
