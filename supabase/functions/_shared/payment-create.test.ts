import { describe, expect, it, vi } from 'vitest';
import type { CollectProvider } from './fapshi.ts';
import { handlePaymentCreate } from './payment-create.ts';

const KEY = 's'.repeat(40);
const ORDER = '00000000-0000-4000-8000-000000000001';
const RETURN = 'https://app.example/pay/return?order=' + ORDER;

function body(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    orderId: ORDER,
    amountXaf: 600,
    phone: '+237677001122',
    returnUrl: RETURN,
    ...overrides,
  });
}

function deps(options: { payError?: boolean; attachError?: boolean } = {}) {
  const directPay = vi.fn(() =>
    options.payError ? Promise.reject(new Error('HTTP 403')) : Promise.resolve({ transId: 'tx_1' }),
  );
  const provider: CollectProvider = { directPay, status: vi.fn() };
  const attachProviderRef = vi.fn(() =>
    options.attachError ? Promise.reject(new Error('db')) : Promise.resolve(),
  );
  return { deps: { serviceKey: KEY, provider, attachProviderRef }, directPay, attachProviderRef };
}

describe('payment-create Edge Function (Fapshi direct pay)', () => {
  it('pushes the prompt, stores the transaction id and sends the payer to our waiting page', async () => {
    const d = deps();
    const res = await handlePaymentCreate(d.deps, { body: body(), authorization: `Bearer ${KEY}` });
    expect(res).toEqual({ status: 200, body: { paymentUrl: RETURN } });
    expect(d.directPay).toHaveBeenCalledWith({
      orderId: ORDER,
      amountXaf: 600,
      phone: '+237677001122',
    });
    expect(d.attachProviderRef).toHaveBeenCalledWith(ORDER, 'tx_1');
  });

  it('refuses any caller without the service key (ADR-02)', async () => {
    const d = deps();
    for (const authorization of [null, 'Bearer wrong', `Basic ${KEY}`]) {
      const res = await handlePaymentCreate(d.deps, { body: body(), authorization });
      expect(res.status).toBe(401);
    }
    expect(d.directPay).not.toHaveBeenCalled();
  });

  it('validates the input strictly (Cameroon mobile, integer amount, https return, no extra key)', async () => {
    const d = deps();
    for (const bad of [
      body({ phone: '+225070707070' }),
      body({ amountXaf: 600.5 }),
      body({ orderId: 'nope' }),
      body({ returnUrl: 'http://evil.example/' }),
      body({ extra: 1 }),
      'not json',
    ]) {
      const res = await handlePaymentCreate(d.deps, { body: bad, authorization: `Bearer ${KEY}` });
      expect(res.status).toBe(400);
    }
    expect(d.directPay).not.toHaveBeenCalled();
  });

  it('answers 502 when Fapshi refuses, without leaking its message', async () => {
    const d = deps({ payError: true });
    const res = await handlePaymentCreate(d.deps, { body: body(), authorization: `Bearer ${KEY}` });
    expect(res).toEqual({
      status: 502,
      body: { error: { code: 'provider_unavailable', message: 'Request failed' } },
    });
    expect(d.attachProviderRef).not.toHaveBeenCalled();
  });

  it('still succeeds when storing the reference fails: Fapshi carries the order id', async () => {
    const d = deps({ attachError: true });
    const res = await handlePaymentCreate(d.deps, { body: body(), authorization: `Bearer ${KEY}` });
    expect(res.status).toBe(200);
  });

  it('never returns the phone number (INV-03)', async () => {
    const d = deps();
    const res = await handlePaymentCreate(d.deps, { body: body(), authorization: `Bearer ${KEY}` });
    expect(JSON.stringify(res)).not.toContain('677001122');
  });
});
