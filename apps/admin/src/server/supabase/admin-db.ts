import type { SupabaseClient } from '@supabase/supabase-js';
import {
  adminRoleSchema,
  marketSchema,
  resultStatusSchema,
  tipStatusSchema,
  commissionStatusSchema,
  payoutStatusSchema,
  toByteaHex,
  type AdminCommission,
  type AdminPayout,
  type AdminReferralCode,
  type AdminRole,
  type AdminSection,
  type AdminSectionDetail,
  type SectionWrite,
  type AdminTip,
  type ReferralRates,
  type AdminNotification,
  type CreateNotificationInput,
  type ResultStatus,
  type SettleLegInput,
  type TipInput,
  type TipStatus,
} from '@pronostics/shared';
import { z } from 'zod';
import {
  AdminDbError,
  type AdminDb,
  type Caller,
  type ReferralCodeUpdate,
  type ReferralCodeWrite,
} from '../ports.ts';

/**
 * AdminDb over Supabase with the service_role key (server only, ADR-02). Writes go exclusively
 * through the admin_* SQL functions, which re-check role + MFA and write the audit (INV-07).
 */
const numeric = z.union([z.number(), z.string()]).transform((v) => Number(v));
const iso = z.string().transform((v) => new Date(v).toISOString());

const tipRowSchema = z
  .object({
    id: z.string(),
    section_slug: z.string(),
    status: tipStatusSchema,
    publish_at: iso.nullable(),
    published_at: iso.nullable(),
    confidence: z.number().int().nullable(),
    analysis: z.string().nullable(),
    result: resultStatusSchema,
    cancelled_reason: z.string().nullable(),
    notify_on_publish: z.boolean(),
    tip_legs: z.array(
      z.object({
        position: z.number().int(),
        sport: z.enum(['football', 'basketball']),
        competition: z.string(),
        home: z.string(),
        away: z.string(),
        kickoff_at: iso,
        market: marketSchema,
        pick: z.string(),
        odds: numeric,
        result: resultStatusSchema,
        final_score: z.string().nullable(),
      }),
    ),
  })
  .transform((r): AdminTip => ({
    id: r.id,
    section: r.section_slug,
    status: r.status,
    publishAt: r.publish_at,
    publishedAt: r.published_at,
    confidence: r.confidence,
    analysis: r.analysis,
    result: r.result,
    cancelledReason: r.cancelled_reason,
    notifyOnPublish: r.notify_on_publish,
    legs: [...r.tip_legs]
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        sport: l.sport,
        competition: l.competition,
        home: l.home,
        away: l.away,
        kickoffAt: l.kickoff_at,
        market: l.market,
        pick: l.pick,
        odds: l.odds,
        result: l.result,
        finalScore: l.final_score,
      })),
  }));

const sectionRowSchema = z
  .object({
    slug: z.string(),
    tier: z.enum(['free', 'vip']),
    title: z.object({ fr: z.string(), en: z.string() }),
    min_total_odds: numeric.nullable(),
  })
  .transform((r): AdminSection => ({
    slug: r.slug,
    tier: r.tier,
    title: r.title,
    minTotalOdds: r.min_total_odds,
  }));

const sectionDetailRowSchema = z
  .object({
    slug: z.string(),
    tier: z.enum(['free', 'vip']),
    kind: z.enum(['tips', 'page']),
    title_fr: z.string(),
    title_en: z.string(),
    icon: z.string(),
    sort_order: z.number().int(),
    min_total_odds: numeric.nullable(),
    active: z.boolean(),
    tip_count: numeric,
  })
  .transform((r): AdminSectionDetail => ({
    slug: r.slug,
    tier: r.tier,
    kind: r.kind,
    titleFr: r.title_fr,
    titleEn: r.title_en,
    icon: r.icon,
    sortOrder: r.sort_order,
    minTotalOdds: r.min_total_odds,
    active: r.active,
    tipCount: r.tip_count,
  }));

/** Shape expected by admin_create_section / admin_update_section (snake_case keys). */
function sectionJson(input: SectionWrite) {
  return {
    tier: input.tier,
    title_fr: input.titleFr,
    title_en: input.titleEn,
    icon: input.icon,
    sort_order: input.sortOrder,
    min_total_odds: input.minTotalOdds,
    active: input.active,
  };
}

/** Shape expected by fn_tip_insert_legs (snake_case keys). */
function legsJson(tip: TipInput) {
  return tip.legs.map((l) => ({
    sport: l.sport,
    competition: l.competition,
    home: l.home,
    away: l.away,
    kickoff_at: l.kickoffAt,
    market: l.market,
    pick: l.pick,
    odds: l.odds,
  }));
}

function callerArgs(c: Caller) {
  return { p_actor: c.actor, p_aal: c.aal, p_ip: c.ip };
}

