import { getLocale } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { handleSectionsRequest } from '../../../server/content/handlers.ts';
import { getViewer } from '../../../server/session/index.ts';

/** GET /api/sections (§8.1): active sections, i18n titles, lock flag for this reader. */
export async function GET(): Promise<Response> {
  const res = await handleSectionsRequest(
    getContentRepository(),
    await getLocale(),
    await getViewer(),
  );
  return Response.json(res.body, { status: res.status, headers: res.headers });
}
