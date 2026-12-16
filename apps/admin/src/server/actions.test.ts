import { apiErrorSchema, type AdminRole } from '@pronostics/shared';
import { describe, expect, it, vi } from 'vitest';
import { ACTIONS, runAction, type ActionName } from './actions.ts';
import { INACTIVITY_LIMIT_MS, SESSION_MAX_AGE_MS } from './guard.ts';
import { AdminDbError, type AdminDb, type AdminSession, type AuthPort } from './ports.ts';

const NOW = Date.parse('2026-11-20T12:00:00Z');
const USER = '00000000-0000-4000-a000-000000000001';
const TIP = '00000000-0000-4000-8000-0000000000aa';
const KICKOFF = '2026-11-21T18:00:00Z';

const tipInput = {
  section: 'football-tips',
  confidence: 3,
  analysis: 'Demo',
  legs: [
    {
      sport: 'football',
      competition: 'League',
      home: 'A',
      away: 'B',
      kickoffAt: KICKOFF,
      market: '1x2',
      pick: '1',
      odds: 1.8,
    },
  ],
};

const SECTION = {
  tier: 'vip',
  titleFr: 'Buteurs VIP',
  titleEn: 'Scorers VIP',
  icon: 'football',
  sortOrder: 95,
  minTotalOdds: null,
  active: true,
};

/** A valid input for every action, so authorization is tested on well-formed requests. */
const VALID_INPUT: Record<ActionName, unknown> = {
  listSections: {},
  listTips: {},
  createTip: tipInput,
  createTipsBulk: { tips: [tipInput, tipInput] },
  updateDraftTip: { ...tipInput, id: TIP },
  deleteDraftTip: { id: TIP },
  duplicateTip: { id: TIP },
  scheduleTip: { id: TIP, publishAt: '2026-11-21T10:00:00Z' },
  unscheduleTip: { id: TIP },
  publishTip: { id: TIP },
  cancelTip: { id: TIP, reason: 'Match postponed' },
  updateTipAnalysis: { id: TIP, analysis: 'New' },
  listAllSections: {},
  createSection: { slug: 'Scorers-VIP', ...SECTION },
  updateSection: { slug: 'special-vip', ...SECTION },
  deleteSection: { slug: 'scorers-vip' },
  listTipsToSettle: {},
  listNotifications: {},
  createNotification: {
    title: { fr: 'Info', en: 'News' },
    body: { fr: 'Bonjour', en: 'Hello' },
    audience: 'vip',
    scheduledAt: null,
    url: '/vip',
  },
  setTipNotify: { id: TIP, notify: true },
  settleLeg: { id: TIP, position: 1, result: 'won', finalScore: '2-1', reason: null },
  listReferralCodes: {},
  createReferralCode: {
    code: 'crea25',
    ownerName: 'Creator',
    ownerPhone: null,
    rates: { kind: 'creator', firstPct: 25, renewalPct: 10 },
    capWeeks: 6,
  },
  updateReferralCode: {
    code: 'CREA25',
    ownerName: 'Creator',
    rates: { kind: 'creator', firstPct: 25, renewalPct: 10 },
    capWeeks: 6,
    active: false,
  },
  listCommissions: {},
  listPayouts: {},
  createPayout: { code: 'CREA25' },
  markPayoutPaid: { id: TIP, providerRef: 'MF-1' },
  listPayments: {},
  listSubscribers: {},
  banSubscriber: {},
  getSettings: {},
};

