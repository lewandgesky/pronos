import { getLocale } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { handleSectionsRequest } from '../../../server/content/handlers.ts';

/** GET /api/sections (§8.1): active sections, i18n titles, lock flag. Cache 60 s. */
export async function GET(): Promise<Response> {
  const res = await handleSectionsRequest(getContentRepository(), await getLocale());
  return Response.json(res.body, { status: res.status, headers: res.headers });
}