export class SupabaseAdminDb implements AdminDb {
  readonly #db: SupabaseClient;
  readonly #referral: SupabaseReferralAdmin;

  constructor(db: SupabaseClient) {
    this.#db = db;
    this.#referral = new SupabaseReferralAdmin(db, (fn, args) => this.#rpc(fn, args));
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

  async #rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const res = await this.#db.rpc(fn, args);
    if (res.error) throw new AdminDbError(res.error.code, res.error.message);
    return res.data as unknown;
  }

  async getAdminRole(userId: string): Promise<AdminRole | null> {
    const { data, error } = await this.#db
      .from('admin_users')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new AdminDbError(error.code, 'role_lookup_failed');
    const parsed = z.object({ role: adminRoleSchema }).nullable().parse(data);
    return parsed?.role ?? null;
  }

  async listSections(): Promise<AdminSection[]> {
    const { data, error } = await this.#db
      .from('sections')
      .select('slug, tier, title, min_total_odds')
      .eq('kind', 'tips')
      .eq('active', true)
      .order('tier')
      .order('sort_order');
    if (error) throw new AdminDbError(error.code, 'list_sections_failed');
    return z.array(sectionRowSchema).parse(data);
  }

  async listTips(status?: TipStatus): Promise<AdminTip[]> {
    let query = this.#db
      .from('tips')
      .select(
        'id, section_slug, status, publish_at, published_at, confidence, analysis, result, cancelled_reason, notify_on_publish, ' +
          'tip_legs (position, sport, competition, home, away, kickoff_at, market, pick, odds, result, final_score)',
      )
      .order('created_at', { ascending: false })
      .limit(100);
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw new AdminDbError(error.code, 'list_tips_failed');
    return z.array(tipRowSchema).parse(data);
  }

  async listAllSections(c: Caller): Promise<AdminSectionDetail[]> {
    const data = await this.#rpc('fn_admin_list_sections', { p_actor: c.actor, p_aal: c.aal });
    return z.array(sectionDetailRowSchema).parse(data);
  }

