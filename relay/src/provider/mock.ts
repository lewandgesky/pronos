import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentProvider,
  VerifyPaymentResult,
} from '@pronostics/shared';

/**
 * §9: scenarios the simulator must cover. Chosen per payment via `metadata.mockScenario`.
 * - success: confirmed with the expected amount
 * - failure: provider reports a failure
 * - replay: confirmed, and the provider sends the webhook 10 times (INV-04)
 * - wrong_amount: confirmed, but with a different amount (INV-05)
 * - late_confirmation: stays pending until `confirmLate()` is called (expired -> confirmed path)
 * - delay: pending for `delayMs`, then confirmed
 */
export const MOCK_SCENARIOS = [
  'success',
  'failure',
  'replay',
  'wrong_amount',
  'late_confirmation',
  'delay',
] as const;
export type MockScenario = (typeof MOCK_SCENARIOS)[number];

interface MockPayment {
  orderId: string;
  amountXaf: number;
  scenario: MockScenario;
  createdAtMs: number;
  lateConfirmed: boolean;
}

export interface MockPaymentProviderOptions {
  /** Injectable clock for tests. */
  now?: () => number;
  delayMs?: number;
  paymentBaseUrl?: string;
}

export class UnknownPaymentError extends Error {
  constructor() {
    super('Unknown provider reference');
    this.name = 'UnknownPaymentError';
  }
}

function isScenario(value: string | undefined): value is MockScenario {
  return (MOCK_SCENARIOS as readonly string[]).includes(value ?? '');
}

export class MockPaymentProvider implements PaymentProvider {
  readonly #payments = new Map<string, MockPayment>();
  readonly #now: () => number;
  readonly #delayMs: number;
  readonly #paymentBaseUrl: string;

  constructor(options: MockPaymentProviderOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#delayMs = options.delayMs ?? 5_000;
    this.#paymentBaseUrl = options.paymentBaseUrl ?? 'http://localhost:8080/mock/pay';
  }

  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const requested = input.metadata['mockScenario'];
    const scenario: MockScenario = isScenario(requested) ? requested : 'success';
    const providerRef = `mock_${input.orderId}`;
    // Idempotent on orderId: creating twice returns the same reference and keeps the first scenario.
    if (!this.#payments.has(providerRef)) {
      this.#payments.set(providerRef, {
        orderId: input.orderId,
        amountXaf: input.amountXaf,
        scenario,
        createdAtMs: this.#now(),
        lateConfirmed: false,
      });
    }
    const url = new URL(this.#paymentBaseUrl);
    url.searchParams.set('ref', providerRef);
    url.searchParams.set('return', input.returnUrl);
    return Promise.resolve({ providerRef, paymentUrl: url.toString() });
  }

  verifyPayment(providerRef: string): Promise<VerifyPaymentResult> {
    const payment = this.#payments.get(providerRef);
    if (!payment) return Promise.reject(new UnknownPaymentError());
    return Promise.resolve(this.#statusOf(payment));
  }

  /** Number of webhook deliveries the simulator will send for this payment. */
  webhookDeliveries(providerRef: string): number {
    return this.#get(providerRef).scenario === 'replay' ? 10 : 1;
  }

  /** Simulates the provider confirming a `late_confirmation` payment after our TTL expired it. */
  confirmLate(providerRef: string): void {
    this.#get(providerRef).lateConfirmed = true;
  }

  #get(providerRef: string): MockPayment {
    const payment = this.#payments.get(providerRef);
    if (!payment) throw new UnknownPaymentError();
    return payment;
  }

  #statusOf(payment: MockPayment): VerifyPaymentResult {
    const amountXaf = payment.amountXaf;
    switch (payment.scenario) {
      case 'success':
      case 'replay':
        return { status: 'confirmed', amountXaf };
      case 'failure':
        return { status: 'failed', amountXaf };
      case 'wrong_amount':
        return { status: 'confirmed', amountXaf: Math.max(1, amountXaf - 100) };
      case 'late_confirmation':
        return { status: payment.lateConfirmed ? 'confirmed' : 'pending', amountXaf };
      case 'delay': {
        const elapsed = this.#now() - payment.createdAtMs;
        return { status: elapsed >= this.#delayMs ? 'confirmed' : 'pending', amountXaf };
      }
    }
  }
}
