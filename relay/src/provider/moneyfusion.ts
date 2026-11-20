import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentProvider,
  VerifyPaymentResult,
} from '@pronostics/shared';
import { z } from 'zod';

/**
 * MoneyFusion (FusionPay) implementation, from the official docs (docs.moneyfusion.net, "Web API",
 * read on 2026-11-20). Field names are the documented ones. Every point the docs do NOT state is
 * marked TODO(doc) and listed in docs/OPEN_QUESTIONS.md; nothing is guessed silently (§9, §15.2).
 *
 * - Create: POST to the per-application "API link" from the dashboard (secret, MONEYFUSION_API_URL).
 *   Only registered server IPs may call it: the relay runs on a VPS with a fixed IP.
 * - Status: GET https://pay.moneyfusion.net/paiementNotif/{token}.
 */
export interface MoneyFusionOptions {
  apiUrl: string;
  statusUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const createResponseSchema = z.object({
  statut: z.boolean(),
  token: z.string().min(1).optional(),
  url: z.url().optional(),
  message: z.string().optional(),
});

const statusResponseSchema = z.object({
  statut: z.boolean(),
  data: z.object({
    tokenPay: z.string(),
    statut: z.enum(['paid', 'pending', 'failure', 'no paid']),
    // TODO(doc): the docs do not say whether `Montant` includes `frais` (fees) or not. INV-05
    // compares it with the plan price; to be confirmed with MoneyFusion before production.
    Montant: z.number(),
  }),
});

const STATUS_MAP = {
  paid: 'confirmed',
  pending: 'pending',
  failure: 'failed',
  'no paid': 'failed',
} as const;

/** Cameroon only (decision M3): +237 6XXXXXXXX -> 6XXXXXXXX. */
export function toNationalNumber(e164: string): string {
  const match = /^\+237(6\d{8})$/.exec(e164);
  if (!match?.[1]) throw new Error('Unsupported phone number');
  // TODO(doc): the docs show `numeroSend` as "01010101" (no country code) and do not specify the
  // expected format for Cameroon. National 9-digit format assumed; confirm with MoneyFusion.
  return match[1];
}

export class MoneyFusionProvider implements PaymentProvider {
  readonly #options: Required<MoneyFusionOptions>;

  constructor(options: MoneyFusionOptions) {
    this.#options = { fetch: globalThis.fetch, timeoutMs: 15_000, ...options };
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const body = {
      totalPrice: input.amountXaf,
      // TODO(doc): `article` is documented as "list of items with their prices" ({ name: price }).
      article: [{ abonnement: input.amountXaf }],
      numeroSend: toNationalNumber(input.phone),
      // TODO(doc): `nomclient` is required but we collect no name (phone = identity, §1).
      nomclient: 'Abonne',
      personal_Info: [{ orderId: input.orderId }],
      return_url: input.returnUrl,
      webhook_url: input.webhookUrl,
    };
    // TODO(doc): no authentication header is documented (the secret is the API link itself + IP
    // allow-listing); no currency field either (XAF assumed from the account).
    const res = await this.#options.fetch(this.#options.apiUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.#options.timeoutMs),
    });
    if (!res.ok) throw new Error(`MoneyFusion create failed with HTTP ${String(res.status)}`);
    const parsed = createResponseSchema.parse(await res.json());
    if (!parsed.statut || !parsed.token || !parsed.url)
      throw new Error('MoneyFusion refused the payment');
    return { providerRef: parsed.token, paymentUrl: parsed.url };
  }

  async verifyPayment(providerRef: string): Promise<VerifyPaymentResult> {
    const res = await this.#options.fetch(
      `${this.#options.statusUrl}/${encodeURIComponent(providerRef)}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(this.#options.timeoutMs),
      },
    );
    if (!res.ok) throw new Error(`MoneyFusion status failed with HTTP ${String(res.status)}`);
    const parsed = statusResponseSchema.parse(await res.json());
    if (!parsed.statut || parsed.data.tokenPay !== providerRef)
      throw new Error('MoneyFusion status mismatch');
    return { status: STATUS_MAP[parsed.data.statut], amountXaf: parsed.data.Montant };
  }
}
