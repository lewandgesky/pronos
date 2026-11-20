import { verifyRequest } from './relay-signature.ts';

/**
 * Edge Function payment-webhook (§8.2), framework-free so it runs in Deno and in Vitest.
 * Input: a signed event from the relay, WITHOUT phone number: { eventId, orderId, providerRef,
 * status, amountXaf }. The relay has already re-verified the payment with the provider (§9).
 * Every event is stored (dedupe on eventId), then fn_confirm_payment / fn_fail_payment decide;
 * both are idempotent, so a replay always gets 200 and changes nothing (INV-04).
 */
export const PROVIDER = 'moneyfusion';

export interface RelayEvent {
  eventId: string;
  orderId: string;
  providerRef: string;
  status: 'confirmed' | 'failed' | 'pending';
  amountXaf: number;
}

export interface WebhookDb {
  /** Inserts into webhook_events; true when the dedupe key is new. */
  recordEvent(provider: string, dedupeKey: string, payload: RelayEvent): Promise<boolean>;
  confirm(orderId: string, providerRef: string, amountXaf: number): Promise<string>;
  fail(orderId: string, providerRef: string): Promise<string>;
  markEvent(provider: string, dedupeKey: string, error: string | null): Promise<void>;
}

export interface WebhookDeps {
  secret: string;
  db: WebhookDb;
  now?: () => number;
}

export interface WebhookResponse {
  status: number;
  body: { result: string } | { error: { code: string; message: string } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_KEYS = ['eventId', 'orderId', 'providerRef', 'status', 'amountXaf'];

/** Strict parsing (no zod in Edge Functions): exactly the expected keys, nothing else (INV-03). */
export function parseRelayEvent(raw: unknown): RelayEvent | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== ALLOWED_KEYS.length || !keys.every((k) => ALLOWED_KEYS.includes(k)))
    return null;
  const { eventId, orderId, providerRef, status, amountXaf } = record;
  if (typeof eventId !== 'string' || eventId.length < 1 || eventId.length > 200) return null;
  if (typeof orderId !== 'string' || !UUID.test(orderId)) return null;
  if (typeof providerRef !== 'string' || providerRef.length < 1 || providerRef.length > 200)
    return null;
  if (status !== 'confirmed' && status !== 'failed' && status !== 'pending') return null;
  if (typeof amountXaf !== 'number' || !Number.isSafeInteger(amountXaf) || amountXaf < 0)
    return null;
  return { eventId, orderId, providerRef, status, amountXaf };
}

function error(status: number, code: string): WebhookResponse {
  return { status, body: { error: { code, message: 'Request failed' } } };
}

export async function handlePaymentWebhook(
  deps: WebhookDeps,
  request: { body: string; headers: Partial<Record<string, string | null | undefined>> },
): Promise<WebhookResponse> {
  const nowSeconds = Math.floor(deps.now?.() ?? Date.now() / 1000);
  const verified = await verifyRequest(deps.secret, request.body, request.headers, nowSeconds);
  if (!verified.ok) return error(401, 'unauthorized');

  let raw: unknown;
  try {
    raw = JSON.parse(request.body);
  } catch {
    return error(400, 'invalid_request');
  }
  const event = parseRelayEvent(raw);
  if (!event) return error(400, 'invalid_request');

  try {
    await deps.db.recordEvent(PROVIDER, event.eventId, event);
    let result: string;
    if (event.status === 'confirmed') {
      result = await deps.db.confirm(event.orderId, event.providerRef, event.amountXaf);
    } else if (event.status === 'failed') {
      result = await deps.db.fail(event.orderId, event.providerRef);
    } else {
      result = 'pending';
    }
    const ok = ['confirmed', 'already_processed', 'failed', 'pending'].includes(result);
    await deps.db.markEvent(PROVIDER, event.eventId, ok ? null : result);
    return { status: 200, body: { result } };
  } catch {
    // The relay retries (1 min, 5 min, 30 min, 2 h); processing is idempotent.
    return error(500, 'internal_error');
  }
}
