import { json, readJson, rejectCrossOrigin, unavailable } from '../../../../server/http.ts';
import { handlePushUnsubscribe } from '../../../../server/push/handlers.ts';
import { getSubscribeDeps } from '../../../../server/push/index.ts';
import { getViewer } from '../../../../server/session/index.ts';

/** POST /api/push/unsubscribe (M7): { endpoint } -> 204. */
export async function POST(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request);
  if (crossOrigin) return crossOrigin;
  const deps = getSubscribeDeps();
  if (!deps) return unavailable('push_unavailable');
  const parsed = await readJson(request);
  if ('error' in parsed) return parsed.error;
  const res = await handlePushUnsubscribe(deps, await getViewer(), parsed.body);
  return json(res.body, res.status);
}
