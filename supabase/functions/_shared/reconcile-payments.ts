import type { CollectProvider } from './fapshi.ts';
import {
  constantTimeEqual,
  errorResponse,
  settlePayment,
  type FunctionResponse,
  type SettleDb,
} from './payment-settle.ts';

/**
 * Edge Function reconcile-payments (§7.7, M8): called every hour by pg_cron (pg_net) with a
 * dedicated secret. For each pending or recently expired order whose Fapshi transaction is known,
 * it asks Fapshi again and settles the order (Fapshi never retries a lost webhook, Q-44).
 * Sequential on purpose: Fapshi allows 6 status reads per minute per transaction and the batch
 * is small. Answers counts only (no order id, no phone: INV-03).
 */
export interface ReconcileDb extends SettleDb {
  candidates(limit: number): Promise<{ orderId: string; transId: string }[]>;
}

export interface ReconcileDeps {
  /** RECONCILE_SECRET, 32 characters or more, also stored in Vault for the cron call. */
  secret: string;
  provider: CollectProvider;
  db: ReconcileDb;
  batchSize?: number;
}

export async function handleReconcilePayments(
  deps: ReconcileDeps,
  request: { authorization: string | null },
): Promise<FunctionResponse> {
  const token = request.authorization?.startsWith('Bearer ') ? request.authorization.slice(7) : '';
  if (deps.secret.length < 32 || !constantTimeEqual(token, deps.secret)) {
    return errorResponse(401, 'unauthorized');
  }
  let candidates: { orderId: string; transId: string }[];
  try {
    candidates = await deps.db.candidates(deps.batchSize ?? 50);
  } catch {
    return errorResponse(503, 'database_unavailable');
  }
  const counts: Record<string, number> = {};
  for (const { orderId, transId } of candidates) {
    let result: string;
    try {
      result = await settlePayment(deps.provider, deps.db, transId, orderId);
    } catch {
      result = 'provider_unavailable';
    }
    counts[result] = (counts[result] ?? 0) + 1;
  }
  return { status: 200, body: { checked: candidates.length, results: counts } };
}
