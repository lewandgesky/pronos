import {
  apiError,
  lockedResponseSchema,
  sectionsResponseSchema,
  tipsQuerySchema,
  tipsResponseSchema,
  type Locale,
} from '@pronostics/shared';
import { ANONYMOUS, getSectionContent, listSections, type Viewer } from './service.ts';
import type { ContentRepository } from './types.ts';

/**
 * Framework-free route logic, so it can be unit-tested without Next.js. Every body is validated
 * against its output schema before leaving the server (§8).
 */
export interface HandlerResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

const PUBLIC_60S = 'public, s-maxage=60, stale-while-revalidate=300';

export function lockedHttpStatus(viewer: Viewer): 401 | 402 | 403 {
  if (viewer.status === 'banned') return 403;
  if (viewer.status === 'invalid' || viewer.status === 'revoked' || viewer.status === 'unknown') {
    return 401;
  }
  return 402;
}
const NO_STORE = 'private, no-store';

export async function handleSectionsRequest(
  repo: ContentRepository,
  locale: Locale,
  viewer: Viewer = ANONYMOUS,
): Promise<HandlerResponse> {
  const sections = await listSections(repo, locale, viewer);
  return {
    status: 200,
    body: sectionsResponseSchema.parse({ sections }),
    // Personalised once sessions exist (M4): the lock flag depends on the viewer.
    headers: { 'cache-control': viewer.hasVipAccess ? NO_STORE : PUBLIC_60S, vary: 'Cookie' },
  };
}

export async function handleTipsRequest(
  repo: ContentRepository,
  url: URL,
  locale: Locale,
  viewer: Viewer = ANONYMOUS,
): Promise<HandlerResponse> {
  const query = tipsQuerySchema.safeParse({ section: url.searchParams.get('section') });
  if (!query.success) {
    return {
      status: 400,
      body: apiError('invalid_request', 'Invalid section'),
      headers: { 'cache-control': NO_STORE },
    };
  }

  const content = await getSectionContent(repo, query.data.section, locale, viewer);
  switch (content.kind) {
    case 'not_found':
    case 'page':
      return {
        status: 404,
        body: apiError('not_found', 'Section not found'),
        headers: { 'cache-control': PUBLIC_60S },
      };
    case 'locked': {
      // T-04: no session or expired -> 402 with the offers; invalid, revoked or unknown session ->
      // 401; banned -> 403. Never any content (INV-02).
      const status = lockedHttpStatus(viewer);
      return {
        status,
        body:
          status === 402
            ? lockedResponseSchema.parse({ locked: true, plans: content.plans })
            : apiError(status === 403 ? 'banned' : 'session_invalid', 'Access denied'),
        headers: { 'cache-control': NO_STORE },
      };
    }
    case 'tips':
      return {
        status: 200,
        body: tipsResponseSchema.parse({
          section: content.section,
          tips: content.tips,
          ...(content.section.tier === 'vip' && viewer.watermark ? { wm: viewer.watermark } : {}),
        }),
        headers: {
          // T-19: VIP answers are personal and never cached by a browser or a CDN.
          'cache-control': content.section.tier === 'free' ? PUBLIC_60S : NO_STORE,
          vary: 'Cookie',
        },
      };
  }
}
