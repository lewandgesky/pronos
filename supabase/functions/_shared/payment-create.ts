import { signRequest } from './relay-signature.ts';

/**
 * Edge Function payment-create: the BFF (POST /api/payments) has created a pending order in the
 * database; this function asks the relay (fixed IP, holds the MoneyFusion link) to create the
 * provider payment, then stores the provider reference on the order. The phone number transits
 * to the provider and is never stored or returned (INV-03).
 */
export interface CreateDeps {
  /** SUPABASE_SERVICE_ROLE_KEY: only the BFF server may call this function (ADR-02). */
  serviceKey: string;
  relaySecret: string;
  relayUrl: string;
  fetch: typeof fetch;
  attachProviderRef(orderId: string, providerRef: string): Promise<void>;
}

export interface CreateResponse {
  status: number;
  body: { paymentUrl: string } | { error: { code: string; message: string } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Cameroon mobile numbers only (decision M3): +237 6XXXXXXXX. */
const CAMEROON_MOBILE = /^\+2376\d{8}$/;

function error(status: number, code: string): CreateResponse {
  return { status, body: { error: { code, message: 'Request failed' } } };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

interface CreateInput {
  orderId: string;
  amountXaf: number;
  phone: string;
  returnUrl: string;
}

function parseInput(raw: unknown): CreateInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { orderId, amountXaf, phone, returnUrl } = raw as Record<string, unknown>;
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
): Promise<CreateResponse> {
  const token = request.authorization?.startsWith('Bearer ') ? request.authorization.slice(7) : '';
  if (!token || !constantTimeEqual(token, deps.serviceKey)) return error(401, 'unauthorized');

  let raw: unknown;
  try {
    raw = JSON.parse(request.body);
  } catch {
    return error(400, 'invalid_request');
  }
  const input = parseInput(raw);
  if (!input) return error(400, 'invalid_request');

  const body = JSON.stringify(input);
  let relay: Response;
  try {
    relay = await deps.fetch(`${deps.relayUrl}/payments`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(await signRequest(deps.relaySecret, body)),
      },
      body,
    });
  } catch {
    return error(502, 'provider_unavailable');
  }
  if (!relay.ok) return error(502, 'provider_unavailable');

  const result = (await relay.json().catch(() => null)) as {
    providerRef?: unknown;
    paymentUrl?: unknown;
  } | null;
  if (typeof result?.providerRef !== 'string' || typeof result.paymentUrl !== 'string') {
    return error(502, 'provider_unavailable');
  }
  try {
    await deps.attachProviderRef(input.orderId, result.providerRef);
  } catch {
    return error(500, 'internal_error');
  }
  return { status: 200, body: { paymentUrl: result.paymentUrl } };
}
