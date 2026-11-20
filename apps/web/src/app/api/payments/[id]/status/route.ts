import { apiError } from '@pronostics/shared';
import { handlePaymentStatus, PAYMENT_HEADERS } from '../../../../../server/payments/handlers.ts';
import { clientIp, getPaymentDeps } from '../../../../../server/payments/index.ts';

/**
 * GET /api/payments/{id}/status (§8.1): the order id is the secret (random UUID).
 * Session creation on the first unclaimed confirmation arrives in M4.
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
  const res = await handlePaymentStatus(deps, id, await clientIp());
  return Response.json(res.body, { status: res.status, headers: PAYMENT_HEADERS });
}
