import { apiError, REFERRAL_COOKIE } from '@pronostics/shared';
import { cookies } from 'next/headers';
import { handleCreatePayment, PAYMENT_HEADERS } from '../../../server/payments/handlers.ts';
import { clientIp, getPaymentDeps } from '../../../server/payments/index.ts';

const MAX_BODY = 16 * 1024;

/**
 * POST /api/payments (§8.1): { phone, plan, promoCode? } -> { orderId, paymentUrl }.
 * Same-origin only (§10 CSRF; the custom header requirement arrives with M8 hardening).
 */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json(apiError('forbidden', 'Forbidden'), {
      status: 403,
      headers: PAYMENT_HEADERS,
    });
  }
  const deps = getPaymentDeps();
  if (!deps) {
    return Response.json(apiError('payments_unavailable', 'Unavailable'), {
      status: 503,
      headers: PAYMENT_HEADERS,
    });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) {
    return Response.json(apiError('payload_too_large', 'Too large'), {
      status: 413,
      headers: PAYMENT_HEADERS,
    });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json(apiError('invalid_request', 'Invalid request'), {
      status: 400,
      headers: PAYMENT_HEADERS,
    });
  }
  const cookieRef = (await cookies()).get(REFERRAL_COOKIE)?.value ?? null;
  const res = await handleCreatePayment(deps, body, await clientIp(), cookieRef);
  return Response.json(res.body, { status: res.status, headers: PAYMENT_HEADERS });
}
