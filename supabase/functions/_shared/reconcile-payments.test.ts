import { describe, expect, it, vi } from 'vitest';
import { MockCollectProvider, type CollectProvider } from './fapshi.ts';
import { handleReconcilePayments, type ReconcileDb } from './reconcile-payments.ts';

const SECRET = 'r'.repeat(40);
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

async function transId(provider: MockCollectProvider, orderId: string, phone: string) {
  return (await provider.directPay({ orderId, amountXaf: 600, phone })).transId;
}

function db(candidates: { orderId: string; transId: string }[]) {
  const confirm = vi.fn((_o: string, _t: string, _a: number, _n: number) =>
    Promise.resolve('confirmed'),
  );
  const fail = vi.fn((_o: string, _t: string) => Promise.resolve('failed'));
  const reconcileDb: ReconcileDb = {
    candidates: vi.fn(() => Promise.resolve(candidates)),
    confirm,
    fail,
  };
  return { reconcileDb, confirm, fail };
}

describe('reconcile-payments Edge Function (§7.7, M8)', () => {
  it('settles each candidate from the status read at Fapshi', async () => {
    const provider = new MockCollectProvider();
    const ok = await transId(provider, A, '+237670000000');
    const ko = await transId(provider, B, '+237670000001');
    const d = db([
      { orderId: A, transId: ok },
      { orderId: B, transId: ko },
    ]);
    const res = await handleReconcilePayments(
      { secret: SECRET, provider, db: d.reconcileDb },
      { authorization: `Bearer ${SECRET}` },
    );
    expect(res).toEqual({
      status: 200,
      body: { checked: 2, results: { confirmed: 1, failed: 1 } },
    });
    expect(d.confirm).toHaveBeenCalledWith(A, ok, 600, 582);
    expect(d.fail).toHaveBeenCalledWith(B, ko);
  });

  it('never settles a transaction on another order, and keeps going when Fapshi fails once', async () => {
    const provider = new MockCollectProvider();
    const foreign = await transId(provider, C, '+237670000000');
    const status = vi.fn(provider.status.bind(provider));
    status.mockRejectedValueOnce(new Error('Fapshi: HTTP 503'));
    const flaky: CollectProvider = { directPay: vi.fn(), status };
    const d = db([
      { orderId: A, transId: foreign },
      { orderId: A, transId: foreign },
    ]);
    const res = await handleReconcilePayments(
      { secret: SECRET, provider: flaky, db: d.reconcileDb },
      { authorization: `Bearer ${SECRET}` },
    );
    expect(res.body).toEqual({
      checked: 2,
      results: { provider_unavailable: 1, reference_mismatch: 1 },
    });
    expect(d.confirm).not.toHaveBeenCalled();
  });

  it('is reserved to the cron caller holding the secret', async () => {
    const provider = new MockCollectProvider();
    for (const authorization of [null, 'Bearer wrong', SECRET]) {
      const res = await handleReconcilePayments(
        { secret: SECRET, provider, db: db([]).reconcileDb },
        { authorization },
      );
      expect(res.status).toBe(401);
    }
    const weak = await handleReconcilePayments(
      { secret: 'short', provider, db: db([]).reconcileDb },
      { authorization: 'Bearer short' },
    );
    expect(weak.status).toBe(401);
  });

  it('answers counts only, never an order id', async () => {
    const provider = new MockCollectProvider();
    const ok = await transId(provider, A, '+237670000000');
    const res = await handleReconcilePayments(
      { secret: SECRET, provider, db: db([{ orderId: A, transId: ok }]).reconcileDb },
      { authorization: `Bearer ${SECRET}` },
    );
    expect(JSON.stringify(res.body)).not.toContain(A);
  });
});
