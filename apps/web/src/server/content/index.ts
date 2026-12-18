import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { getWebEnv } from '../env.ts';
import { tipsCacheKey } from './cache-key.ts';
import { loadDevFixture, MemoryContentRepository } from './memory-repository.ts';
import { SupabaseContentRepository } from './supabase-repository.ts';
import type { ContentRepository } from './types.ts';

/** Cache tags, invalidated by admin writes from M2 (content_version, §7.5). */
export const CONTENT_TAGS = {
  sections: 'sections',
  plans: 'plans',
  tips: (slug: string) => `tips:${slug}`,
  trackRecord: 'track-record',
};
const REVALIDATE_SECONDS = 60;
export const TRACK_RECORD_SECONDS = 300;

function createRepository(): ContentRepository {
  const env = getWebEnv();
  if (env.CONTENT_SOURCE === 'memory') return new MemoryContentRepository(loadDevFixture());
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase env missing');
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return new SupabaseContentRepository(db);
}

/**
 * Public, non-personalised reads are cached for 60 s with tags. Only free content and section
 * metadata go through this cache: VIP tips are never read here (INV-02, T-19).
 */
function withCache(repo: ContentRepository): ContentRepository {
  return {
    // Keyed by content_version: a section created, edited or hidden in the admin bumps it, so
    // the hub shows the change at the next request.
    listActiveSections: async () => {
      const version = await repo.getContentVersion();
      return unstable_cache(() => repo.listActiveSections(), ['sections', String(version)], {
        revalidate: REVALIDATE_SECONDS,
        tags: [CONTENT_TAGS.sections],
      })();
    },
    getActiveSection: async (slug) => {
      const version = await repo.getContentVersion();
      return unstable_cache(() => repo.getActiveSection(slug), ['section', slug, String(version)], {
        revalidate: REVALIDATE_SECONDS,
        tags: [CONTENT_TAGS.sections],
      })();
    },
    listActivePlans: unstable_cache(() => repo.listActivePlans(), ['plans'], {
      revalidate: REVALIDATE_SECONDS,
      tags: [CONTENT_TAGS.plans],
    }),
    getContentVersion: () => repo.getContentVersion(),
    getTrackRecord: async () => {
      // 5 minutes (§8.1), keyed by content_version: a settlement in the admin bumps the version,
      // so the public page shows the new result at the next request (M6).
      const version = await repo.getContentVersion();
      return unstable_cache(() => repo.getTrackRecord(), ['track-record', String(version)], {
        revalidate: TRACK_RECORD_SECONDS,
        tags: [CONTENT_TAGS.trackRecord],
      })();
    },
    listPublishedTips: async (slug, limit) => {
      // Server-side data cache only (never an HTTP or CDN cache: VIP answers are private,
      // no-store). For VIP sections it is filled and read only by getSectionContent AFTER the
      // database access check (INV-15, T-19), so a non-subscriber never reaches it.
      // The key includes content_version: a publication or cancellation in the admin (M2)
      // makes the next read miss the cache at once, without any call from the database.
      const version = await repo.getContentVersion();
      return unstable_cache(
        () => repo.listPublishedTips(slug, limit),
        tipsCacheKey(slug, limit, version),
        {
          revalidate: REVALIDATE_SECONDS,
          tags: [CONTENT_TAGS.tips(slug)],
        },
      )();
    },
  };
}

let repository: ContentRepository | undefined;

export function getContentRepository(): ContentRepository {
  repository ??= withCache(createRepository());
  return repository;
}
