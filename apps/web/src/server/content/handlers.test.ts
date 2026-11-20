import {
  apiErrorSchema,
  lockedResponseSchema,
  sectionsResponseSchema,
  tipsResponseSchema,
} from '@pronostics/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleSectionsRequest, handleTipsRequest } from './handlers.ts';
import { loadDevFixture, MemoryContentRepository } from './memory-repository.ts';
import type { ContentRepository } from './types.ts';

const CANARY = 'CANARY_VIP_7f3a';
let repo: MemoryContentRepository;

beforeAll(() => {
  repo = new MemoryContentRepository(loadDevFixture());
});

function tipsUrl(section: string): URL {
  return new URL(`http://localhost/api/tips?section=${encodeURIComponent(section)}`);
}

describe('GET /api/sections (§8.1)', () => {
  it('returns active sections only, with localized titles, matching the output schema', async () => {
    const res = await handleSectionsRequest(repo, 'en');
    expect(res.status).toBe(200);
    const body = sectionsResponseSchema.parse(res.body);
    expect(body.sections.map((s) => s.slug)).not.toContain('vip-extra-1');
    expect(body.sections.find((s) => s.slug === 'favorite-tips')?.title).toBe('Favorite Tips');
    expect(body.sections).toHaveLength(16);
  });

  it('marks every VIP section as locked and every free section as unlocked (no sessions in M1)', async () => {
    const body = sectionsResponseSchema.parse((await handleSectionsRequest(repo, 'fr')).body);
    for (const section of body.sections) {
      expect(section.locked).toBe(section.tier === 'vip');
    }
  });

  it('is cacheable for 60 s', async () => {
    const res = await handleSectionsRequest(repo, 'fr');
    expect(res.headers['cache-control']).toContain('s-maxage=60');
  });
});

describe('GET /api/tips?section= (§8.1)', () => {
  it('serves published tips of a free section with total odds', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('favorite-combo-tips'), 'fr');
    expect(res.status).toBe(200);
    const body = tipsResponseSchema.parse(res.body);
    expect(body.tips.length).toBeGreaterThan(0);
    const combo = body.tips[0];
    expect(combo?.legs.length).toBe(2);
    expect(combo?.totalOdds).toBeCloseTo(1.3 * 1.75, 6);
  });

  it('answers 402 { locked, plans } for a VIP section, with no content at all (INV-02)', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr');
    expect(res.status).toBe(402);
    const body = lockedResponseSchema.strict().parse(res.body);
    expect(body.plans.map((p) => p.code)).toEqual(['weekly', 'monthly']);
    expect(JSON.stringify(res.body)).not.toContain(CANARY);
  });

  it('never even reads VIP tips from the repository', async () => {
    const spy: ContentRepository = {
      listActiveSections: () => repo.listActiveSections(),
      getActiveSection: (slug) => repo.getActiveSection(slug),
      listActivePlans: () => repo.listActivePlans(),
      getContentVersion: () => repo.getContentVersion(),
      listPublishedTips: (slug) => {
        throw new Error(`VIP tips read for ${slug}`);
      },
    };
    const res = await handleTipsRequest(spy, tipsUrl('odds-50-vip'), 'fr');
    expect(res.status).toBe(402);
  });

  it('marks the 402 as private and not storable (T-19 preparation)', async () => {
    const res = await handleTipsRequest(repo, tipsUrl('special-vip'), 'fr');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it.each([
    ['unknown section', 'does-not-exist', 404],
    ['inactive section', 'vip-extra-1', 404],
    ['static page', 'privacy-policy', 404],
    ['invalid slug', 'Bad Slug!', 400],
  ])('rejects %s', async (_label, slug, status) => {
    const res = await handleTipsRequest(repo, tipsUrl(slug), 'fr');
    expect(res.status).toBe(status);
    expect(apiErrorSchema.strict().safeParse(res.body).success).toBe(true);
  });

  it('rejects a missing section parameter', async () => {
    const res = await handleTipsRequest(repo, new URL('http://localhost/api/tips'), 'fr');
    expect(res.status).toBe(400);
  });
});

describe('tips cache key (M2: invalidation by content_version)', () => {
  it('changes when content_version changes, so a publication is visible at once', async () => {
    const { tipsCacheKey } = await import('./cache-key.ts');
    expect(tipsCacheKey('football-tips', 50, 3)).not.toEqual(tipsCacheKey('football-tips', 50, 4));
    expect(tipsCacheKey('football-tips', 50, 3)).toEqual(tipsCacheKey('football-tips', 50, 3));
  });
});
