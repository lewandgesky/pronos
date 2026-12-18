import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AdminNotification,
  CreateNotificationInput,
  AdminRole,
  AdminSection,
  SectionWrite,
  AdminTip,
  ResultStatus,
  SettleLegInput,
  TipInput,
  TipStatus,
} from '@pronostics/shared';
import { totalOdds } from '@pronostics/shared';
import { ticketResult } from '../../lib/settle.ts';
import {
  AdminDbError,
  type AdminDb,
  type Caller,
  type ReferralCodeUpdate,
  type ReferralCodeWrite,
} from '../ports.ts';
import { MemoryReferralAdmin } from './memory-referral.ts';
import { MemorySectionsAdmin } from './memory-sections.ts';

/**
 * DEV ONLY (ADMIN_DEV_MODE, refused outside `next dev`): an in-memory stand-in for the admin_*
 * SQL functions, so the admin UI can be previewed without Docker. It mirrors the main rules
 * (draft-only edits, publication checks, immutability) but the database remains the reference:
 * the real rules are enforced and tested in supabase/migrations + supabase/tests.
 */
const KICKOFF_BUFFER_MS = 5 * 60 * 1000;

function fail(code: string): never {
  throw new AdminDbError('P0001', code);
}

function loadSections(): AdminSection[] {
  const candidates = [
    join(process.cwd(), '..', 'web', 'dev-fixtures', 'content.json'),
    join(process.cwd(), 'apps', 'web', 'dev-fixtures', 'content.json'),
  ];
  const path = candidates.find((p) => existsSync(p));
  if (!path) return [];
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    sections: {
      slug: string;
      tier: 'free' | 'vip';
      kind: string;
      title: { fr: string; en: string };
      minTotalOdds: number | null;
      active: boolean;
    }[];
  };
  return data.sections
    .filter((s) => s.kind === 'tips' && s.active)
    .map((s) => ({ slug: s.slug, tier: s.tier, title: s.title, minTotalOdds: s.minTotalOdds }));
}

export class MemoryAdminDb implements AdminDb {
  readonly #role: AdminRole;
  readonly #sections: AdminSection[];
  readonly #tips = new Map<string, AdminTip & { createdAt: number }>();
  #contentVersion = 0;
  readonly #referral = new MemoryReferralAdmin();
  readonly #sectionsAdmin = new MemorySectionsAdmin(
    (slug) => [...this.#tips.values()].filter((t) => t.section === slug).length,
  );

  listAllSections() {
    return this.#sectionsAdmin.listAllSections();
  }
  createSection(_c: Caller, slug: string, input: SectionWrite) {
    return this.#sectionsAdmin.createSection(slug, input);
  }
  updateSection(_c: Caller, slug: string, input: SectionWrite) {
    return this.#sectionsAdmin.updateSection(slug, input);
  }
  deleteSection(_c: Caller, slug: string) {
    return this.#sectionsAdmin.deleteSection(slug);
  }

  listReferralCodes(c: Caller) {
    return this.#referral.listReferralCodes(c);
  }
  createReferralCode(c: Caller, input: ReferralCodeWrite, ownerPhoneHash: string | null) {
    return this.#referral.createReferralCode(c, input, ownerPhoneHash);
  }
  updateReferralCode(c: Caller, code: string, input: ReferralCodeUpdate) {
    return this.#referral.updateReferralCode(c, code, input);
  }
  listCommissions(c: Caller, code?: string) {
    return this.#referral.listCommissions(c, code);
  }
  listPayouts(c: Caller) {
    return this.#referral.listPayouts(c);
  }
  createPayout(c: Caller, code: string) {
    return this.#referral.createPayout(c, code);
  }
  markPayoutPaid(c: Caller, id: string, providerRef: string | null) {
    return this.#referral.markPayoutPaid(c, id, providerRef);
  }

  constructor(role: AdminRole, sections: AdminSection[] = loadSections()) {
    this.#role = role;
    this.#sections = sections;
    this.#seedToSettle();
  }

