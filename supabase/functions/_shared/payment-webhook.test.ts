import { describe, expect, it, vi } from 'vitest';
import { handlePaymentWebhook, type RelayEvent, type WebhookDb } from './payment-webhook.ts';
import { signRequest } from './relay-signature.ts';

const SECRET = 'r'.repeat(48);
const NOW = 1_800_000_000;
const ORDER = '00000000-0000-4000-8000-000000000001';

function event(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    eventId: 'mf:tok_1:confirmed',
    orderId: ORDER,
    providerRef: 'tok_1',
    status: 'confirmed',
    amountXaf: 600,
    ...overrides,
  });
}

function fakeDb(options: { confirmResult?: string; confirmError?: boolean } = {}) {
  const stored: RelayEvent[] = [];
  const recordEvent = vi.fn((_provider: string, _key: string, payload: RelayEvent) => {
    stored.push(payload);
    return Promise.resolve(stored.length === 1);
  });
  const confirm = vi.fn(() =>
    options.confirmError
      ? Promise.reject(new Error('connection lost'))
      : Promise.resolve(options.confirmResult ?? 'confirmed'),
  );
  const fail = vi.fn(() => Promise.resolve('failed'));
  const markEvent = vi.fn(() => Promise.resolve());
  const db: WebhookDb = { recordEvent, confirm, fail, markEvent };
  return { db, stored, recordEvent, confirm, fail, markEvent };
}

async function call(body: string, db: WebhookDb, secret = SECRET, at = NOW) {
  const headers = await signRequest(secret, body, at);
  return handlePaymentWebhook({ secret: SECRET, db, now: () => NOW }, { body, headers });
}

describe('payment-webhook Edge Function (§8.2)', () => {
  it('stores the event and confirms the payment', async () => {
    const f = fakeDb();
    const res = await call(event(), f.db);
    expect(res).toEqual({ status: 200, body: { result: 'confirmed' } });
    expect(f.confirm).toHaveBeenCalledWith(ORDER, 'tok_1', 600);
    expect(f.markEvent).toHaveBeenCalledWith('moneyfusion', 'mf:tok_1:confirmed', null);
  });

  it('T-01: answers 200 to every replay and lets the database stay idempotent', async () => {
    const f = fakeDb({ confirmResult: 'already_processed' });
    for (let i = 0; i < 10; i += 1) {
      const res = await call(event(), f.db);
      expect(res.status).toBe(200);
    }
    expect(f.recordEvent).toHaveBeenCalledTimes(10);
  });

  it('marks a failed payment as failed', async () => {
    const f = fakeDb();
    const res = await call(event({ status: 'failed', eventId: 'mf:tok_1:failed' }), f.db);
    expect(res.body).toEqual({ result: 'failed' });
    expect(f.fail).toHaveBeenCalledWith(ORDER, 'tok_1');
    expect(f.confirm).not.toHaveBeenCalled();
  });

  it('records a pending notification without changing anything', async () => {
    const f = fakeDb();
    const res = await call(event({ status: 'pending', eventId: 'mf:tok_1:pending' }), f.db);
    expect(res.body).toEqual({ result: 'pending' });
    expect(f.confirm).not.toHaveBeenCalled();
    expect(f.fail).not.toHaveBeenCalled();
  });

  it('T-02: an amount mismatch is acknowledged (200) but never activates', async () => {
    const f = fakeDb({ confirmResult: 'amount_mismatch' });
    const res = await call(event({ amountXaf: 500 }), f.db);
    expect(res).toEqual({ status: 200, body: { result: 'amount_mismatch' } });
    expect(f.markEvent).toHaveBeenCalledWith(
      'moneyfusion',
      'mf:tok_1:confirmed',
      'amount_mismatch',
    );
  });

  it('refuses an unsigned or badly signed call (401) before touching the database', async () => {
    const f = fakeDb();
    const res = await call(event(), f.db, 'x'.repeat(48));
    expect(res.status).toBe(401);
    expect(f.recordEvent).not.toHaveBeenCalled();
  });

  it('refuses a stale signed call (older than 5 minutes)', async () => {
    const f = fakeDb();
    expect((await call(event(), f.db, SECRET, NOW - 301)).status).toBe(401);
  });

  it('INV-03: refuses any payload carrying extra fields such as a phone number', async () => {
    const f = fakeDb();
    const res = await call(event({ numeroSend: '+237677123456' }), f.db);
    expect(res.status).toBe(400);
    expect(f.stored).toEqual([]);
  });

  it.each([
    [{ amountXaf: 600.5 }],
    [{ amountXaf: -1 }],
    [{ orderId: 'nope' }],
    [{ status: 'paid' }],
    [{ providerRef: '' }],
  ])('rejects an invalid event %j with 400', async (overrides) => {
    const f = fakeDb();
    expect((await call(event(overrides), f.db)).status).toBe(400);
  });

  it('answers 500 on a database error so the relay retries', async () => {
    const f = fakeDb({ confirmError: true });
    const res = await call(event(), f.db);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('connection lost');
  });
});
