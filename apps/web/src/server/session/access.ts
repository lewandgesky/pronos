import { verifySession } from './jwt.ts';

/**
 * Who is reading (INV-15). A valid JWT only says which device session to look up; the database
 * decides (revoked, banned, expired beyond grace). Statuses map to the T-04 answers:
 * anonymous / expired -> 402, invalid / revoked / unknown -> 401, banned -> 403.
 */
export type ViewerStatus =
  'anonymous' | 'invalid' | 'ok' | 'revoked' | 'banned' | 'expired' | 'unknown';

export interface Viewer {
  hasVipAccess: boolean;
  status: ViewerStatus;
  sessionId?: string;
  watermark?: string;
  expiresAt?: string | null;
  /** Token issue time (s), to slide the 90-day expiry. */
  issuedAt?: number;
}

export interface SessionStore {
  access(sessionId: string): Promise<{
    status: 'ok' | 'revoked' | 'banned' | 'expired' | 'unknown';
    expiresAt: string | null;
  }>;
}

export const ANONYMOUS_VIEWER: Viewer = { hasVipAccess: false, status: 'anonymous' };

export async function resolveViewer(
  cookie: string | undefined,
  deps: { keys: Readonly<Record<string, string>>; store: SessionStore; now: number },
): Promise<Viewer> {
  if (!cookie) return ANONYMOUS_VIEWER;
  const claims = await verifySession(cookie, deps.keys, deps.now);
  if (!claims) return { hasVipAccess: false, status: 'invalid' };
  const access = await deps.store.access(claims.sid);
  return {
    hasVipAccess: access.status === 'ok',
    status: access.status,
    sessionId: claims.sid,
    watermark: claims.wm,
    expiresAt: access.expiresAt,
    issuedAt: claims.iat,
  };
}

/** HTTP answer for a locked VIP section, per T-04. */
export function lockedStatus(viewer: Viewer): 401 | 402 | 403 {
  switch (viewer.status) {
    case 'banned':
      return 403;
    case 'invalid':
    case 'revoked':
    case 'unknown':
      return 401;
    default:
      return 402;
  }
}
