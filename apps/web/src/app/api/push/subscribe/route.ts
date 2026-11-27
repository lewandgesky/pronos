import { getLocale } from '../../../../i18n/server.ts';
import { json, readJson, rejectCrossOrigin, unavailable } from '../../../../server/http.ts';
import { handlePushSubscribe } from '../../../../server/push/handlers.ts';
import { getSubscribeDeps } from '../../../../server/push/index.ts';
import { getViewer } from '../../../../server/session/index.ts';

/** POST /api/push/subscribe (§8.1, M7): { subscription } -> 204, device session required. */
export async function POST(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request);
  if (crossOrigin) return crossOrigin;
  const deps = getSubscribeDeps();
  if (!deps) return unavailable('push_unavailable');
  const parsed = await readJson(request);
  if ('error' in parsed) return parsed.error;
  const res = await handlePushSubscribe(deps, await getViewer(), parsed.body, await getLocale());
  return json(res.body, res.status);
}
