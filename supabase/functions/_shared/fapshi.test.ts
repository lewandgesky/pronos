import { describe, expect, it, vi } from 'vitest';
import {
  FapshiProvider,
  MockCollectProvider,
  feeNet,
  parseTransaction,
  toFapshiPhone,
} from './fapshi.ts';

const ORDER = '00000000-0000-4000-8000-000000000001';

function fakeFetch(status: number, body: unknown) {
  return vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
}

function provider(fetch: ReturnType<typeof fakeFetch>) {
  return new FapshiProvider({
    environment: 'sandbox',
    apiUser: 'user-test',
    apiKey: 'key-test',
    fetch,
  });
}

describe('Fapshi provider (docs.fapshi.com)', () => {
  it('sends a direct-pay request with the documented headers and fields', async () => {
    const fetch = fakeFetch(200, { message: 'ok', transId: 'abc123', dateInitiated: '2026-12-15' });
    const res = await provider(fetch).directPay({
      orderId: ORDER,
      amountXaf: 600,
      phone: '+237677001122',
    });
    expect(res).toEqual({ transId: 'abc123' });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://sandbox.fapshi.com/direct-pay');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ apiuser: 'user-test', apikey: 'key-test' });
    expect(JSON.parse(init?.body as string)).toEqual({
      amount: 600,
      phone: '677001122',
      externalId: ORDER,
      userId: ORDER,
    });
  });

  it('refuses an amount under the documented minimum of 100 XAF', async () => {
    const fetch = fakeFetch(200, {});
    await expect(
      provider(fetch).directPay({ orderId: ORDER, amountXaf: 50, phone: '+237677001122' }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('treats an HTTP error or a missing transId as a failure', async () => {
    await expect(
      provider(fakeFetch(403, { message: 'forbidden' })).directPay({
        orderId: ORDER,
        amountXaf: 600,
        phone: '+237677001122',
      }),
    ).rejects.toThrow(/403/);
    await expect(
      provider(fakeFetch(200, { message: 'ok' })).directPay({
        orderId: ORDER,
        amountXaf: 600,
        phone: '+237677001122',
      }),
    ).rejects.toThrow();
  });

  it('reads the payment status with a GET without body', async () => {
    const fetch = fakeFetch(200, {
      transId: 'abc123',
      status: 'SUCCESSFUL',
      amount: 600,
      revenue: 582,
      externalId: ORDER,
      payerName: 'Someone',
    });
    const tx = await provider(fetch).status('abc123');
    expect(tx).toEqual({
      transId: 'abc123',
      status: 'SUCCESSFUL',
      amountXaf: 600,
      netXaf: 582,
      externalId: ORDER,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://sandbox.fapshi.com/payment-status/abc123');
    expect(init?.method).toBe('GET');
    expect(init?.body).toBeUndefined();
  });

  it('rejects a status answer for another transaction', async () => {
    const fetch = fakeFetch(200, {
      transId: 'other',
      status: 'SUCCESSFUL',
      amount: 600,
      revenue: 582,
    });
    await expect(provider(fetch).status('abc123')).rejects.toThrow(/mismatch/);
  });

  it('uses the live base URL in live mode', async () => {
    const fetch = fakeFetch(200, { transId: 'abc123', status: 'PENDING', amount: 600 });
    await new FapshiProvider({
      environment: 'live',
      apiUser: 'u',
      apiKey: 'k',
      fetch,
    }).status('abc123');
    expect(fetch.mock.calls[0]?.[0]).toBe('https://live.fapshi.com/payment-status/abc123');
  });
});

describe('Fapshi transaction parsing', () => {
  it('refuses unknown statuses, float amounts and a revenue above the amount', () => {
    expect(() => parseTransaction({ transId: 'a', status: 'PAID', amount: 600 })).toThrow();
    expect(() => parseTransaction({ transId: 'a', status: 'PENDING', amount: 600.5 })).toThrow();
    expect(() =>
      parseTransaction({ transId: 'a', status: 'SUCCESSFUL', amount: 600, revenue: 700 }),
    ).toThrow();
    expect(() => parseTransaction(null)).toThrow();
  });

  it('accepts a transaction without revenue yet (net 0)', () => {
    expect(parseTransaction({ transId: 'a', status: 'CREATED', amount: 600 }).netXaf).toBe(0);
  });
});

describe('phone format', () => {
  it('turns a Cameroon E.164 mobile into the 9-digit national format', () => {
    expect(toFapshiPhone('+237677001122')).toBe('677001122');
    expect(() => toFapshiPhone('+225070707070')).toThrow();
  });
});

describe('mock provider (CI, sandbox test numbers)', () => {
  it('succeeds at once with the 3 % fee applied to the net amount', async () => {
    const mock = new MockCollectProvider();
    const { transId } = await mock.directPay({
      orderId: ORDER,
      amountXaf: 600,
      phone: '+237670000000',
    });
    expect(await mock.status(transId)).toMatchObject({
      status: 'SUCCESSFUL',
      amountXaf: 600,
      netXaf: 582,
      externalId: ORDER,
    });
    expect(feeNet(2000)).toBe(1940);
  });

  it('fails with the documented failing test numbers', async () => {
    const mock = new MockCollectProvider();
    const { transId } = await mock.directPay({
      orderId: ORDER,
      amountXaf: 600,
      phone: '+237670000001',
    });
    expect((await mock.status(transId)).status).toBe('FAILED');
  });
});