  async createSection(c: Caller, slug: string, input: SectionWrite): Promise<string> {
    const data = await this.#rpc('admin_create_section', {
      ...callerArgs(c),
      p_data: { ...sectionJson(input), slug },
    });
    return z.string().parse(data);
  }

  async updateSection(c: Caller, slug: string, input: SectionWrite): Promise<void> {
    await this.#rpc('admin_update_section', {
      ...callerArgs(c),
      p_slug: slug,
      p_data: sectionJson(input),
    });
  }

  async deleteSection(c: Caller, slug: string): Promise<void> {
    await this.#rpc('admin_delete_section', { ...callerArgs(c), p_slug: slug });
  }

  async listTipsToSettle(): Promise<AdminTip[]> {
    const { data, error } = await this.#db
      .from('tips')
      .select(
        'id, section_slug, status, publish_at, published_at, confidence, analysis, result, cancelled_reason, notify_on_publish, ' +
          'tip_legs (position, sport, competition, home, away, kickoff_at, market, pick, odds, result, final_score)',
      )
      .eq('status', 'published')
      .eq('result', 'pending')
      .order('published_at', { ascending: true })
      .limit(200);
    if (error) throw new AdminDbError(error.code, 'list_to_settle_failed');
    return z.array(tipRowSchema).parse(data);
  }

  async settleLeg(c: Caller, input: SettleLegInput): Promise<ResultStatus> {
    return resultStatusSchema.parse(
      await this.#rpc('admin_settle_leg', {
        ...callerArgs(c),
        p_tip: input.id,
        p_position: input.position,
        p_result: input.result,
        p_final_score: input.finalScore,
        p_reason: input.reason,
      }),
    );
  }

  async listNotifications(c: Caller): Promise<AdminNotification[]> {
    const rows = z
      .array(
        z.object({
          id: z.string(),
          kind: z.enum(['new_tip', 'expiry_reminder', 'broadcast']),
          title: z.object({ fr: z.string(), en: z.string() }),
          body: z.object({ fr: z.string(), en: z.string() }),
          audience: z.string(),
          url: z.string(),
          scheduled_at: iso.nullable(),
          sent_at: iso.nullable(),
          delivery: z
            .object({ sent: z.number().int(), failed: z.number().int(), purged: z.number().int() })
            .nullable(),
        }),
      )
      .parse(await this.#rpc('fn_admin_list_notifications', { p_actor: c.actor, p_aal: c.aal }));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      audience: r.audience,
      url: r.url,
      scheduledAt: r.scheduled_at,
      sentAt: r.sent_at,
      delivery: r.delivery,
    }));
  }

  async createNotification(c: Caller, input: CreateNotificationInput): Promise<string> {
    return z.string().parse(
      await this.#rpc('admin_create_notification', {
        ...callerArgs(c),
        p_title: input.title,
        p_body: input.body,
        p_audience: input.audience,
        p_scheduled_at: input.scheduledAt,
        p_url: input.url,
      }),
    );
  }

  async setTipNotify(c: Caller, id: string, notify: boolean): Promise<void> {
    await this.#rpc('admin_set_tip_notify', { ...callerArgs(c), p_tip: id, p_notify: notify });
  }

  async createTip(c: Caller, tip: TipInput): Promise<string> {
    return z.string().parse(
      await this.#rpc('admin_create_tip', {
        ...callerArgs(c),
        p_section: tip.section,
        p_confidence: tip.confidence,
        p_analysis: tip.analysis,
        p_legs: legsJson(tip),
      }),
    );
  }

  async createTipsBulk(c: Caller, tips: TipInput[]): Promise<string[]> {
    const payload = tips.map((t) => ({
      section: t.section,
      confidence: t.confidence,
      analysis: t.analysis,
      legs: legsJson(t),
    }));
    return z
      .array(z.string())
      .parse(await this.#rpc('admin_create_tips_bulk', { ...callerArgs(c), p_tips: payload }));
  }

  async updateDraftTip(c: Caller, id: string, tip: TipInput): Promise<void> {
    await this.#rpc('admin_update_draft_tip', {
      ...callerArgs(c),
      p_tip: id,
      p_section: tip.section,
      p_confidence: tip.confidence,
      p_analysis: tip.analysis,
      p_legs: legsJson(tip),
    });
  }

  async deleteDraftTip(c: Caller, id: string): Promise<void> {
    await this.#rpc('admin_delete_draft_tip', { ...callerArgs(c), p_tip: id });
  }

  async duplicateTip(c: Caller, id: string): Promise<string> {
    return z
      .string()
      .parse(await this.#rpc('admin_duplicate_tip', { ...callerArgs(c), p_tip: id }));
  }

  async scheduleTip(c: Caller, id: string, publishAt: string, force: boolean): Promise<void> {
    await this.#rpc('admin_schedule_tip', {
      ...callerArgs(c),
      p_tip: id,
      p_publish_at: publishAt,
      p_force: force,
    });
  }

  async unscheduleTip(c: Caller, id: string): Promise<void> {
    await this.#rpc('admin_unschedule_tip', { ...callerArgs(c), p_tip: id });
  }

  async publishTip(c: Caller, id: string, force: boolean): Promise<number> {
    return z
      .number()
      .int()
      .parse(await this.#rpc('admin_publish_tip', { ...callerArgs(c), p_tip: id, p_force: force }));
  }

  async cancelTip(c: Caller, id: string, reason: string): Promise<void> {
    await this.#rpc('admin_cancel_tip', { ...callerArgs(c), p_tip: id, p_reason: reason });
  }

  async updateTipAnalysis(c: Caller, id: string, analysis: string | null): Promise<void> {
    await this.#rpc('admin_update_tip_analysis', {
      ...callerArgs(c),
      p_tip: id,
      p_analysis: analysis,
    });
  }
}

// Referral (M5) ------------------------------------------------------------------------------------
const int = z.union([z.number(), z.string()]).transform((v) => Number(v));
const nullableNumber = numeric.nullable();

const referralCodeRowSchema = z
  .object({
    code: z.string(),
    owner_name: z.string(),
    kind: z.enum(['creator', 'ambassador']),
    has_owner_phone: z.boolean(),
    first_pct: nullableNumber,
    renewal_pct: nullableNumber,
    first_flat_weekly_xaf: z.number().int().nullable(),
    first_flat_monthly_xaf: z.number().int().nullable(),
    renewal_flat_weekly_xaf: z.number().int().nullable(),
    cap_weeks: z.number().int(),
    active: z.boolean(),
    total_referrals: int,
    active_referrals: int,
    revenue_xaf: int,
    pending_xaf: int,
    available_xaf: int,
    frozen_xaf: int,
    paid_xaf: int,
    payable_xaf: int,
  })
  .transform((r): AdminReferralCode => ({
    code: r.code,
    ownerName: r.owner_name,
    hasOwnerPhone: r.has_owner_phone,
    rates:
      r.kind === 'creator'
        ? { kind: 'creator', firstPct: r.first_pct ?? 0, renewalPct: r.renewal_pct ?? 0 }
        : {
            kind: 'ambassador',
            firstFlatWeeklyXaf: r.first_flat_weekly_xaf ?? 0,
            firstFlatMonthlyXaf: r.first_flat_monthly_xaf ?? 0,
            renewalFlatWeeklyXaf: r.renewal_flat_weekly_xaf ?? 0,
          },
    capWeeks: r.cap_weeks,
    active: r.active,
    totalReferrals: r.total_referrals,
    activeReferrals: r.active_referrals,
    revenueXaf: r.revenue_xaf,
    pendingXaf: r.pending_xaf,
    availableXaf: r.available_xaf,
    frozenXaf: r.frozen_xaf,
    paidXaf: r.paid_xaf,
    payableXaf: r.payable_xaf,
  }));

