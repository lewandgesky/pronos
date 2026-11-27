import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES } from '@pronostics/ui';
import { loadDevFixture } from './memory-repository.ts';

/**
 * The in-memory content source (local dev without Docker) must mirror the database exactly:
 * any drift between the dev fixture and the sections migration fails here.
 */
/** Every migration that inserts sections: M1 cards, then the track record card of M6. */
const SECTION_MIGRATIONS = ['20261119001000_seed_sections.sql', '20261127000300_results.sql'];
const migration = SECTION_MIGRATIONS.map((file) =>
  readFileSync(
    fileURLToPath(new URL(`../../../../../supabase/migrations/${file}`, import.meta.url)),
    'utf8',
  ),
).join('\n');

const ROW =
  /\('([a-z0-9-]+)',\s*'(free|vip)',\s*'(tips|page)',\s*'(\{[^']*\})',\s*'([a-z0-9-]+)',\s*(\d+),\s*(null|[\d.]+),\s*(true|false)\)/g;

const fromMigration = [...migration.matchAll(ROW)].map((m) => ({
  slug: m[1],
  tier: m[2],
  kind: m[3],
  title: JSON.parse(m[4] ?? '{}') as { fr: string; en: string },
  icon: m[5],
  sortOrder: Number(m[6]),
  minTotalOdds: m[7] === 'null' ? null : Number(m[7]),
  active: m[8] === 'true',
}));

describe('dev fixture vs sections migration', () => {
  it('parses the 18 rows of the migrations (17 from M1, track-record from M6)', () => {
    expect(fromMigration).toHaveLength(18);
  });

  it('has exactly the same sections as the database', () => {
    const bySlug = (a: { slug: string | undefined }, b: { slug: string | undefined }) =>
      (a.slug ?? '').localeCompare(b.slug ?? '');
    const fixture = [...loadDevFixture().sections].sort(bySlug);
    expect(fixture).toEqual([...fromMigration].sort(bySlug));
  });

  it('only uses icon keys that exist in packages/ui', () => {
    for (const row of fromMigration) {
      expect(ICON_NAMES).toContain(row.icon);
    }
  });
});
