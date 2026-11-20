import { apiError } from '@pronostics/shared';
import { headers } from 'next/headers';
import { handlePaymentStatus, PAYMENT_HEADERS } from '../../../../../server/payments/handlers.ts';
import { clientIp, getPaymentDeps } from '../../../../../server/payments/index.ts';
import { deviceLabel } from '../../../../../server/session/handlers.ts';
import { setSessionCookie } from '../../../../../server/session/index.ts';

/**
 * GET /api/payments/{id}/status (§8.1): the order id is the secret (random UUID). The first poll
 * after confirmation opens the device session and sets the cookie (§7.6); later polls of the
 * same order do not (account recovery instead).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const deps = getPaymentDeps();
  if (!deps) {
    return Response.json(apiError('payments_unavailable', 'Unavailable'), {
      status: 503,
      headers: PAYMENT_HEADERS,
    });
  }
  const { id } = await context.params;
  const label = deviceLabel((await headers()).get('user-agent'));
  const res = await handlePaymentStatus(deps, id, await clientIp(), label);
  if (res.sessionId) await setSessionCookie(res.sessionId);
  return Response.json(res.body, { status: res.status, headers: PAYMENT_HEADERS });
}