function fakeDb(role: AdminRole | null): AdminDb {
  return {
    getAdminRole: vi.fn(() => Promise.resolve(role)),
    listSections: vi.fn(() => Promise.resolve([])),
    listTips: vi.fn(() => Promise.resolve([])),
    createTip: vi.fn(() => Promise.resolve(TIP)),
    createTipsBulk: vi.fn(() => Promise.resolve([TIP, TIP])),
    updateDraftTip: vi.fn(() => Promise.resolve()),
    deleteDraftTip: vi.fn(() => Promise.resolve()),
    duplicateTip: vi.fn(() => Promise.resolve(TIP)),
    scheduleTip: vi.fn(() => Promise.resolve()),
    unscheduleTip: vi.fn(() => Promise.resolve()),
    publishTip: vi.fn(() => Promise.resolve(7)),
    cancelTip: vi.fn(() => Promise.resolve()),
    updateTipAnalysis: vi.fn(() => Promise.resolve()),
    listAllSections: vi.fn(() => Promise.resolve([])),
    createSection: vi.fn((_c, slug: string) => Promise.resolve(slug)),
    updateSection: vi.fn(() => Promise.resolve()),
    deleteSection: vi.fn(() => Promise.resolve()),
    listTipsToSettle: vi.fn(() => Promise.resolve([])),
    listNotifications: vi.fn(() => Promise.resolve([])),
    createNotification: vi.fn(() => Promise.resolve(TIP)),
    setTipNotify: vi.fn(() => Promise.resolve()),
    settleLeg: vi.fn(() => Promise.resolve('won' as const)),
    listReferralCodes: vi.fn(() => Promise.resolve([])),
    createReferralCode: vi.fn(() => Promise.resolve('CREA25')),
    updateReferralCode: vi.fn(() => Promise.resolve()),
    listCommissions: vi.fn(() => Promise.resolve([])),
    listPayouts: vi.fn(() => Promise.resolve({ payouts: [], minPayoutXaf: 3000 })),
    createPayout: vi.fn(() => Promise.resolve(TIP)),
    markPayoutPaid: vi.fn(() => Promise.resolve()),
  };
}

function session(overrides: Partial<AdminSession> = {}): AuthPort {
  return {
    getSession: () =>
      Promise.resolve({
        userId: USER,
        aal: 'aal2',
        authenticatedAt: NOW - 60_000,
        lastActivityAt: NOW - 60_000,
        ...overrides,
      }),
  };
}
const anonymous: AuthPort = { getSession: () => Promise.resolve(null) };

function run(name: ActionName, auth: AuthPort, db: AdminDb, input = VALID_INPUT[name]) {
  return runAction(name, input, { auth, db, ip: '198.51.100.7', now: () => NOW });
}

const NAMES = Object.keys(ACTIONS) as ActionName[];

/** §8.3 role table, written independently from the implementation on purpose. */
const EXPECTED_ROLES: Record<ActionName, AdminRole[]> = {
  listSections: ['super_admin', 'editor'],
  listTips: ['super_admin', 'editor'],
  createTip: ['super_admin', 'editor'],
  createTipsBulk: ['super_admin', 'editor'],
  updateDraftTip: ['super_admin', 'editor'],
  deleteDraftTip: ['super_admin', 'editor'],
  duplicateTip: ['super_admin', 'editor'],
  scheduleTip: ['super_admin', 'editor'],
  unscheduleTip: ['super_admin', 'editor'],
  publishTip: ['super_admin', 'editor'],
  cancelTip: ['super_admin', 'editor'],
  updateTipAnalysis: ['super_admin', 'editor'],
  listAllSections: ['super_admin'],
  createSection: ['super_admin'],
  updateSection: ['super_admin'],
  deleteSection: ['super_admin'],
  listTipsToSettle: ['super_admin', 'editor'],
  listNotifications: ['super_admin', 'editor'],
  createNotification: ['super_admin', 'editor'],
  setTipNotify: ['super_admin', 'editor'],
  settleLeg: ['super_admin', 'editor'],
  listReferralCodes: ['super_admin'],
  createReferralCode: ['super_admin'],
  updateReferralCode: ['super_admin'],
  listCommissions: ['super_admin'],
  listPayouts: ['super_admin'],
  createPayout: ['super_admin'],
  markPayoutPaid: ['super_admin'],
  listPayments: ['super_admin', 'support'],
  listSubscribers: ['super_admin', 'support'],
  banSubscriber: ['super_admin'],
  getSettings: ['super_admin'],
};

