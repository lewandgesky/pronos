import {
  apiError,
  pushPayloadSchema,
  pushSubscribeInputSchema,
  pushUnsubscribeInputSchema,
  type Locale,
  type PushPayload,
} from '@pronostics/shared';
import type { Viewer } from '../session/access.ts';

/**
 * Push routes of the BFF (M7), framework-free for unit tests. No phone number is ever handled
 * here: subscriptions are tied to the device session, targets are endpoints (INV-03).
 */
export interface Result {
  status: number;
  body: unknown;
}
const fail = (status: number, code: string): Result => ({
  status,
  body: apiError(code, 'Request failed'),
});
const NO_CONTENT: Result = { status: 204, body: null };

export interface SubscribeDeps {
  /** fn_push_subscribe: false when the session is unknown or revoked; throws invalid_endpoint. */
  subscribe(input: {
    sessionId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    platform: string;
    locale: Locale;
  }): Promise<boolean>;
  unsubscribe(endpoint: string): Promise<void>;
}

/** Push services a server may call (same list as fn_push_endpoint_allowed, SSRF guard). */
const PUSH_HOST =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)$/;

export function isAllowedEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOST.test(url.hostname) && !url.port;
  } catch {
    return false;
  }
}

/** POST /api/push/subscribe (§8.1: session) -> 204. Any session that is not revoked or banned. */
export async function handlePushSubscribe(
  deps: SubscribeDeps,
  viewer: Viewer,
  raw: unknown,
  locale: Locale,
): Promise<Result> {
  if (!viewer.sessionId || (viewer.status !== 'ok' && viewer.status !== 'expired')) {
    return fail(401, 'session_required');
  }
  const input = pushSubscribeInputSchema.safeParse(raw);
  if (!input.success) return fail(400, 'invalid_request');
  const { endpoint, keys } = input.data.subscription;
  if (!isAllowedEndpoint(endpoint)) return fail(422, 'invalid_endpoint');
  const ok = await deps.subscribe({
    sessionId: viewer.sessionId,
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    platform: input.data.platform,
    locale,
  });
  return ok ? NO_CONTENT : fail(401, 'session_required');
}

/** POST /api/push/unsubscribe -> 204 (also with a session only). */
export async function handlePushUnsubscribe(
  deps: SubscribeDeps,
  viewer: Viewer,
  raw: unknown,
): Promise<Result> {
  if (!viewer.sessionId) return fail(401, 'session_required');
  const input = pushUnsubscribeInputSchema.safeParse(raw);
  if (!input.success) return fail(400, 'invalid_request');
  await deps.unsubscribe(input.data.endpoint);
  return NO_CONTENT;
}

// Dispatch ----------------------------------------------------------------------------------------

export interface DueNotification {
  id: string;
  title: { fr: string; en: string };
  body: { fr: string; en: string };
  url: string;
}
export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: Locale;
}

export interface DispatchDeps {
  secret: string;
  claimDue(limit: number): Promise<DueNotification[]>;
  targets(notificationId: string): Promise<PushTarget[]>;
  /** Encrypts and POSTs one message; returns the push service HTTP status (0 on network error). */
  send(target: PushTarget, payload: PushPayload): Promise<number>;
  purge(subscriptionIds: string[]): Promise<number>;
  record(
    notificationId: string,
    counts: { sent: number; failed: number; purged: number },
  ): Promise<void>;
  log(line: string): void;
}

const BATCH = 20;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * POST /api/push/dispatch, called every minute by pg_cron (Bearer PUSH_DISPATCH_SECRET): sends
 * each due notification to its audience, deletes endpoints answered 404 or 410, records counts.
 */
export async function handlePushDispatch(
  deps: DispatchDeps,
  authorization: string | null,
): Promise<Result> {
  if (!authorization || !timingSafeEqual(authorization, `Bearer ${deps.secret}`)) {
    return fail(401, 'unauthorized');
  }
  const due = await deps.claimDue(10);
  const totals = { notifications: due.length, sent: 0, failed: 0, purged: 0 };
  for (const notification of due) {
    const targets = await deps.targets(notification.id);
    const gone: string[] = [];
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < targets.length; i += BATCH) {
      const batch = targets.slice(i, i + BATCH);
      const statuses = await Promise.all(
        batch.map((target) =>
          deps
            .send(
              target,
              pushPayloadSchema.parse({
                title: notification.title[target.locale],
                body: notification.body[target.locale],
                url: notification.url,
                tag: notification.id,
              }),
            )
            .catch(() => 0),
        ),
      );
      statuses.forEach((status, index) => {
        if (status >= 200 && status < 300) sent += 1;
        else {
          failed += 1;
          const target = batch[index];
          if ((status === 404 || status === 410) && target) gone.push(target.id);
        }
      });
    }
    const purged = gone.length > 0 ? await deps.purge(gone) : 0;
    await deps.record(notification.id, { sent, failed, purged });
    // Counts only: never an endpoint, a key or a phone number in the logs (INV-03).
    deps.log(
      `push ${notification.id} sent=${String(sent)} failed=${String(failed)} purged=${String(purged)}`,
    );
    totals.sent += sent;
    totals.failed += failed;
    totals.purged += purged;
  }
  return { status: 200, body: totals };
}
