import type { AdminRole, AdminSection, AdminTip, TipInput, TipStatus } from '@pronostics/shared';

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
}
