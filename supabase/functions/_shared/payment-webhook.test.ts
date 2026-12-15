import { describe, expect, it, vi } from 'vitest';
import type { CollectProvider, ProviderTransaction } from './fapshi.ts';
import { handlePaymentWebhook, type WebhookDb } from './payment-webhook.ts';

const SECRET = 'w'.repeat(40);
const ORDER = '00000000-0000-4000-8000-000000000001';

function tx(overrides: Partial<ProviderTransaction> = {}): ProviderTransaction {
  return {
    transId: 'tx_1',
    status: 'SUCCESSFUL',
    amountXaf: 600,
    netXaf: 582,
    externalId: ORDER,
    ...overrides,
  };
}

function setup(
  options: { tx?: ProviderTransaction; confirmResult?: string; statusError?: boolean } = {},
) {
  const status = vi.fn(() =>
    options.statusError ? Promise.reject(new Error('down')) : Promise.resolve(options.tx ?? tx()),
  );
  const provider: CollectProvider = { directPay: vi.fn(), status };
  const recordEvent = vi.fn(() => Promise.resolve(true));
  const confirm = vi.fn(() => Promise.resolve(options.confirmResult ?? 'confirmed'));
  const fail = vi.fn(() => Promise.resolve('failed'));
  const markEvent = vi.fn(() => Promise.resolve());
  const db: WebhookDb = { recordEvent, confirm, fail, markEvent };
  return { deps: { secret: SECRET, provider, db }, status, recordEvent, confirm, fail, markEvent };
}

/** What Fapshi posts: the Transaction object, payer details included. */
function fapshiBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    transId: 'tx_1',
    status: 'SUCCESSFUL',
    amount: 600,
    revenue: 582,
    externalId: ORDER,
    payerName: 'Jean Payeur',
    email: 'jean@example.com',
    ...overrides,
  });
}

describe('payment-webhook Edge Function (Fapshi, §8.2)', () => {
  it('re-reads the status from Fapshi and confirms with the amount and the net amount', async () => {
    const s = setup();
    const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(res).toEqual({ status: 200, body: { result: 'confirmed' } });
    expect(s.status).toHaveBeenCalledWith('tx_1');
    expect(s.confirm).toHaveBeenCalledWith(ORDER, 'tx_1', 600, 582);
    expect(s.markEvent).toHaveBeenCalledWith('fapshi', 'tx_1:SUCCESSFUL', null);
  });

  it('refuses a request without the dashboard secret, before any provider or database call', async () => {
    const s = setup();
    for (const secretHeader of [null, '', 'w'.repeat(39), 'x'.repeat(40)]) {
      const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader });
      expect(res.status).toBe(401);
    }
    expect(s.status).not.toHaveBeenCalled();
    expect(s.recordEvent).not.toHaveBeenCalled();
  });

  it('INV-05: never trusts the body, a forged "SUCCESSFUL" with a pending status confirms nothing', async () => {
    const s = setup({ tx: tx({ status: 'PENDING', netXaf: 0 }) });
    const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(res.body).toEqual({ result: 'pending' });
    expect(s.confirm).not.toHaveBeenCalled();
  });

  it('fails the order on FAILED and EXPIRED', async () => {
    for (const status of ['FAILED', 'EXPIRED'] as const) {
      const s = setup({ tx: tx({ status, netXaf: 0 }) });
      const res = await handlePaymentWebhook(s.deps, {
        body: fapshiBody({ status }),
        secretHeader: SECRET,
      });
      expect(res.body).toEqual({ result: 'failed' });
      expect(s.fail).toHaveBeenCalledWith(ORDER, 'tx_1');
    }
  });

  it('T-01: answers 200 to every replay; the database stays idempotent', async () => {
    const s = setup({ confirmResult: 'already_processed' });
    for (let i = 0; i < 10; i += 1) {
      const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
      expect(res.status).toBe(200);
    }
  });

  it('INV-03: stores only the transaction id and the announced status, not the payer details', async () => {
    const s = setup();
    await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(s.recordEvent).toHaveBeenCalledWith('fapshi', 'tx_1:SUCCESSFUL', {
      transId: 'tx_1',
      status: 'SUCCESSFUL',
    });
  });

  it('records an anomaly code for an unexpected database answer', async () => {
    const s = setup({ confirmResult: 'amount_mismatch' });
    const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(res.status).toBe(200);
    expect(s.markEvent).toHaveBeenCalledWith('fapshi', 'tx_1:SUCCESSFUL', 'amount_mismatch');
  });

  it('ignores a transaction that carries no order id of ours', async () => {
    const s = setup({ tx: tx({ externalId: null }) });
    const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(res.body).toEqual({ result: 'unknown_order' });
    expect(s.confirm).not.toHaveBeenCalled();
  });

  it('rejects malformed bodies', async () => {
    const s = setup();
    for (const body of ['nope', '{}', JSON.stringify({ transId: 'a b' })]) {
      const res = await handlePaymentWebhook(s.deps, { body, secretHeader: SECRET });
      expect(res.status).toBe(400);
    }
  });

  it('answers 500 when Fapshi cannot be reached (the status poll settles it later)', async () => {
    const s = setup({ statusError: true });
    const res = await handlePaymentWebhook(s.deps, { body: fapshiBody(), secretHeader: SECRET });
    expect(res.status).toBe(500);
  });
});
