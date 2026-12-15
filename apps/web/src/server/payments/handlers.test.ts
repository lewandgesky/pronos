import { apiErrorSchema, createPaymentOutputSchema } from '@pronostics/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleCreatePayment, handlePaymentStatus, type PaymentDeps } from './handlers.ts';

const ORDER = '00000000-0000-4000-8000-000000000001';
const PEPPER = 'p'.repeat(48);

function deps(overrides: Partial<PaymentDeps> = {}) {
  const keys: string[] = [];
  const rateLimit = vi.fn((key: string, _limit: number, _window: number) => {
    keys.push(key);
    return Promise.resolve(true);
  });
  const createOrder = vi.fn((_hash: string, _plan: string, _ref: string | null) =>
    Promise.resolve({ orderId: ORDER, amountXaf: 600 }),
  );
  const requestProvider = vi.fn((_input: unknown) =>
    Promise.resolve({ paymentUrl: 'https://pay.example/tok_1' }),
  );
  const d: PaymentDeps = {
    pepper: PEPPER,
    rateLimit,
    createOrder,
    requestProvider,
    paymentStatus: vi.fn(() => Promise.resolve('pending' as const)),
    verifyPayment: vi.fn(() => Promise.resolve()),
    claimSession: vi.fn(() =>
      Promise.resolve({ result: 'not_confirmed' as const, sessionId: null }),
    ),
    returnUrl: (orderId: string) => `https://tonapp.app/pay/return?order=${orderId}`,
    ...overrides,
  };
  return { d, keys, rateLimit, createOrder, requestProvider };
}

const body = { phone: '6 77 12 34 56', plan: 'weekly' };

describe('POST /api/payments (§8.1)', () => {
  it('creates the order with the HMAC of the number and returns the payment URL', async () => {
    const { d, createOrder, requestProvider } = deps();
    const res = await handleCreatePayment(d, body, '198.51.100.7');
    expect(res.status).toBe(200);
    expect(createPaymentOutputSchema.parse(res.body)).toEqual({
      orderId: ORDER,
      paymentUrl: 'https://pay.example/tok_1',
    });
    const [phoneHash, plan, ref] = createOrder.mock.calls[0] ?? [];
    expect(phoneHash).toMatch(/^[0-9a-f]{64}$/);
    expect(plan).toBe('weekly');
    expect(ref).toBeNull();
    expect(requestProvider).toHaveBeenCalledWith({
      orderId: ORDER,
      amountXaf: 600,
      phone: '+237677123456',
      returnUrl: `https://tonapp.app/pay/return?order=${ORDER}`,
    });
  });

  it('INV-03: rate-limit keys and the response never contain the phone number', async () => {
    const { d, keys } = deps();
    const res = await handleCreatePayment(d, body, '198.51.100.7');
    expect(keys).toEqual([
      'pay:ip:198.51.100.7',
      expect.stringMatching(/^pay:phone:[0-9a-f]{64}$/),
    ]);
    expect(JSON.stringify({ keys, res })).not.toContain('677123456');
  });

  it('applies 5/min per IP and 3/min per number', async () => {
    const { d, rateLimit } = deps();
    await handleCreatePayment(d, body, '198.51.100.7');
    expect(rateLimit).toHaveBeenCalledWith('pay:ip:198.51.100.7', 5, 60);
    expect(rateLimit).toHaveBeenCalledWith(expect.stringMatching(/^pay:phone:/), 3, 60);
  });

  it('T-14 (payments): answers 429 when a limit is reached, before creating anything', async () => {
    const { d, createOrder } = deps({ rateLimit: vi.fn(() => Promise.resolve(false)) });
    const res = await handleCreatePayment(d, body, '198.51.100.7');
    expect(res.status).toBe(429);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...body, phone: '0707070707' }, 'invalid_phone'],
    [{ ...body, phone: '+2250707070707' }, 'invalid_phone'],
    [{ ...body, plan: 'yearly' }, 'invalid_request'],
    [{ ...body, extra: 1 }, 'invalid_request'],
    [{ ...body, promoCode: 'bad code!' }, 'invalid_request'],
  ])('rejects %j with %s', async (input, code) => {
    const { d, createOrder } = deps();
    const res = await handleCreatePayment(d, input, '198.51.100.7');
    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(res.body).error.code).toBe(code);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('passes an upper-cased promo code as referral code', async () => {
    const { d, createOrder } = deps();
    await handleCreatePayment(d, { ...body, promoCode: 'creator1' }, null);
    expect(createOrder.mock.calls[0]?.[2]).toBe('CREATOR1');
  });

  it('M5: uses the ref cookie of /c/{code} when no promo code is typed', async () => {
    const { d, createOrder } = deps();
    await handleCreatePayment(d, body, '198.51.100.7', 'crea25');
    expect(createOrder.mock.calls[0]?.[2]).toBe('CREA25');
  });

  it('M5: a typed promo code wins over the ref cookie; a malformed cookie is ignored', async () => {
    const { d, createOrder } = deps();
    await handleCreatePayment(d, { ...body, promoCode: 'typed1' }, '198.51.100.7', 'CREA25');
    await handleCreatePayment(d, body, '198.51.100.7', "x';--");
    expect(createOrder.mock.calls.map((call) => call[2])).toEqual(['TYPED1', null]);
  });

  it('answers 502 without details when the provider is unavailable', async () => {
    const { d } = deps({
      requestProvider: vi.fn(() => Promise.reject(new Error('relay down at 10.0.0.3'))),
    });
    const res = await handleCreatePayment(d, body, '198.51.100.7');
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.3');
  });
});

