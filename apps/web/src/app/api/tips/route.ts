import { getLocale } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { handleTipsRequest } from '../../../server/content/handlers.ts';
import { getViewer, slideSession } from '../../../server/session/index.ts';

/**
 * GET /api/tips?section= (§8.1). Free sections: published tips. VIP sections: content only for an
 * active session checked in the database (INV-15), with the watermark; otherwise 402 / 401 / 403
 * without any content (T-04). VIP answers are never cacheable (T-19).
 */
export async function GET(request: Request): Promise<Response> {
  const viewer = await getViewer();
  const res = await handleTipsRequest(
    getContentRepository(),
    new URL(request.url),
    await getLocale(),
    viewer,
  );
  await slideSession(viewer);
  return Response.json(res.body, { status: res.status, headers: res.headers });
}
