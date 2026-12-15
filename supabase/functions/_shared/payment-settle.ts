import type { CollectProvider } from './fapshi.ts';

/**
 * One way to settle a payment, used by the webhook and by the status-poll verification: the
 * provider is always asked again (the webhook body is never trusted, INV-05), then the database
 * decides. fn_confirm_payment and fn_fail_payment are idempotent (INV-04), so settling the same
 * transaction twice, from the webhook and from a poll, changes nothing the second time.
 */
export interface SettleDb {
  confirm(orderId: string, transId: string, amountXaf: number, netXaf: number): Promise<string>;
  fail(orderId: string, transId: string): Promise<string>;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** confirmed | already_processed | failed | pending | unknown_order | reference_mismatch, or another
 * code returned by the database (amount_mismatch, invalid_state...). */
export type SettleResult = string;

export async function settlePayment(
  provider: CollectProvider,
  db: SettleDb,
  transId: string,
  /** When known (status poll), the order the transaction must belong to. */
  expectedOrderId: string | null = null,
): Promise<SettleResult> {
  const tx = await provider.status(transId);
  if (!tx.externalId || !UUID.test(tx.externalId)) return 'unknown_order';
  if (expectedOrderId !== null && tx.externalId.toLowerCase() !== expectedOrderId.toLowerCase()) {
    return 'reference_mismatch';
  }
  switch (tx.status) {
    case 'SUCCESSFUL':
      return db.confirm(tx.externalId, tx.transId, tx.amountXaf, tx.netXaf);
    case 'FAILED':
    case 'EXPIRED':
      return db.fail(tx.externalId, tx.transId);
    default:
      return 'pending';
  }
}

/** Constant-time comparison of two secrets (same length required). */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface FunctionResponse {
  status: number;
  body: Record<string, unknown>;
}

export function errorResponse(status: number, code: string): FunctionResponse {
  return { status, body: { error: { code, message: 'Request failed' } } };
}

/** `Authorization: Bearer <service key>`: only the BFF server may call payment-create/verify. */
export function isServiceCaller(authorization: string | null, serviceKey: string): boolean {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
  return constantTimeEqual(token, serviceKey);
}
