import { describe, expect, it, vi } from 'vitest';
import { MoneyFusionProvider, toNationalNumber } from './moneyfusion.ts';

const API_URL = 'https://moneyfusion.example/app/secret-link/pay';
const STATUS_URL = 'https://pay.moneyfusion.net/paiementNotif';

function provider(fetch: typeof globalThis.fetch) {
  return new MoneyFusionProvider({ apiUrl: API_URL, statusUrl: STATUS_URL, fetch });
}

describe('MoneyFusionProvider (docs.moneyfusion.net, Web API page)', () => {
  it('creates a payment with the documented field names', async () => {
    const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(
        Response.json({
          statut: true,
          token: 'tok_1',
          message: 'paiement en cours',
          url: 'https://payin.example/tok_1',
        }),
      ),
    );
    const res = await provider(fetch).createPayment({
      orderId: '00000000-0000-4000-8000-000000000001',
      amountXaf: 600,
      phone: '+237677123456',
      returnUrl: 'https://tonapp.app/pay/return',
      webhookUrl: 'https://relay.tonapp.app/webhooks/moneyfusion',
      metadata: {},
    });
    expect(res).toEqual({ providerRef: 'tok_1', paymentUrl: 'https://payin.example/tok_1' });

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(API_URL);
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        'article',
        'nomclient',
        'numeroSend',
        'personal_Info',
        'return_url',
        'totalPrice',
        'webhook_url',
      ].sort(),
    );
    expect(body['totalPrice']).toBe(600);
    expect(body['personal_Info']).toEqual([{ orderId: '00000000-0000-4000-8000-000000000001' }]);
  });

  it('fails when the provider answers statut=false', async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ statut: false, message: 'refus' })));
    await expect(
      provider(fetch).createPayment({
        orderId: '00000000-0000-4000-8000-000000000001',
        amountXaf: 600,
        phone: '+237677123456',
        returnUrl: 'https://tonapp.app/pay/return',
        webhookUrl: 'https://relay.tonapp.app/webhooks/moneyfusion',
        metadata: {},
      }),
    ).rejects.toThrow();
  });

  it.each([
    ['paid', 'confirmed'],
    ['pending', 'pending'],
    ['failure', 'failed'],
    ['no paid', 'failed'],
  ])('maps documented status %s to %s', async (statut, expected) => {
    const fetch = vi.fn((_url: string | URL | Request) =>
      Promise.resolve(
        Response.json({
          statut: true,
          message: 'details paiement',
          data: { tokenPay: 'tok_1', statut, Montant: 600, frais: 15 },
        }),
      ),
    );
    const res = await provider(fetch).verifyPayment('tok_1');
    expect(res).toEqual({ status: expected, amountXaf: 600 });
    expect(fetch.mock.calls[0]?.[0]).toBe(`${STATUS_URL}/tok_1`);
  });

  it('refuses a status answer for another token', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json({
          statut: true,
          data: { tokenPay: 'tok_other', statut: 'paid', Montant: 600 },
        }),
      ),
    );
    await expect(provider(fetch).verifyPayment('tok_1')).rejects.toThrow();
  });
});

describe('toNationalNumber (Cameroon only, decision M3)', () => {
  it('sends the 9-digit national number', () => {
    expect(toNationalNumber('+237677123456')).toBe('677123456');
  });

  it('refuses anything that is not a Cameroon mobile in E.164', () => {
    expect(() => toNationalNumber('+2250707070707')).toThrow();
  });
});
