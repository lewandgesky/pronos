import type {
  AdminNotification,
  CreateNotificationInput,
  AdminCommission,
  AdminPayout,
  AdminReferralCode,
  AdminRole,
  AdminSection,
  AdminSectionDetail,
  SectionWrite,
  AdminTip,
  ReferralRates,
  ResultStatus,
  SettleLegInput,
  TipInput,
  TipStatus,
} from '@pronostics/shared';

/** The authenticated Supabase session of an admin, as verified by the auth adapter. */
export interface AdminSession {
  userId: string;
  /** Authenticator assurance level from the verified JWT: aal2 = password + TOTP. */
  aal: 'aal1' | 'aal2';
  /** First authentication of this session (ms since epoch), from the JWT `amr` claim. */
  authenticatedAt: number;
  /** Last admin request (ms), from the activity cookie; null on the first request. */
  lastActivityAt: number | null;
}

export interface AuthPort {
  getSession(): Promise<AdminSession | null>;
}

/** Who performs a write, passed to every admin_* database function (INV-07, INV-14). */
export interface Caller {
  actor: string;
  aal: 'aal2';
  ip: string | null;
}

/** A database error: SQLSTATE plus the stable code raised by our SQL functions. */
export class AdminDbError extends Error {
  readonly sqlstate: string;
  readonly code: string;

  constructor(sqlstate: string, code: string) {
    super(`Admin database error ${sqlstate}`);
    this.name = 'AdminDbError';
    this.sqlstate = sqlstate;
    this.code = code;
  }
}

/** Server-side access to the admin_* functions (service_role, never exposed to the browser). */
export interface AdminDb {
  getAdminRole(userId: string): Promise<AdminRole | null>;
  listSections(): Promise<AdminSection[]>;
  listTips(status?: TipStatus): Promise<AdminTip[]>;
  createTip(caller: Caller, input: TipInput): Promise<string>;
  createTipsBulk(caller: Caller, tips: TipInput[]): Promise<string[]>;
  updateDraftTip(caller: Caller, id: string, input: TipInput): Promise<void>;
  deleteDraftTip(caller: Caller, id: string): Promise<void>;
  duplicateTip(caller: Caller, id: string): Promise<string>;
  scheduleTip(caller: Caller, id: string, publishAt: string, force: boolean): Promise<void>;
  unscheduleTip(caller: Caller, id: string): Promise<void>;
  publishTip(caller: Caller, id: string, force: boolean): Promise<number>;
  cancelTip(caller: Caller, id: string, reason: string): Promise<void>;
  updateTipAnalysis(caller: Caller, id: string, analysis: string | null): Promise<void>;

  // Sections (§8.3: super_admin). Every section, inactive ones and built-in pages included.
  listAllSections(caller: Caller): Promise<AdminSectionDetail[]>;
  createSection(caller: Caller, slug: string, input: SectionWrite): Promise<string>;
  updateSection(caller: Caller, slug: string, input: SectionWrite): Promise<void>;
  deleteSection(caller: Caller, slug: string): Promise<void>;

  // Results (M6, §7.5).
  /** Published tickets whose result is still pending, oldest kickoff first. */
  listTipsToSettle(): Promise<AdminTip[]>;
  settleLeg(caller: Caller, input: SettleLegInput): Promise<ResultStatus>;

  // Notifications (M7, §8.3: super_admin, editor).
  listNotifications(caller: Caller): Promise<AdminNotification[]>;
  createNotification(caller: Caller, input: CreateNotificationInput): Promise<string>;
  setTipNotify(caller: Caller, id: string, notify: boolean): Promise<void>;

  // Referral (M5). Reads take the caller too: the SQL functions re-check the role.
  listReferralCodes(caller: Caller): Promise<AdminReferralCode[]>;
  createReferralCode(
    caller: Caller,
    input: ReferralCodeWrite,
    ownerPhoneHash: string | null,
  ): Promise<string>;
  updateReferralCode(caller: Caller, code: string, input: ReferralCodeUpdate): Promise<void>;
  listCommissions(caller: Caller, code?: string): Promise<AdminCommission[]>;
  listPayouts(caller: Caller): Promise<{ payouts: AdminPayout[]; minPayoutXaf: number }>;
  createPayout(caller: Caller, code: string): Promise<string>;
  markPayoutPaid(caller: Caller, id: string, providerRef: string | null): Promise<void>;
}

export interface ReferralCodeWrite {
  code: string;
  ownerName: string;
  rates: ReferralRates;
  capWeeks: number;
}
export interface ReferralCodeUpdate {
  ownerName: string;
  rates: ReferralRates;
  capWeeks: number;
  active: boolean;
}
