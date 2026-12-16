import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminSectionDetail, SectionWrite } from '@pronostics/shared';
import { AdminDbError } from '../ports.ts';

/**
 * DEV ONLY: in-memory stand-in for admin_*_section (supabase/migrations/20261216000300), with the
 * same safety rules. The database remains the reference (pgTAP 16).
 */
interface FixtureSection {
  slug: string;
  tier: 'free' | 'vip';
  kind: 'tips' | 'page';
  title: { fr: string; en: string };
  icon: string;
  sortOrder?: number;
  minTotalOdds: number | null;
  active: boolean;
}

function fail(code: string): never {
  throw new AdminDbError('P0001', code);
}

function loadAll(): AdminSectionDetail[] {
  const path = [
    join(process.cwd(), '..', 'web', 'dev-fixtures', 'content.json'),
    join(process.cwd(), 'apps', 'web', 'dev-fixtures', 'content.json'),
  ].find((p) => existsSync(p));
  if (!path) return [];
  const data = JSON.parse(readFileSync(path, 'utf8')) as { sections: FixtureSection[] };
  return data.sections.map((s, i) => ({
    slug: s.slug,
    tier: s.tier,
    kind: s.kind,
    titleFr: s.title.fr,
    titleEn: s.title.en,
    icon: s.icon,
    sortOrder: s.sortOrder ?? (i + 1) * 10,
    minTotalOdds: s.minTotalOdds,
    active: s.active,
    tipCount: 0,
  }));
}

export class MemorySectionsAdmin {
  readonly #sections = new Map(loadAll().map((s) => [s.slug, s]));
  readonly #tipCount: (slug: string) => number;

  constructor(tipCount: (slug: string) => number) {
    this.#tipCount = tipCount;
  }

  listAllSections(): Promise<AdminSectionDetail[]> {
    const rows = [...this.#sections.values()]
      .map((s) => ({ ...s, tipCount: this.#tipCount(s.slug) }))
      .sort((a, b) => a.tier.localeCompare(b.tier) || a.sortOrder - b.sortOrder);
    return Promise.resolve(rows);
  }

  createSection(slug: string, input: SectionWrite): Promise<string> {
    if (this.#sections.has(slug)) fail('slug_taken');
    this.#sections.set(slug, { ...input, slug, kind: 'tips', tipCount: 0 });
    return Promise.resolve(slug);
  }

  updateSection(slug: string, input: SectionWrite): Promise<void> {
    const current = this.#sections.get(slug) ?? fail('section_not_found');
    if (current.kind === 'page' && input.tier !== 'free') fail('page_is_free');
    if (input.tier !== current.tier && this.#tipCount(slug) > 0) fail('tier_locked');
    this.#sections.set(slug, {
      ...current,
      ...input,
      minTotalOdds: current.kind === 'tips' ? input.minTotalOdds : null,
    });
    return Promise.resolve();
  }

  deleteSection(slug: string): Promise<void> {
    const current = this.#sections.get(slug) ?? fail('section_not_found');
    if (current.kind === 'page') fail('builtin_section');
    if (this.#tipCount(slug) > 0) fail('section_has_tips');
    this.#sections.delete(slug);
    return Promise.resolve();
  }
}
