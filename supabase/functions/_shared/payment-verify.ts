import type { CollectProvider } from './fapshi.ts';
import {
  errorResponse,
  isServiceCaller,
  settlePayment,
  UUID,
  type FunctionResponse,
  type SettleDb,
} from './payment-settle.ts';

/**
 * Edge Function payment-verify: the BFF calls it while the return page polls a pending order
 * (throttled by the BFF to one call per order every 15 s; Fapshi allows 6 status reads per minute
 * per transaction). It asks Fapshi for the status and settles the order. This replaces webhook
 * retries, which Fapshi does not do.
 */
export interface VerifyDb extends SettleDb {
  /** payments.provider_ref of the order, or null when unknown / not attached yet. */
  providerRef(orderId: string): Promise<string | null>;
}

export interface VerifyDeps {
  serviceKey: string;
  provider: CollectProvider;
  db: VerifyDb;
}

export async function handlePaymentVerify(
  deps: VerifyDeps,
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
  const orderId =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)['orderId'] : null;
  if (typeof orderId !== 'string' || !UUID.test(orderId)) {
    return errorResponse(400, 'invalid_request');
  }

  try {
    const transId = await deps.db.providerRef(orderId);
    if (!transId) return { status: 200, body: { result: 'pending' } };
    const result = await settlePayment(deps.provider, deps.db, transId, orderId);
    return { status: 200, body: { result } };
  } catch {
    return errorResponse(502, 'provider_unavailable');
  }
}
