/**
 * Fapshi collection provider (decision 2026-12-15, replaces MoneyFusion and the fixed-IP relay).
 * Built from the official docs only (docs.fapshi.com, read on 2026-12-15): base URLs, `apiuser` and
 * `apikey` headers, POST /direct-pay, GET /payment-status/{transId}. Framework-free (Deno + Vitest),
 * no zod in Edge Functions: responses are parsed by hand and anything unexpected throws.
 *
 * - Direct pay pushes a Mobile Money prompt to the payer's phone (MTN or Orange, Cameroon). It is
 *   disabled by default in live and must be enabled by Fapshi (runbook docs/runbooks/fapshi.md).
 * - The API has no idempotency: one call = one prompt. The order id is sent as `externalId` so a
 *   transaction can always be matched to its order.
 * - `amount` is what the payer paid; `revenue` is what we receive after the 3 % fee.
 */
export type FapshiStatus = 'CREATED' | 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'EXPIRED';

export interface ProviderTransaction {
  transId: string;
  status: FapshiStatus;
  /** Amount paid, integer XAF (INV-05 compares it with the order). */
  amountXaf: number;
  /** Amount received after fees, integer XAF (creator commissions use it, decision 2026-12-15). */
  netXaf: number;
  /** Our order id, sent at creation. */
  externalId: string | null;
}

export interface DirectPayInput {
  orderId: string;
  amountXaf: number;
  /** E.164, Cameroon mobile (+2376XXXXXXXX). Sent to Fapshi only, never stored (INV-03). */
  phone: string;
}

export interface CollectProvider {
  directPay(input: DirectPayInput): Promise<{ transId: string }>;
  status(transId: string): Promise<ProviderTransaction>;
}

export const FAPSHI_BASE_URLS = {
  sandbox: 'https://sandbox.fapshi.com',
  live: 'https://live.fapshi.com',
} as const;
export type FapshiEnvironment = keyof typeof FAPSHI_BASE_URLS;

const STATUSES: readonly FapshiStatus[] = ['CREATED', 'PENDING', 'SUCCESSFUL', 'FAILED', 'EXPIRED'];
/** Documented pattern of transId / externalId / userId: letters, digits, - and _. */
export const TRANS_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** +2376XXXXXXXX -> 6XXXXXXXX, the format shown in the docs ("67XXXXXXX"). */
export function toFapshiPhone(e164: string): string {
  const match = /^\+237(6\d{8})$/.exec(e164);
  if (!match?.[1]) throw new Error('Unsupported phone number');
  return match[1];
}

function isSafeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Parses a Transaction object (payment-status response, same shape as the webhook body). */
export function parseTransaction(raw: unknown): ProviderTransaction {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Fapshi: unexpected transaction');
  }
  const record = raw as Record<string, unknown>;
  const { transId, status, amount, revenue, externalId } = record;
  if (typeof transId !== 'string' || !TRANS_ID.test(transId)) throw new Error('Fapshi: transId');
  if (typeof status !== 'string' || !STATUSES.includes(status as FapshiStatus)) {
    throw new Error('Fapshi: status');
  }
  if (!isSafeAmount(amount)) throw new Error('Fapshi: amount');
  // `revenue` is documented on the Transaction schema; before payment it may be absent or 0.
  const net = revenue === undefined || revenue === null ? 0 : revenue;
  if (!isSafeAmount(net) || net > amount) throw new Error('Fapshi: revenue');
  return {
    transId,
    status: status as FapshiStatus,
    amountXaf: amount,
    netXaf: net,
    externalId: typeof externalId === 'string' && externalId.length > 0 ? externalId : null,
  };
}

export interface FapshiOptions {
  environment: FapshiEnvironment;
  apiUser: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class FapshiProvider implements CollectProvider {
  readonly #base: string;
  readonly #headers: Record<string, string>;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;

  constructor(options: FapshiOptions) {
    this.#base = FAPSHI_BASE_URLS[options.environment];
    this.#headers = { apiuser: options.apiUser, apikey: options.apiKey };
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#timeoutMs = options.timeoutMs ?? 15_000;
  }

  async directPay(input: DirectPayInput): Promise<{ transId: string }> {
    if (!Number.isSafeInteger(input.amountXaf) || input.amountXaf < 100) {
      // Documented minimum: 100 XAF, integer.
      throw new Error('Fapshi: amount below minimum');
    }
    const res = await this.#fetch(`${this.#base}/direct-pay`, {
      method: 'POST',
      headers: { ...this.#headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        amount: input.amountXaf,
        phone: toFapshiPhone(input.phone),
        externalId: input.orderId,
        userId: input.orderId,
      }),
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    // Never read the error body into logs: it may echo the request.
    if (!res.ok) throw new Error(`Fapshi direct-pay failed with HTTP ${String(res.status)}`);
    const body = (await res.json().catch(() => null)) as { transId?: unknown } | null;
    if (typeof body?.transId !== 'string' || !TRANS_ID.test(body.transId)) {
      throw new Error('Fapshi direct-pay: no transId');
    }
    return { transId: body.transId };
  }

  async status(transId: string): Promise<ProviderTransaction> {
    if (!TRANS_ID.test(transId)) throw new Error('Fapshi: invalid transId');
    // GET without a body (the API rejects GET requests that carry one).
    const res = await this.#fetch(`${this.#base}/payment-status/${encodeURIComponent(transId)}`, {
      method: 'GET',
      headers: this.#headers,
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    if (!res.ok) throw new Error(`Fapshi payment-status failed with HTTP ${String(res.status)}`);
    const tx = parseTransaction(await res.json().catch(() => null));
    if (tx.transId !== transId) throw new Error('Fapshi: transId mismatch');
    return tx;
  }
}

/**
 * Mock for CI and local stacks (PAYMENT_PROVIDER=mock). It mirrors the documented sandbox test
 * numbers: 670000001, 670000003, 650000001, 690000001, 690000003, 656000001 fail, any other
 * number succeeds at once. Fee: 3 %, as documented (600 -> 582).
 */
const MOCK_FAILING = new Set([
  '670000001',
  '670000003',
  '650000001',
  '690000001',
  '690000003',
  '656000001',
]);

export function feeNet(amountXaf: number): number {
  return amountXaf - Math.round((amountXaf * 3) / 100);
}

/**
 * Stateless (each Edge Function runs in its own isolate): the outcome, amount and order id are
 * encoded in the transaction id, e.g. mock_ok_600_<order uuid>.
 */
const MOCK_TRANS_ID = /^mock_(ok|ko)_(\d{1,9})_([0-9a-f-]{36})$/;

export class MockCollectProvider implements CollectProvider {
  directPay(input: DirectPayInput): Promise<{ transId: string }> {
    const phone = toFapshiPhone(input.phone);
    const outcome = MOCK_FAILING.has(phone) ? 'ko' : 'ok';
    return Promise.resolve({
      transId: `mock_${outcome}_${String(input.amountXaf)}_${input.orderId}`,
    });
  }

  status(transId: string): Promise<ProviderTransaction> {
    const match = MOCK_TRANS_ID.exec(transId);
    if (!match?.[1] || !match[2] || !match[3])
      return Promise.reject(new Error('Fapshi: not found'));
    const ok = match[1] === 'ok';
    const amount = Number(match[2]);
    return Promise.resolve({
      transId,
      status: ok ? 'SUCCESSFUL' : 'FAILED',
      amountXaf: amount,
      netXaf: ok ? feeNet(amount) : 0,
      externalId: match[3],
    });
  }
}
