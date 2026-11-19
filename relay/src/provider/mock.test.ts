import { describe, expect, it } from 'vitest';
import { MockPaymentProvider, UnknownPaymentError, type MockScenario } from './mock.ts';

function input(scenario?: MockScenario) {
  return {
    orderId: '00000000-0000-4000-8000-000000000001',
    amountXaf: 600,
    phone: '+237600000000',
    returnUrl: 'http://localhost:3000/pay/return',
    webhookUrl: 'http://localhost:8080/webhook',
    metadata: scenario ? { mockScenario: scenario } : {},
  };
}

describe('MockPaymentProvider (§9)', () => {
  it('defaults to success and is idempotent on orderId', async () => {
    const provider = new MockPaymentProvider();
    const first = await provider.createPayment(input());
    const second = await provider.createPayment(input('failure'));
    expect(second.providerRef).toBe(first.providerRef);
    await expect(provider.verifyPayment(first.providerRef)).resolves.toEqual({
      status: 'confirmed',
      amountXaf: 600,
    });
  });

  it('does not put the phone number in the payment URL (INV-03)', async () => {
    const { paymentUrl } = await new MockPaymentProvider().createPayment(input());
    expect(paymentUrl).not.toContain('600000000');
  });

  it('reports failures', async () => {
    const provider = new MockPaymentProvider();
    const { providerRef } = await provider.createPayment(input('failure'));
    expect((await provider.verifyPayment(providerRef)).status).toBe('failed');
  });

  it('replays the webhook 10 times', async () => {
    const provider = new MockPaymentProvider();
    const { providerRef } = await provider.createPayment(input('replay'));
    expect(provider.webhookDeliveries(providerRef)).toBe(10);
  });

  it('confirms a different amount for wrong_amount (INV-05)', async () => {
    const provider = new MockPaymentProvider();
    const { providerRef } = await provider.createPayment(input('wrong_amount'));
    const result = await provider.verifyPayment(providerRef);
    expect(result.status).toBe('confirmed');
    expect(result.amountXaf).not.toBe(600);
  });

  it('stays pending until a late confirmation arrives', async () => {
    const provider = new MockPaymentProvider();
    const { providerRef } = await provider.createPayment(input('late_confirmation'));
    expect((await provider.verifyPayment(providerRef)).status).toBe('pending');
    provider.confirmLate(providerRef);
    expect((await provider.verifyPayment(providerRef)).status).toBe('confirmed');
  });

  it('confirms after the configured delay', async () => {
    let now = 1_000;
    const provider = new MockPaymentProvider({ now: () => now, delayMs: 5_000 });
    const { providerRef } = await provider.createPayment(input('delay'));
    expect((await provider.verifyPayment(providerRef)).status).toBe('pending');
    now += 5_000;
    expect((await provider.verifyPayment(providerRef)).status).toBe('confirmed');
  });

  it('rejects unknown references', async () => {
    await expect(new MockPaymentProvider().verifyPayment('nope')).rejects.toThrow(
      UnknownPaymentError,
    );
  });
});
