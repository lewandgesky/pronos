import { describe, expect, it, vi } from 'vitest';
import { MockCollectProvider, type CollectProvider } from './fapshi.ts';
import { handlePaymentVerify, type VerifyDb } from './payment-verify.ts';

const KEY = 'k'.repeat(40);
const ORDER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

function db(ref: string | null) {
  const confirm = vi.fn((_o: string, _t: string, _a: number, _n: number) =>
    Promise.resolve('confirmed'),
  );
  const fail = vi.fn((_o: string, _t: string) => Promise.resolve('failed'));
  const verifyDb: VerifyDb = { providerRef: vi.fn(() => Promise.resolve(ref)), confirm, fail };
  return { verifyDb, confirm, fail };
}

const auth = `Bearer ${KEY}`;
const body = JSON.stringify({ orderId: ORDER });

describe('payment-verify Edge Function (status poll)', () => {
  it('settles a successful payment found at Fapshi', async () => {
    const provider = new MockCollectProvider();
    const { transId } = await provider.directPay({
      orderId: ORDER,
      amountXaf: 2000,
      phone: '+237690000000',
    });
    const d = db(transId);
    const res = await handlePaymentVerify(
      { serviceKey: KEY, provider, db: d.verifyDb },
      { body, authorization: auth },
    );
    expect(res).toEqual({ status: 200, body: { result: 'confirmed' } });
    expect(d.confirm).toHaveBeenCalledWith(ORDER, transId, 2000, 1940);
  });

  it('refuses a transaction that belongs to another order', async () => {
    const provider = new MockCollectProvider();
    const { transId } = await provider.directPay({
      orderId: OTHER,
      amountXaf: 600,
      phone: '+237670000000',
    });
    const d = db(transId);
    const res = await handlePaymentVerify(
      { serviceKey: KEY, provider, db: d.verifyDb },
      { body, authorization: auth },
    );
    expect(res.body).toEqual({ result: 'reference_mismatch' });
    expect(d.confirm).not.toHaveBeenCalled();
  });

  it('stays pending while no transaction is attached, without calling Fapshi', async () => {
    const status = vi.fn();
    const provider: CollectProvider = { directPay: vi.fn(), status };
    const res = await handlePaymentVerify(
      { serviceKey: KEY, provider, db: db(null).verifyDb },
      { body, authorization: auth },
    );
    expect(res.body).toEqual({ result: 'pending' });
    expect(status).not.toHaveBeenCalled();
  });

  it('is reserved to the BFF (service key) and validates the order id', async () => {
    const provider = new MockCollectProvider();
    expect(
      (
        await handlePaymentVerify(
          { serviceKey: KEY, provider, db: db(null).verifyDb },
          { body, authorization: null },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handlePaymentVerify(
          { serviceKey: KEY, provider, db: db(null).verifyDb },
          { body: JSON.stringify({ orderId: 'x' }), authorization: auth },
        )
      ).status,
    ).toBe(400);
  });

  it('answers 502 when Fapshi is unreachable', async () => {
    const provider: CollectProvider = {
      directPay: vi.fn(),
      status: vi.fn(() => Promise.reject(new Error('down'))),
    };
    const res = await handlePaymentVerify(
      { serviceKey: KEY, provider, db: db('tx_1').verifyDb },
      { body, authorization: auth },
    );
    expect(res.status).toBe(502);
  });
});