describe('authorization of every admin action (one test per route, §8)', () => {
  it('covers every registered action', () => {
    expect(NAMES.sort()).toEqual((Object.keys(EXPECTED_ROLES) as ActionName[]).sort());
  });

  for (const name of NAMES) {
    describe(name, () => {
      it('401 without a session', async () => {
        const db = fakeDb('super_admin');
        const res = await run(name, anonymous, db);
        expect(res.status).toBe(401);
        expect(apiErrorSchema.parse(res.body).error.code).toBe('unauthenticated');
      });

      it('T-13: refused without MFA (aal1), even for a super admin', async () => {
        const res = await run(name, session({ aal: 'aal1' }), fakeDb('super_admin'));
        expect(res.status).toBe(403);
        expect(apiErrorSchema.parse(res.body).error.code).toBe('mfa_required');
      });

      it('403 for a signed-in user who is not an admin', async () => {
        const res = await run(name, session(), fakeDb(null));
        expect(res.status).toBe(403);
      });

      for (const role of ['super_admin', 'editor', 'support'] as const) {
        const allowed = EXPECTED_ROLES[name].includes(role);
        it(`${role}: ${allowed ? 'allowed' : '403'}`, async () => {
          const res = await run(name, session(), fakeDb(role));
          if (allowed) {
            expect(res.status).not.toBe(401);
            expect(res.status).not.toBe(403);
          } else {
            expect(res.status).toBe(403);
            expect(apiErrorSchema.parse(res.body).error.code).toBe('forbidden');
          }
        });
      }
    });
  }
});

describe('T-12: role boundaries', () => {
  it.each(['listPayments', 'listSubscribers', 'getSettings'] as const)(
    'an editor gets 403 on %s',
    async (name) => {
      expect((await run(name, session(), fakeDb('editor'))).status).toBe(403);
    },
  );

  it('support cannot ban', async () => {
    expect((await run('banSubscriber', session(), fakeDb('support'))).status).toBe(403);
  });

  it('support cannot publish a tip', async () => {
    const publishTip = vi.fn(() => Promise.resolve(1));
    const db = { ...fakeDb('support'), publishTip };
    expect((await run('publishTip', session(), db)).status).toBe(403);
    expect(publishTip).not.toHaveBeenCalled();
  });
});

describe('session limits (§10)', () => {
  it('a session older than 8 hours is refused', async () => {
    const res = await run(
      'listTips',
      session({ authenticatedAt: NOW - SESSION_MAX_AGE_MS - 1 }),
      fakeDb('super_admin'),
    );
    expect(res.status).toBe(401);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('session_expired');
  });

  it('30 minutes of inactivity sign the admin out', async () => {
    const res = await run(
      'listTips',
      session({ lastActivityAt: NOW - INACTIVITY_LIMIT_MS - 1 }),
      fakeDb('super_admin'),
    );
    expect(res.status).toBe(401);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('session_expired');
  });
});

describe('input and output validation (zod, §8)', () => {
  it('rejects invalid input with 400 before touching the database', async () => {
    const createTip = vi.fn(() => Promise.resolve(TIP));
    const db = { ...fakeDb('editor'), createTip };
    const res = await run('createTip', session(), db, { ...tipInput, section: 'Bad Slug!' });
    expect(res.status).toBe(400);
    expect(createTip).not.toHaveBeenCalled();
  });

  it('rejects odds that are not above 1', async () => {
    const db = fakeDb('editor');
    const leg = { ...tipInput.legs[0], odds: 1 };
    const res = await run('createTip', session(), db, { ...tipInput, legs: [leg] });
    expect(res.status).toBe(400);
  });

  it('passes the verified caller (actor, aal2, ip) to the database', async () => {
    const publishTip = vi.fn(() => Promise.resolve(7));
    const db = { ...fakeDb('editor'), publishTip };
    const res = await run('publishTip', session(), db, { id: TIP, force: true });
    expect(res).toEqual({ status: 200, body: { contentVersion: 7 } });
    expect(publishTip).toHaveBeenCalledWith(
      { actor: USER, aal: 'aal2', ip: '198.51.100.7' },
      TIP,
      true,
    );
  });

  it('refuses a database answer that does not match the output schema', async () => {
    const db = fakeDb('editor');
    db.createTip = vi.fn(() => Promise.resolve('not-a-uuid'));
    const res = await run('createTip', session(), db);
    expect(res.status).toBe(500);
  });
});

