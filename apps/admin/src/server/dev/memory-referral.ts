import { randomUUID } from 'node:crypto';
import type { AdminCommission, AdminPayout, AdminReferralCode } from '@pronostics/shared';
import {
  AdminDbError,
  type Caller,
  type ReferralCodeUpdate,
  type ReferralCodeWrite,
} from '../ports.ts';

/**
 * DEV ONLY (ADMIN_DEV_MODE): in-memory stand-in for the referral admin functions, with a few demo
 * rows so the screens can be previewed. Commission amounts are fixed demo values; the real
 * formulas live in SQL (fn_apply_referral) and are tested by supabase/tests/10_referrals.
 */
const MIN_PAYOUT_XAF = 3000;
const DAY = 24 * 60 * 60 * 1000;

function fail(code: string): never {
  throw new AdminDbError('P0001', code);
}

type CodeRow = Omit<
  AdminReferralCode,
  'pendingXaf' | 'availableXaf' | 'frozenXaf' | 'paidXaf' | 'payableXaf'
>;

export class MemoryReferralAdmin {
  readonly #codes = new Map<string, CodeRow>();
  readonly #commissions: AdminCommission[] = [];
  readonly #payouts: AdminPayout[] = [];

  constructor(now: number = Date.now()) {
    const base = { totalReferrals: 0, activeReferrals: 0, revenueXaf: 0, active: true };
    this.#codes.set('DEMOCREA', {
      ...base,
      code: 'DEMOCREA',
      ownerName: 'Demo creator',
      hasOwnerPhone: false,
      rates: { kind: 'creator', firstPct: 25, renewalPct: 10 },
      capWeeks: 6,
      totalReferrals: 14,
      activeReferrals: 9,
      revenueXaf: 21_000,
    });
    this.#codes.set('DEMOAMBA', {
      ...base,
      code: 'DEMOAMBA',
      ownerName: 'Demo ambassador',
      hasOwnerPhone: true,
      rates: {
        kind: 'ambassador',
        firstFlatWeeklyXaf: 150,
        firstFlatMonthlyXaf: 600,
        renewalFlatWeeklyXaf: 100,
      },
      capWeeks: 8,
      totalReferrals: 3,
      activeReferrals: 2,
      revenueXaf: 4_600,
    });
    const add = (code: string, amountXaf: number, weeks: number, ageDays: number) => {
      this.#commissions.push({
        id: randomUUID(),
        code,
        amountXaf,
        weeks,
        status: ageDays >= 7 ? 'available' : 'pending',
        availableAt: new Date(now - (ageDays - 7) * DAY).toISOString(),
        payoutId: null,
        createdAt: new Date(now - ageDays * DAY).toISOString(),
      });
    };
    for (let i = 0; i < 8; i += 1) add('DEMOCREA', 500, 4, 8 + i);
    add('DEMOCREA', 150, 1, 2);
    add('DEMOAMBA', 600, 4, 10);
    add('DEMOAMBA', 100, 1, 1);
  }

  #sum(code: string, pick: (c: AdminCommission) => boolean): number {
    return this.#commissions
      .filter((c) => c.code === code && pick(c))
      .reduce((s, c) => s + c.amountXaf, 0);
  }

  listReferralCodes(_c: Caller): Promise<AdminReferralCode[]> {
    return Promise.resolve(
      [...this.#codes.values()].map((row) => ({
        ...row,
        pendingXaf: this.#sum(row.code, (c) => c.status === 'pending'),
        availableXaf: this.#sum(row.code, (c) => c.status === 'available'),
        frozenXaf: this.#sum(row.code, (c) => c.status === 'frozen'),
        paidXaf: this.#sum(row.code, (c) => c.status === 'paid'),
        payableXaf: this.#sum(row.code, (c) => c.status === 'available' && c.payoutId === null),
      })),
    );
  }

  createReferralCode(
    _c: Caller,
    input: ReferralCodeWrite,
    ownerPhoneHash: string | null,
  ): Promise<string> {
    if (this.#codes.has(input.code)) fail('code_taken');
    if (input.rates.kind === 'ambassador' && ownerPhoneHash === null) fail('owner_phone_required');
    this.#codes.set(input.code, {
      code: input.code,
      ownerName: input.ownerName,
      hasOwnerPhone: ownerPhoneHash !== null,
      rates: input.rates,
      capWeeks: input.capWeeks,
      active: true,
      totalReferrals: 0,
      activeReferrals: 0,
      revenueXaf: 0,
    });
    return Promise.resolve(input.code);
  }

  updateReferralCode(_c: Caller, code: string, input: ReferralCodeUpdate): Promise<void> {
    const row = this.#codes.get(code) ?? fail('not_found');
    if (row.rates.kind !== input.rates.kind) fail('invalid_rates');
    this.#codes.set(code, { ...row, ...input });
    return Promise.resolve();
  }

  listCommissions(_c: Caller, code?: string): Promise<AdminCommission[]> {
    return Promise.resolve(
      this.#commissions
        .filter((c) => code === undefined || c.code === code)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }

  listPayouts(_c: Caller): Promise<{ payouts: AdminPayout[]; minPayoutXaf: number }> {
    return Promise.resolve({ payouts: [...this.#payouts].reverse(), minPayoutXaf: MIN_PAYOUT_XAF });
  }

  createPayout(_c: Caller, code: string): Promise<string> {
    if (!this.#codes.has(code)) fail('not_found');
    const due = this.#commissions.filter(
      (c) => c.code === code && c.status === 'available' && c.payoutId === null,
    );
    const total = due.reduce((s, c) => s + c.amountXaf, 0);
    if (total === 0 || total < MIN_PAYOUT_XAF) fail('below_min_payout');
    const id = randomUUID();
    for (const c of due) c.payoutId = id;
    this.#payouts.push({
      id,
      code,
      amountXaf: total,
      status: 'requested',
      providerRef: null,
      createdAt: new Date().toISOString(),
      paidAt: null,
      commissions: due.length,
    });
    return Promise.resolve(id);
  }

  markPayoutPaid(_c: Caller, id: string, providerRef: string | null): Promise<void> {
    const payout = this.#payouts.find((p) => p.id === id) ?? fail('not_found');
    if (payout.status !== 'requested') fail('invalid_state');
    payout.status = 'paid';
    payout.paidAt = new Date().toISOString();
    payout.providerRef = providerRef;
    for (const c of this.#commissions) if (c.payoutId === id) c.status = 'paid';
    return Promise.resolve();
  }
}