describe('GET /api/payments/{id}/status (§8.1)', () => {
  it('returns the status for a known order', async () => {
    const { d, rateLimit } = deps();
    expect(await handlePaymentStatus(d, ORDER, '198.51.100.7')).toEqual({
      status: 200,
      body: { status: 'pending' },
    });
    expect(rateLimit).toHaveBeenCalledWith('status:ip:198.51.100.7', 30, 60);
  });

  it('404 for an unknown order, 400 for a malformed id, 429 over the limit', async () => {
    expect(
      (
        await handlePaymentStatus(
          deps({ paymentStatus: vi.fn(() => Promise.resolve(null)) }).d,
          ORDER,
          null,
        )
      ).status,
    ).toBe(404);
    expect((await handlePaymentStatus(deps().d, 'nope', null)).status).toBe(400);
    expect(
      (
        await handlePaymentStatus(
          deps({ rateLimit: vi.fn(() => Promise.resolve(false)) }).d,
          ORDER,
          null,
        )
      ).status,
    ).toBe(429);
  });
});

describe('provider check while the order is pending (Fapshi, no webhook retries)', () => {
  it('asks the provider at most once per order every 15 s, then returns the new status', async () => {
    const paymentStatus = vi
      .fn<() => Promise<'pending' | 'confirmed'>>()
      .mockResolvedValueOnce('pending')
      .mockResolvedValueOnce('confirmed');
    const verifyPayment = vi.fn(() => Promise.resolve());
    const claimSession = vi.fn(() =>
      Promise.resolve({
        result: 'created' as const,
        sessionId: '00000000-0000-4000-8000-0000000000a1',
      }),
    );
    const { d, rateLimit } = deps({ paymentStatus, verifyPayment, claimSession });
    const res = await handlePaymentStatus(d, ORDER, null);
    expect(rateLimit).toHaveBeenCalledWith(`verify:${ORDER}`, 1, 15);
    expect(verifyPayment).toHaveBeenCalledWith(ORDER);
    expect(res.body).toEqual({ status: 'confirmed', access: 'granted' });
  });

  it('does not call the provider when the throttle says no', async () => {
    const verifyPayment = vi.fn(() => Promise.resolve());
    const rateLimit = vi.fn((key: string) => Promise.resolve(!key.startsWith('verify:')));
    const { d } = deps({ verifyPayment, rateLimit });
    const res = await handlePaymentStatus(d, ORDER, null);
    expect(verifyPayment).not.toHaveBeenCalled();
    expect(res.body).toEqual({ status: 'pending' });
  });

  it('stays pending when the provider is unreachable', async () => {
    const { d } = deps({ verifyPayment: vi.fn(() => Promise.reject(new Error('down'))) });
    expect((await handlePaymentStatus(d, ORDER, null)).body).toEqual({ status: 'pending' });
  });

  it('does not ask the provider about a settled order', async () => {
    const verifyPayment = vi.fn(() => Promise.resolve());
    const { d } = deps({
      paymentStatus: vi.fn(() => Promise.resolve('failed' as const)),
      verifyPayment,
    });
    await handlePaymentStatus(d, ORDER, null);
    expect(verifyPayment).not.toHaveBeenCalled();
  });
});

describe('session claim on the first confirmed status (M4, §7.6)', () => {
  const SESSION = '00000000-0000-4000-8000-0000000000a1';

  it('opens the session once and says so', async () => {
    const claimSession = vi.fn((_order: string, _label: string) =>
      Promise.resolve({ result: 'created' as const, sessionId: SESSION }),
    );
    const { d } = deps({
      paymentStatus: vi.fn(() => Promise.resolve('confirmed' as const)),
      claimSession,
    });
    const res = await handlePaymentStatus(d, ORDER, null, 'Android');
    expect(res).toEqual({
      status: 200,
      body: { status: 'confirmed', access: 'granted' },
      sessionId: SESSION,
    });
    expect(claimSession).toHaveBeenCalledWith(ORDER, 'Android');
  });

  it('an order already claimed creates no session: recovery is needed', async () => {
    const { d } = deps({
      paymentStatus: vi.fn(() => Promise.resolve('confirmed' as const)),
      claimSession: vi.fn(() =>
        Promise.resolve({ result: 'already_claimed' as const, sessionId: null }),
      ),
    });
    const res = await handlePaymentStatus(d, ORDER, null);
    expect(res).toEqual({ status: 200, body: { status: 'confirmed', access: 'claimed' } });
  });

  it('does not try to claim while the payment is pending', async () => {
    const claimSession = vi.fn(() =>
      Promise.resolve({ result: 'not_confirmed' as const, sessionId: null }),
    );
    const { d } = deps({ claimSession });
    await handlePaymentStatus(d, ORDER, null);
    expect(claimSession).not.toHaveBeenCalled();
  });
});
