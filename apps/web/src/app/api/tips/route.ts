import { getLocale } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { handleTipsRequest } from '../../../server/content/handlers.ts';

/**
 * GET /api/tips?section= (§8.1). Free sections: published tips. VIP sections: 402
 * { locked, plans } without any content until sessions exist (M4). Rate limit arrives with
 * sessions (60/min per session).
 */
export async function GET(request: Request): Promise<Response> {
  const res = await handleTipsRequest(
    getContentRepository(),
    new URL(request.url),
    await getLocale(),
  );
  return Response.json(res.body, { status: res.status, headers: res.headers });
}