describe('database errors', () => {
  it('maps a business error to 422 with its stable code', async () => {
    const db = fakeDb('editor');
    db.publishTip = vi.fn(() => Promise.reject(new AdminDbError('P0001', 'kickoff_too_soon')));
    const res = await run('publishTip', session(), db);
    expect(res.status).toBe(422);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('kickoff_too_soon');
  });

  it('maps a database authorization refusal to 403', async () => {
    const db = fakeDb('editor');
    db.createTip = vi.fn(() => Promise.reject(new AdminDbError('42501', 'forbidden')));
    expect((await run('createTip', session(), db)).status).toBe(403);
  });

  it('hides unexpected errors behind a generic 500 (no internal message)', async () => {
    const db = fakeDb('editor');
    db.listTips = vi.fn(() => Promise.reject(new Error('relation "secret_table" does not exist')));
    const res = await run('listTips', session(), db);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret_table');
  });

  it('never forwards an unknown P0001 message as an error code', async () => {
    const db = fakeDb('editor');
    db.publishTip = vi.fn(() => Promise.reject(new AdminDbError('P0001', 'something internal')));
    const res = await run('publishTip', session(), db);
    expect(res.status).toBe(500);
  });
});

describe('modules of later milestones', () => {
  it('answer 501 once authorized, without inventing behaviour', async () => {
    const res = await run('banSubscriber', session(), fakeDb('super_admin'));
    expect(res.status).toBe(501);
  });
});

