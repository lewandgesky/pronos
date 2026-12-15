import type { CollectProvider } from './fapshi.ts';
import { errorResponse, isServiceCaller, UUID, type FunctionResponse } from './payment-settle.ts';

/**
 * Edge Function payment-create: the BFF (POST /api/payments) has created a pending order in the
 * database; this function asks Fapshi to push the Mobile Money prompt to the payer's phone
 * (direct pay), then stores the Fapshi transaction id on the order. There is no provider page:
 * the payer goes straight to our return page, which polls the status while they approve on their
 * phone. The phone number transits to Fapshi and is never stored or returned (INV-03).
 */
export interface CreateDeps {
  /** SUPABASE_SERVICE_ROLE_KEY: only the BFF server may call this function (ADR-02). */
  serviceKey: string;
  provider: CollectProvider;
  attachProviderRef(orderId: string, providerRef: string): Promise<void>;
}

/** Cameroon mobile numbers only (decision M3): +237 6XXXXXXXX. */
const CAMEROON_MOBILE = /^\+2376\d{8}$/;
const ALLOWED_KEYS = ['orderId', 'amountXaf', 'phone', 'returnUrl'];

interface CreateInput {
  orderId: string;
  amountXaf: number;
  phone: string;
  returnUrl: string;
}

function parseInput(raw: unknown): CreateInput | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Object.keys(record).every((k) => ALLOWED_KEYS.includes(k))) return null;
  const { orderId, amountXaf, phone, returnUrl } = record;
  if (typeof orderId !== 'string' || !UUID.test(orderId)) return null;
  if (typeof amountXaf !== 'number' || !Number.isSafeInteger(amountXaf) || amountXaf <= 0)
    return null;
  if (typeof phone !== 'string' || !CAMEROON_MOBILE.test(phone)) return null;
  if (typeof returnUrl !== 'string') return null;
  try {
    const url = new URL(returnUrl);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
      return null;
  } catch {
    return null;
  }
  return { orderId, amountXaf, phone, returnUrl };
}

export async function handlePaymentCreate(
  deps: CreateDeps,
  request: { body: string; authorization: string | null },
): Promise<FunctionResponse> {
  if (!isServiceCaller(request.authorization, deps.serviceKey)) {
    return errorResponse(401, 'unauthorized');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(request.body);
  } catch {
    return errorResponse(400, 'invalid_request');
  }
  const input = parseInput(raw);
  if (!input) return errorResponse(400, 'invalid_request');

  let transId: string;
  try {
    ({ transId } = await deps.provider.directPay({
      orderId: input.orderId,
      amountXaf: input.amountXaf,
      phone: input.phone,
    }));
  } catch {
    return errorResponse(502, 'provider_unavailable');
  }
  try {
    await deps.attachProviderRef(input.orderId, transId);
  } catch {
    // The prompt is already on the phone: Fapshi carries our order id (externalId), so the
    // webhook or the status poll still settles the order. Answer as a success.
  }
  // `paymentUrl` keeps the §8.1 contract: with direct pay it is our own waiting page.
  return { status: 200, body: { paymentUrl: input.returnUrl } };
}
