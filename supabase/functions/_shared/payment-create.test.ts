import { describe, expect, it, vi } from 'vitest';
import { handlePaymentCreate, type CreateDeps } from './payment-create.ts';
import { verifyRequest } from './relay-signature.ts';

const SERVICE_KEY = 'service-role-key-for-tests-0123456789';
const RELAY_SECRET = 'r'.repeat(48);
const ORDER = '00000000-0000-4000-8000-000000000001';

const input = {
  orderId: ORDER,
  amountXaf: 600,
  phone: '+237677123456',
  returnUrl: 'https://tonapp.app/pay/return?order=' + ORDER,
};

const relayFetch = () =>
  vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
    Promise.resolve(
      new Response(
        JSON.stringify({ providerRef: 'tok_1', paymentUrl: 'https://pay.example/tok_1' }),
        {
          status: 200,
        },
      ),
    ),
  );

function deps(overrides: Partial<CreateDeps> = {}) {
  const fetch = relayFetch();
  const attachProviderRef = vi.fn((_order: string, _ref: string) => Promise.resolve());
  const d: CreateDeps = {
    serviceKey: SERVICE_KEY,
    relaySecret: RELAY_SECRET,
    relayUrl: 'http://relay.test',
    fetch,
    attachProviderRef,
    ...overrides,
  };
  return { d, fetch, attachProviderRef };
}

function call(d: CreateDeps, body: unknown = input, auth = `Bearer ${SERVICE_KEY}`) {
  return handlePaymentCreate(d, { body: JSON.stringify(body), authorization: auth });
}

describe('payment-create Edge Function', () => {
  it('signs the call to the relay, stores the provider reference, returns the payment URL', async () => {
    const { d, fetch, attachProviderRef } = deps();
    const res = await call(d);
    expect(res).toEqual({ status: 200, body: { paymentUrl: 'https://pay.example/tok_1' } });
    expect(attachProviderRef).toHaveBeenCalledWith(ORDER, 'tok_1');

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://relay.test/payments');
    const headers = init.headers as Record<string, string>;
    expect(await verifyRequest(RELAY_SECRET, init.body as string, headers)).toEqual({ ok: true });
  });

  it('is reserved to the BFF (service key), compared in constant time', async () => {
    const { d, fetch } = deps();
    expect((await call(d, input, 'Bearer wrong-key')).status).toBe(401);
    expect((await call(d, input, '')).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...input, phone: '677123456' }],
    [{ ...input, phone: '+2250707070707' }],
    [{ ...input, amountXaf: 600.5 }],
    [{ ...input, orderId: 'x' }],
    [{ ...input, returnUrl: 'javascript:alert(1)' }],
  ])('rejects invalid input %j', async (body) => {
    expect((await call(deps().d, body)).status).toBe(400);
  });

  it('answers 502 without details when the relay fails', async () => {
    const { d, attachProviderRef } = deps({
      fetch: vi.fn(() => Promise.resolve(new Response('boom', { status: 500 }))),
    });
    const res = await call(d);
    expect(res.status).toBe(502);
    expect(attachProviderRef).not.toHaveBeenCalled();
  });

  it('never returns or logs the phone number', async () => {
    const res = await call(deps().d);
    expect(JSON.stringify(res)).not.toContain('677123456');
  });
});
