import { json, unavailable } from '../../../../server/http.ts';
import { handlePushDispatch } from '../../../../server/push/handlers.ts';
import { getDispatchDeps } from '../../../../server/push/index.ts';

/** Sending may take a while for a large audience (pg_net waits up to 50 s). */
export const maxDuration = 60;

/**
 * POST /api/push/dispatch (M7): called every minute by pg_cron through pg_net with
 * `Authorization: Bearer PUSH_DISPATCH_SECRET`. Sends the due notifications.
 */
export async function POST(request: Request): Promise<Response> {
  const deps = getDispatchDeps();
  if (!deps) return unavailable('push_unavailable');
  const res = await handlePushDispatch(deps, request.headers.get('authorization'));
  return json(res.body, res.status);
}
