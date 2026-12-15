import {
  apiError,
  createPaymentInputSchema,
  createPaymentOutputSchema,
  normalizeCameroonMobile,
  parseReferralCode,
  paymentStatusOutputSchema,
  phoneIdentity,
  type PaymentStatus,
  type PlanCode,
} from '@pronostics/shared';
import { z } from 'zod';

/**
 * Payment routes of the BFF (§8.1), framework-free for unit tests.
 * The phone number is normalized, hashed (ADR-04) and only forwarded to the provider through the
 * Edge Function; it never appears in the database, rate-limit keys, logs or responses (INV-03).
 * The amount is never taken from the client: fn_create_payment reads it from `plans` (INV-05).
 */
export interface PaymentDeps {
  pepper: string;
  /** rate_limit_hit: true while within the limit. */
  rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
  createOrder(
    phoneHashHex: string,
    plan: PlanCode,
    refCode: string | null,
  ): Promise<{ orderId: string; amountXaf: number }>;
  requestProvider(input: {
    orderId: string;
    amountXaf: number;
    phone: string;
    returnUrl: string;
  }): Promise<{ paymentUrl: string }>;
  paymentStatus(orderId: string): Promise<PaymentStatus | null>;
  /**
   * Asks the provider again for a pending order (Edge Function payment-verify). Fapshi does not
   * retry webhooks: the status poll is what settles a payment whose webhook was lost.
   */
  verifyPayment(orderId: string): Promise<void>;
  /** fn_claim_payment_session: opens the device session once per confirmed order (§7.6). */
  claimSession(
    orderId: string,
    label: string,
  ): Promise<{
    result: 'created' | 'already_claimed' | 'not_confirmed' | 'unknown_order';
    sessionId: string | null;
  }>;
  returnUrl(orderId: string): string;
}

export interface Result {
  status: number;
  body: unknown;
}

const NO_STORE = 'private, no-store';
export const PAYMENT_HEADERS = { 'cache-control': NO_STORE };

function fail(status: number, code: string): Result {
  return { status, body: apiError(code, 'Request failed') };
}

export async function handleCreatePayment(
  deps: PaymentDeps,
  raw: unknown,
  ip: string | null,
  /** Code of the `ref` cookie set by /c/{code} (M5); a promo code typed in the form wins. */
  cookieRef: string | null = null,
): Promise<Result> {
  const input = createPaymentInputSchema.safeParse(raw);
  if (!input.success) return fail(400, 'invalid_request');
  const phone = normalizeCameroonMobile(input.data.phone);
  if (!phone) return fail(400, 'invalid_phone');

  const phoneHash = await phoneIdentity(phone, deps.pepper);
  if (!(await deps.rateLimit(`pay:ip:${ip ?? 'unknown'}`, 5, 60))) return fail(429, 'rate_limited');
  if (!(await deps.rateLimit(`pay:phone:${phoneHash}`, 3, 60))) return fail(429, 'rate_limited');

  let order: { orderId: string; amountXaf: number };
  try {
    order = await deps.createOrder(
      phoneHash,
      input.data.plan,
      input.data.promoCode?.toUpperCase() ?? parseReferralCode(cookieRef),
    );
  } catch {
    return fail(422, 'plan_unavailable');
  }

  try {
    const { paymentUrl } = await deps.requestProvider({
      orderId: order.orderId,
      amountXaf: order.amountXaf,
      phone,
      returnUrl: deps.returnUrl(order.orderId),
    });
    return {
      status: 200,
      body: createPaymentOutputSchema.parse({ orderId: order.orderId, paymentUrl }),
    };
  } catch {
    return fail(502, 'provider_unavailable');
  }
}

const orderIdSchema = z.uuid();
export const VERIFY_EVERY_SECONDS = 15;

export async function handlePaymentStatus(
  deps: PaymentDeps,
  orderId: string,
  ip: string | null,
  deviceLabel = 'Web',
): Promise<Result & { sessionId?: string }> {
  if (!orderIdSchema.safeParse(orderId).success) return fail(400, 'invalid_request');
  if (!(await deps.rateLimit(`status:ip:${ip ?? 'unknown'}`, 30, 60)))
    return fail(429, 'rate_limited');
  let status = await deps.paymentStatus(orderId);
  if (!status) return fail(404, 'not_found');
  // At most one provider check per order every 15 s (Fapshi: 6 status reads per minute).
  if (
    status === 'pending' &&
    (await deps.rateLimit(`verify:${orderId}`, 1, VERIFY_EVERY_SECONDS))
  ) {
    try {
      await deps.verifyPayment(orderId);
      status = (await deps.paymentStatus(orderId)) ?? status;
    } catch {
      // Provider unreachable: keep answering pending, the next poll tries again.
    }
  }
  if (status !== 'confirmed')
    return { status: 200, body: paymentStatusOutputSchema.parse({ status }) };

  const claim = await deps.claimSession(orderId, deviceLabel);
  if (claim.result === 'created' && claim.sessionId) {
    return {
      status: 200,
      body: paymentStatusOutputSchema.parse({ status, access: 'granted' }),
      sessionId: claim.sessionId,
    };
  }
  return { status: 200, body: paymentStatusOutputSchema.parse({ status, access: 'claimed' }) };
}