  /** Demo rows for the "À régler" screen: published tickets whose matches have started. */
  #seedToSettle(now: number = Date.now()) {
    const section = this.#sections[0]?.slug;
    if (!section) return;
    const HOUR = 3_600_000;
    const leg = (home: string, away: string, hoursAgo: number, pick: string) => ({
      sport: 'football' as const,
      competition: 'Demo League',
      home,
      away,
      kickoffAt: new Date(now - hoursAgo * HOUR).toISOString(),
      market: '1x2' as const,
      pick,
      odds: 1.8,
      result: 'pending' as const,
      finalScore: null,
    });
    const demo = [
      { hoursAgo: 30, legs: [leg('Demo United', 'Old Town', 30, 'Home win')] },
      {
        hoursAgo: 5,
        legs: [leg('Alpha Town', 'Beta Rovers', 3, '1X'), leg('Gamma FC', 'Delta', -2, 'Away win')],
      },
    ];
    for (const d of demo) {
      const id = randomUUID();
      this.#tips.set(id, {
        id,
        section,
        status: 'published',
        publishAt: null,
        publishedAt: new Date(now - (d.hoursAgo + 2) * HOUR).toISOString(),
        confidence: 3,
        analysis: null,
        result: 'pending',
        cancelledReason: null,
        notifyOnPublish: false,
        legs: d.legs,
        createdAt: now - d.hoursAgo * HOUR,
      });
    }
  }

  readonly #notifications: AdminNotification[] = [];

  listNotifications(): Promise<AdminNotification[]> {
    return Promise.resolve([...this.#notifications].reverse());
  }

  /** Dev stand-in: queued only (nothing is sent without VAPID keys and a real database). */
  createNotification(_c: Caller, input: CreateNotificationInput): Promise<string> {
    if (input.scheduledAt && Date.parse(input.scheduledAt) < Date.now() - 60_000)
      fail('scheduled_in_past');
    const id = randomUUID();
    this.#notifications.push({
      id,
      kind: 'broadcast',
      title: input.title,
      body: input.body,
      audience: input.audience,
      url: input.url,
      scheduledAt: input.scheduledAt ?? new Date().toISOString(),
      sentAt: null,
      delivery: null,
    });
    return Promise.resolve(id);
  }

  setTipNotify(_c: Caller, id: string, notify: boolean): Promise<void> {
    const tip = this.#tip(id);
    if (tip.status !== 'draft' && tip.status !== 'scheduled') fail('not_editable');
    tip.notifyOnPublish = notify;
    return Promise.resolve();
  }

  listTipsToSettle(): Promise<AdminTip[]> {
    return this.listTips('published').then((tips) => tips.filter((t) => t.result === 'pending'));
  }

  settleLeg(_c: Caller, input: SettleLegInput): Promise<ResultStatus> {
    const tip = this.#tip(input.id);
    if (tip.status !== 'published') fail('not_settleable');
    const leg = tip.legs[input.position - 1] ?? fail('leg_not_found');
    if (Date.parse(leg.kickoffAt) > Date.now()) fail('kickoff_not_passed');
    if (leg.result !== 'pending' && !input.reason) fail('reason_required');
    leg.result = input.result;
    leg.finalScore = input.finalScore;
    tip.result = ticketResult(tip.legs.map((l) => l.result));
    this.#contentVersion += 1;
    return Promise.resolve(tip.result);
  }

  getAdminRole(): Promise<AdminRole | null> {
    return Promise.resolve(this.#role);
  }

  listSections(): Promise<AdminSection[]> {
    return Promise.resolve(this.#sections);
  }

  listTips(status?: TipStatus): Promise<AdminTip[]> {
    const tips = [...this.#tips.values()]
      .filter((t) => !status || t.status === status)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ createdAt: _createdAt, ...tip }) => tip);
    return Promise.resolve(tips);
  }

  #section(slug: string): AdminSection {
    return this.#sections.find((s) => s.slug === slug) ?? fail('section_not_tips');
  }

  #tip(id: string) {
    return this.#tips.get(id) ?? fail('tip_not_found');
  }

  #build(tip: TipInput, id: string = randomUUID()) {
    this.#section(tip.section);
    return {
      id,
      section: tip.section,
      status: 'draft' as TipStatus,
      publishAt: null,
      publishedAt: null,
      confidence: tip.confidence,
      analysis: tip.analysis?.trim() || null,
      result: 'pending' as const,
      cancelledReason: null,
      notifyOnPublish: false,
      legs: tip.legs.map((l) => ({ ...l, result: 'pending' as const, finalScore: null })),
      createdAt: Date.now(),
    };
  }

  #check(id: string, at: number, force: boolean): void {
    const tip = this.#tip(id);
    if (tip.legs.length === 0) fail('no_legs');
    if (tip.legs.some((l) => Date.parse(l.kickoffAt) < at + KICKOFF_BUFFER_MS))
      fail('kickoff_too_soon');
    const min = this.#section(tip.section).minTotalOdds;
    if (min !== null && totalOdds(tip.legs.map((l) => l.odds)) < min) {
      if (!force) fail('odds_below_threshold');
      if (this.#role !== 'super_admin') fail('force_requires_super_admin');
    }
  }

  createTip(_c: Caller, input: TipInput): Promise<string> {
    const tip = this.#build(input);
    this.#tips.set(tip.id, tip);
    return Promise.resolve(tip.id);
  }

  async createTipsBulk(c: Caller, tips: TipInput[]): Promise<string[]> {
    const ids: string[] = [];
    for (const tip of tips) ids.push(await this.createTip(c, tip));
    return ids;
  }

  updateDraftTip(_c: Caller, id: string, input: TipInput): Promise<void> {
    const current = this.#tip(id);
    if (current.status !== 'draft' && current.status !== 'scheduled') fail('not_editable');
    this.#tips.set(id, {
      ...this.#build(input, id),
      status: current.status,
      publishAt: current.publishAt,
    });
    return Promise.resolve();
  }

  deleteDraftTip(_c: Caller, id: string): Promise<void> {
    if (this.#tip(id).status !== 'draft') fail('only_drafts_deletable');
    this.#tips.delete(id);
    return Promise.resolve();
  }

  duplicateTip(c: Caller, id: string): Promise<string> {
    const source = this.#tip(id);
    return this.createTip(c, {
      section: source.section,
      confidence: source.confidence,
      analysis: source.analysis,
      legs: source.legs.map(({ result: _r, finalScore: _s, ...leg }) => leg),
    });
  }

  scheduleTip(_c: Caller, id: string, publishAt: string, force: boolean): Promise<void> {
    const tip = this.#tip(id);
    if (tip.status !== 'draft' && tip.status !== 'scheduled') fail('invalid_transition');
    const at = Date.parse(publishAt);
    if (at <= Date.now()) fail('publish_at_in_past');
    this.#check(id, at, force);
    tip.status = 'scheduled';
    tip.publishAt = new Date(at).toISOString();
    return Promise.resolve();
  }

  unscheduleTip(_c: Caller, id: string): Promise<void> {
    const tip = this.#tip(id);
    if (tip.status !== 'scheduled') fail('invalid_transition');
    tip.status = 'draft';
    tip.publishAt = null;
    return Promise.resolve();
  }

  publishTip(_c: Caller, id: string, force: boolean): Promise<number> {
    const tip = this.#tip(id);
    if (tip.status !== 'draft' && tip.status !== 'scheduled') fail('invalid_transition');
    this.#check(id, Date.now(), force);
    tip.status = 'published';
    tip.publishedAt = new Date().toISOString();
    this.#contentVersion += 1;
    return Promise.resolve(this.#contentVersion);
  }

  cancelTip(_c: Caller, id: string, reason: string): Promise<void> {
    if (reason.trim().length < 3) fail('reason_required');
    const tip = this.#tip(id);
    if (tip.status !== 'published') fail('invalid_transition');
    tip.status = 'cancelled';
    tip.cancelledReason = reason.trim();
    this.#contentVersion += 1;
    return Promise.resolve();
  }

  updateTipAnalysis(_c: Caller, id: string, analysis: string | null): Promise<void> {
    const tip = this.#tip(id);
    if (tip.status === 'cancelled') fail('tip_immutable');
    tip.analysis = analysis?.trim() || null;
    return Promise.resolve();
  }
}