const commissionRowSchema = z
  .object({
    id: z.string(),
    code: z.string(),
    amount_xaf: z.number().int(),
    weeks: z.number().int(),
    status: commissionStatusSchema,
    available_at: iso,
    payout_id: z.string().nullable(),
    created_at: iso,
  })
  .transform((r): AdminCommission => ({
    id: r.id,
    code: r.code,
    amountXaf: r.amount_xaf,
    weeks: r.weeks,
    status: r.status,
    availableAt: r.available_at,
    payoutId: r.payout_id,
    createdAt: r.created_at,
  }));

const payoutRowSchema = z
  .object({
    id: z.string(),
    code: z.string(),
    amount_xaf: z.number().int(),
    status: payoutStatusSchema,
    provider_ref: z.string().nullable(),
    created_at: iso,
    paid_at: iso.nullable(),
    commissions: z.number().int(),
  })
  .transform((r): AdminPayout => ({
    id: r.id,
    code: r.code,
    amountXaf: r.amount_xaf,
    status: r.status,
    providerRef: r.provider_ref,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    commissions: r.commissions,
  }));

/** Shape expected by admin_create_referral_code / admin_update_referral_code (p_data jsonb). */
function ratesJson(rates: ReferralRates) {
  return rates.kind === 'creator'
    ? { kind: 'creator', first_pct: rates.firstPct, renewal_pct: rates.renewalPct }
    : {
        kind: 'ambassador',
        first_flat_weekly_xaf: rates.firstFlatWeeklyXaf,
        first_flat_monthly_xaf: rates.firstFlatMonthlyXaf,
        renewal_flat_weekly_xaf: rates.renewalFlatWeeklyXaf,
      };
}

export class SupabaseReferralAdmin {
  readonly #rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  readonly #db: SupabaseClient;

  constructor(
    db: SupabaseClient,
    rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>,
  ) {
    this.#db = db;
    this.#rpc = rpc;
  }

  async listReferralCodes(c: Caller): Promise<AdminReferralCode[]> {
    return z
      .array(referralCodeRowSchema)
      .parse(await this.#rpc('fn_admin_list_referral_codes', { p_actor: c.actor, p_aal: c.aal }));
  }

  async createReferralCode(
    c: Caller,
    input: ReferralCodeWrite,
    ownerPhoneHash: string | null,
  ): Promise<string> {
    return z.string().parse(
      await this.#rpc('admin_create_referral_code', {
        ...callerArgs(c),
        p_data: {
          code: input.code,
          owner_name: input.ownerName,
          cap_weeks: input.capWeeks,
          ...ratesJson(input.rates),
        },
        p_owner_phone_hash: ownerPhoneHash === null ? null : toByteaHex(ownerPhoneHash),
      }),
    );
  }

  async updateReferralCode(c: Caller, code: string, input: ReferralCodeUpdate): Promise<void> {
    await this.#rpc('admin_update_referral_code', {
      ...callerArgs(c),
      p_code: code,
      p_data: {
        owner_name: input.ownerName,
        cap_weeks: input.capWeeks,
        active: input.active,
        ...ratesJson(input.rates),
      },
    });
  }

  async listCommissions(c: Caller, code?: string): Promise<AdminCommission[]> {
    return z.array(commissionRowSchema).parse(
      await this.#rpc('fn_admin_list_commissions', {
        p_actor: c.actor,
        p_aal: c.aal,
        p_code: code ?? null,
      }),
    );
  }

  async listPayouts(c: Caller): Promise<{ payouts: AdminPayout[]; minPayoutXaf: number }> {
    const payouts = z
      .array(payoutRowSchema)
      .parse(await this.#rpc('fn_admin_list_payouts', { p_actor: c.actor, p_aal: c.aal }));
    const { data, error } = await this.#db
      .from('settings')
      .select('value')
      .eq('key', 'min_payout_xaf')
      .single();
    if (error) throw new AdminDbError(error.code, 'settings_failed');
    const minPayoutXaf = z.object({ value: z.number().int() }).parse(data).value;
    return { payouts, minPayoutXaf };
  }

  async createPayout(c: Caller, code: string): Promise<string> {
    return z
      .string()
      .parse(await this.#rpc('admin_create_payout', { ...callerArgs(c), p_code: code }));
  }

  async markPayoutPaid(c: Caller, id: string, providerRef: string | null): Promise<void> {
    await this.#rpc('admin_mark_payout_paid', {
      ...callerArgs(c),
      p_payout: id,
      p_provider_ref: providerRef,
    });
  }
}