describe('referral codes and payouts (M5)', () => {
  const PEPPER = 'p'.repeat(48);
  const runWith = (name: ActionName, db: AdminDb, input: unknown, pepper: string | null) =>
    runAction(name, input, { auth: session(), db, ip: null, now: () => NOW, pepper });

  it('INV-03: hashes the owner number before it reaches the database', async () => {
    const createReferralCode = vi.fn((..._args: unknown[]) => Promise.resolve('CREA25'));
    const db = { ...fakeDb('super_admin'), createReferralCode };
    const res = await runWith(
      'createReferralCode',
      db,
      { ...(VALID_INPUT.createReferralCode as object), ownerPhone: '6 77 12 34 56' },
      PEPPER,
    );
    expect(res.status).toBe(200);
    const call = createReferralCode.mock.calls[0];
    expect(call?.[1]).toMatchObject({ code: 'CREA25', capWeeks: 6 });
    expect(JSON.stringify(call?.[1])).not.toContain('677');
    expect(call?.[2]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a non-Cameroon owner number, or any number without a configured pepper', async () => {
    const input = {
      ...(VALID_INPUT.createReferralCode as object),
      ownerPhone: '+33 6 12 34 56 78',
    };
    const bad = await runWith('createReferralCode', fakeDb('super_admin'), input, PEPPER);
    expect(apiErrorSchema.parse(bad.body).error.code).toBe('invalid_phone');
    const noPepper = await runWith(
      'createReferralCode',
      fakeDb('super_admin'),
      { ...input, ownerPhone: '677123456' },
      null,
    );
    expect(noPepper.status).toBe(422);
  });

  it('rejects rates of the wrong shape before the database', async () => {
    const createReferralCode = vi.fn(() => Promise.resolve('CREA25'));
    const db = { ...fakeDb('super_admin'), createReferralCode };
    const res = await runWith(
      'createReferralCode',
      db,
      {
        ...(VALID_INPUT.createReferralCode as object),
        rates: { kind: 'creator', firstPct: 150, renewalPct: 10 },
      },
      PEPPER,
    );
    expect(res.status).toBe(400);
    expect(createReferralCode).not.toHaveBeenCalled();
  });

  it('maps the payout threshold refusal to 422 below_min_payout', async () => {
    const createPayout = vi.fn(() => Promise.reject(new AdminDbError('P0001', 'below_min_payout')));
    const db = { ...fakeDb('super_admin'), createPayout };
    const res = await runWith('createPayout', db, { code: 'CREA25' }, null);
    expect(res.status).toBe(422);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('below_min_payout');
  });
});

describe('settlement (M6)', () => {
  const runSettle = (db: AdminDb, input: unknown) =>
    runAction('settleLeg', input, { auth: session(), db, ip: null, now: () => NOW });

  it('rejects a malformed score or a pending result before the database', async () => {
    const settleLeg = vi.fn(() => Promise.resolve('won' as const));
    const db = { ...fakeDb('editor'), settleLeg };
    const base = VALID_INPUT.settleLeg as object;
    expect((await runSettle(db, { ...base, finalScore: '2:1' })).status).toBe(400);
    expect((await runSettle(db, { ...base, result: 'pending' })).status).toBe(400);
    expect(settleLeg).not.toHaveBeenCalled();
  });

  it('maps kickoff_not_passed and reason_required to 422', async () => {
    for (const code of ['kickoff_not_passed', 'reason_required']) {
      const settleLeg = vi.fn(() => Promise.reject(new AdminDbError('P0001', code)));
      const res = await runSettle({ ...fakeDb('editor'), settleLeg }, VALID_INPUT.settleLeg);
      expect(res.status).toBe(422);
      expect(apiErrorSchema.parse(res.body).error.code).toBe(code);
    }
  });
});

describe('notifications (M7)', () => {
  const runNotify = (db: AdminDb, input: unknown) =>
    runAction('createNotification', input, { auth: session(), db, ip: null, now: () => NOW });

  it('T-12: an editor can send, a support cannot', async () => {
    expect((await runNotify(fakeDb('editor'), VALID_INPUT.createNotification)).status).toBe(200);
    const res = await runNotify(fakeDb('support'), VALID_INPUT.createNotification);
    expect(res.status).toBe(403);
  });

  it('rejects a reminder audience, a missing language or an external link before the database', async () => {
    const createNotification = vi.fn(() => Promise.resolve(TIP));
    const db = { ...fakeDb('editor'), createNotification };
    const base = VALID_INPUT.createNotification as Record<string, unknown>;
    for (const input of [
      { ...base, audience: 'expiring_d0' },
      { ...base, title: { fr: 'Info' } },
      { ...base, url: 'https://evil.example' },
    ]) {
      expect((await runNotify(db, input)).status).toBe(400);
    }
    expect(createNotification).not.toHaveBeenCalled();
  });
});

describe('sections (§8.3, super_admin)', () => {
  const runSection = (name: ActionName, db: AdminDb, input: unknown) =>
    runAction(name, input, { auth: session(), db, ip: null, now: () => NOW });

  it('creates a section with a normalised slug and passes the fields through', async () => {
    const createSection = vi.fn((_c: unknown, slug: string) => Promise.resolve(slug));
    const res = await runSection(
      'createSection',
      { ...fakeDb('super_admin'), createSection },
      VALID_INPUT.createSection,
    );
    expect(res).toEqual({ status: 200, body: { slug: 'scorers-vip' } });
    expect(createSection).toHaveBeenCalledWith(expect.anything(), 'scorers-vip', {
      tier: 'vip',
      titleFr: 'Buteurs VIP',
      titleEn: 'Scorers VIP',
      icon: 'football',
      sortOrder: 95,
      minTotalOdds: null,
      active: true,
    });
  });

  it('rejects a bad slug, an empty title, a bad tier or odds of 1 before the database', async () => {
    const createSection = vi.fn(() => Promise.resolve('x'));
    const db = { ...fakeDb('super_admin'), createSection };
    const base = VALID_INPUT.createSection as Record<string, unknown>;
    for (const input of [
      { ...base, slug: 'two words' },
      { ...base, slug: '-dash' },
      { ...base, titleFr: '  ' },
      { ...base, tier: 'gold' },
      { ...base, minTotalOdds: 1 },
      { ...base, icon: '<svg>' },
    ]) {
      expect((await runSection('createSection', db, input)).status).toBe(400);
    }
    expect(createSection).not.toHaveBeenCalled();
  });

  it('maps the safety refusals of the database to 422', async () => {
    for (const code of ['section_has_tips', 'builtin_section', 'tier_locked', 'slug_taken']) {
      const deleteSection = vi.fn(() => Promise.reject(new AdminDbError('P0001', code)));
      const res = await runSection(
        'deleteSection',
        { ...fakeDb('super_admin'), deleteSection },
        VALID_INPUT.deleteSection,
      );
      expect(res.status).toBe(422);
      expect(apiErrorSchema.parse(res.body).error.code).toBe(code);
    }
  });
});
