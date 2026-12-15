import { TRANS_ID, type CollectProvider } from './fapshi.ts';
import {
  constantTimeEqual,
  errorResponse,
  settlePayment,
  type FunctionResponse,
  type SettleDb,
} from './payment-settle.ts';

/**
 * Edge Function payment-webhook (§8.2), called by Fapshi when a transaction becomes SUCCESSFUL,
 * FAILED or EXPIRED. Authentication: the static `x-wh-secret` header set on the Fapshi dashboard
 * (compared in constant time). The body is used only for its `transId`: the status is always read
 * again from Fapshi before anything changes (INV-05). Only { transId, status } is stored: the
 * Fapshi payload also carries the payer's name and e-mail, which we do not keep (INV-03).
 * Fapshi does not retry webhooks: a lost one is caught by the status poll (payment-verify).
 */
export const PROVIDER = 'fapshi';

export interface WebhookDb extends SettleDb {
  /** Inserts into webhook_events; true when the dedupe key is new. */
  recordEvent(
    provider: string,
    dedupeKey: string,
    payload: { transId: string; status: string },
  ): Promise<boolean>;
  markEvent(provider: string, dedupeKey: string, error: string | null): Promise<void>;
}

export interface WebhookDeps {
  secret: string;
  provider: CollectProvider;
  db: WebhookDb;
}

const OK_RESULTS = ['confirmed', 'already_processed', 'failed', 'pending'];

export async function handlePaymentWebhook(
  deps: WebhookDeps,
  request: { body: string; secretHeader: string | null },
): Promise<FunctionResponse> {
  if (!constantTimeEqual(request.secretHeader ?? '', deps.secret)) {
    return errorResponse(401, 'unauthorized');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(request.body);
  } catch {
    return errorResponse(400, 'invalid_request');
  }
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const transId = record['transId'];
  if (typeof transId !== 'string' || !TRANS_ID.test(transId)) {
    return errorResponse(400, 'invalid_request');
  }
  const claimed = typeof record['status'] === 'string' ? record['status'].slice(0, 20) : 'unknown';
  const dedupeKey = `${transId}:${claimed}`;

  try {
    await deps.db.recordEvent(PROVIDER, dedupeKey, { transId, status: claimed });
    const result = await settlePayment(deps.provider, deps.db, transId);
    await deps.db.markEvent(PROVIDER, dedupeKey, OK_RESULTS.includes(result) ? null : result);
    return { status: 200, body: { result } };
  } catch {
    return errorResponse(500, 'internal_error');
  }
}
