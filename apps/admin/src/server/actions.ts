import {
  apiError,
  cancelTipInputSchema,
  createTipsBulkInputSchema,
  emptyInputSchema,
  idOutputSchema,
  idsOutputSchema,
  listSectionsOutputSchema,
  listTipsInputSchema,
  listTipsOutputSchema,
  okOutputSchema,
  publishOutputSchema,
  publishTipInputSchema,
  scheduleTipInputSchema,
  TIP_ERROR_CODES,
  tipIdInputSchema,
  tipInputSchema,
  updateDraftTipInputSchema,
  updateTipAnalysisInputSchema,
} from '@pronostics/shared';
import { z } from 'zod';
import { guard, type AdminModule, type GuardedAdmin } from './guard.ts';
import { AdminDbError, type AdminDb, type AuthPort, type Caller } from './ports.ts';

/**
 * Every admin route is an action: module (-> roles), zod input, zod output, run. `runAction` is
 * the only entry point: guard, validate input, run, validate output, map errors (§8, INV-14).
 */
interface ActionDef<I extends z.ZodType, O extends z.ZodType> {
  module: AdminModule;
  input: I;
  output: O;
  run: (
    db: AdminDb,
    caller: Caller,
    input: z.output<I>,
    admin: GuardedAdmin,
  ) => Promise<z.input<O>>;
}

function action<I extends z.ZodType, O extends z.ZodType>(def: ActionDef<I, O>): ActionDef<I, O> {
  return def;
}

class NotImplementedError extends Error {}
const notYet = () => Promise.reject(new NotImplementedError());

const ok = { ok: true } as const;

export const ACTIONS = {
  // Tips (M2) -----------------------------------------------------------------------------------
  listSections: action({
    module: 'tips',
    input: emptyInputSchema,
    output: listSectionsOutputSchema,
    run: async (db) => ({ sections: await db.listSections() }),
  }),
  listTips: action({
    module: 'tips',
    input: listTipsInputSchema,
    output: listTipsOutputSchema,
    run: async (db, _c, input) => ({ tips: await db.listTips(input.status) }),
  }),
  createTip: action({
    module: 'tips',
    input: tipInputSchema,
    output: idOutputSchema,
    run: async (db, caller, input) => ({ id: await db.createTip(caller, input) }),
  }),
  createTipsBulk: action({
    module: 'tips',
    input: createTipsBulkInputSchema,
    output: idsOutputSchema,
    run: async (db, caller, input) => ({ ids: await db.createTipsBulk(caller, input.tips) }),
  }),
  updateDraftTip: action({
    module: 'tips',
    input: updateDraftTipInputSchema,
    output: okOutputSchema,
    run: async (db, caller, { id, ...tip }) => {
      await db.updateDraftTip(caller, id, tip);
      return ok;
    },
  }),
  deleteDraftTip: action({
    module: 'tips',
    input: tipIdInputSchema,
    output: okOutputSchema,
    run: async (db, caller, input) => {
      await db.deleteDraftTip(caller, input.id);
      return ok;
    },
  }),
  duplicateTip: action({
    module: 'tips',
    input: tipIdInputSchema,
    output: idOutputSchema,
    run: async (db, caller, input) => ({ id: await db.duplicateTip(caller, input.id) }),
  }),
  scheduleTip: action({
    module: 'tips',
    input: scheduleTipInputSchema,
    output: okOutputSchema,
    run: async (db, caller, input) => {
      await db.scheduleTip(caller, input.id, input.publishAt, input.force);
      return ok;
    },
  }),
  unscheduleTip: action({
    module: 'tips',
    input: tipIdInputSchema,
    output: okOutputSchema,
    run: async (db, caller, input) => {
      await db.unscheduleTip(caller, input.id);
      return ok;
    },
  }),
  publishTip: action({
    module: 'tips',
    input: publishTipInputSchema,
    output: publishOutputSchema,
    run: async (db, caller, input) => ({
      contentVersion: await db.publishTip(caller, input.id, input.force),
    }),
  }),
  cancelTip: action({
    module: 'tips',
    input: cancelTipInputSchema,
    output: okOutputSchema,
    run: async (db, caller, input) => {
      await db.cancelTip(caller, input.id, input.reason);
      return ok;
    },
  }),
  updateTipAnalysis: action({
    module: 'tips',
    input: updateTipAnalysisInputSchema,
    output: okOutputSchema,
    run: async (db, caller, input) => {
      await db.updateTipAnalysis(caller, input.id, input.analysis);
      return ok;
    },
  }),

  // Modules of later milestones: the access policy is enforced now, behaviour comes later.
  listPayments: action({
    module: 'paymentsRead',
    input: z.unknown(),
    output: z.unknown(),
    run: notYet,
  }),
  listSubscribers: action({
    module: 'subscribers',
    input: z.unknown(),
    output: z.unknown(),
    run: notYet,
  }),
  banSubscriber: action({
    module: 'subscribersSensitive',
    input: z.unknown(),
    output: z.unknown(),
    run: notYet,
  }),
  getSettings: action({ module: 'settings', input: z.unknown(), output: z.unknown(), run: notYet }),
};

export type ActionName = keyof typeof ACTIONS;
export type ActionInput<N extends ActionName> = z.input<(typeof ACTIONS)[N]['input']>;
export type ActionOutput<N extends ActionName> = z.output<(typeof ACTIONS)[N]['output']>;

export interface ActionDeps {
  auth: AuthPort;
  db: AdminDb;
  ip: string | null;
  now: () => number;
}

export type ActionResult = { status: number; body: unknown };

const KNOWN_CODES: ReadonlySet<string> = new Set(TIP_ERROR_CODES);

function failure(status: number, code: string): ActionResult {
  return { status, body: apiError(code, 'Request failed') };
}

export async function runAction(
  name: ActionName,
  raw: unknown,
  deps: ActionDeps,
): Promise<ActionResult> {
  const def = ACTIONS[name] as ActionDef<z.ZodType, z.ZodType>;
  const session = await deps.auth.getSession();
  const verdict = await guard(def.module, session, deps.db, deps.now());
  if (!verdict.ok) return failure(verdict.status, verdict.code);

  const input = def.input.safeParse(raw);
  if (!input.success) return failure(400, 'invalid_request');

  const caller: Caller = { actor: verdict.admin.userId, aal: 'aal2', ip: deps.ip };
  try {
    const result: unknown = await def.run(deps.db, caller, input.data, verdict.admin);
    const output = def.output.safeParse(result);
    if (!output.success) return failure(500, 'internal_error');
    return { status: 200, body: output.data };
  } catch (error) {
    if (error instanceof NotImplementedError) return failure(501, 'not_implemented');
    if (error instanceof AdminDbError) {
      if (error.sqlstate === '42501') return failure(403, 'forbidden');
      if (error.sqlstate === 'P0001' && KNOWN_CODES.has(error.code))
        return failure(422, error.code);
    }
    return failure(500, 'internal_error');
  }
}
