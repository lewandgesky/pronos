import { z } from 'zod';
import { getServiceDb, rpc } from '../db.ts';
import { getWebEnv } from '../env.ts';
import type { DispatchDeps, DueNotification, PushTarget, SubscribeDeps } from './handlers.ts';
import { b64urlDecode, encryptPayload, vapidAuthorization } from './webpush.ts';

/**
 * Real adapters of the push routes (server only). Null when Web Push is not configured (no VAPID
 * keys) or in the in-memory demo mode: the routes then answer 503.
 */
function pushConfig() {
  const env = getWebEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) return null;
  if (!env.PUSH_DISPATCH_SECRET) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT,
    secret: env.PUSH_DISPATCH_SECRET,
  };
}

/** The public VAPID key for `pushManager.subscribe` (public by design), or null when off. */
export function getPushPublicKey(): string | null {
  return getServiceDb() ? (pushConfig()?.publicKey ?? null) : null;
}

export function getSubscribeDeps(): SubscribeDeps | null {
  const db = getServiceDb();
  if (!db || !pushConfig()) return null;
  return {
    subscribe: async (s) =>
      z.boolean().parse(
        await rpc(db, 'fn_push_subscribe', {
          p_session: s.sessionId,
          p_endpoint: s.endpoint,
          p_p256dh: s.p256dh,
          p_auth: s.auth,
          p_platform: s.platform,
          p_locale: s.locale,
        }),
      ),
    unsubscribe: async (endpoint) => {
      await rpc(db, 'fn_push_unsubscribe', { p_endpoint: endpoint });
    },
  };
}

const i18n = z.object({ fr: z.string(), en: z.string() });
const dueSchema = z.array(
  z.object({ id: z.string(), title: i18n, body: i18n, url: z.string() }).loose(),
);
const targetSchema = z.array(
  z.object({
    id: z.string(),
    endpoint: z.string(),
    p256dh: z.string(),
    auth: z.string(),
    locale: z.enum(['fr', 'en']),
  }),
);

/** A day: a reminder or a new tip announced later than that is no longer useful. */
const TTL_SECONDS = 24 * 3600;

export function getDispatchDeps(): DispatchDeps | null {
  const db = getServiceDb();
  const config = pushConfig();
  if (!db || !config) return null;
  return {
    secret: config.secret,
    claimDue: async (limit): Promise<DueNotification[]> =>
      dueSchema
        .parse(await rpc(db, 'fn_push_claim_due', { p_limit: limit }))
        .map(({ id, title, body, url }) => ({ id, title, body, url })),
    targets: async (id): Promise<PushTarget[]> =>
      targetSchema.parse(await rpc(db, 'fn_notification_targets', { p_notification: id })),
    send: async (target, payload) => {
      const body = await encryptPayload({
        plaintext: new TextEncoder().encode(JSON.stringify(payload)),
        uaPublic: b64urlDecode(target.p256dh),
        authSecret: b64urlDecode(target.auth),
      });
      const res = await fetch(target.endpoint, {
        method: 'POST',
        headers: {
          authorization: await vapidAuthorization({
            endpoint: target.endpoint,
            subject: config.subject,
            publicKey: config.publicKey,
            privateKey: config.privateKey,
          }),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(TTL_SECONDS),
          urgency: 'normal',
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      return res.status;
    },
    purge: async (ids) =>
      z
        .number()
        .int()
        .parse(await rpc(db, 'fn_push_purge', { p_ids: ids })),
    record: async (id, counts) => {
      await rpc(db, 'fn_push_record_delivery', {
        p_notification: id,
        p_sent: counts.sent,
        p_failed: counts.failed,
        p_purged: counts.purged,
      });
    },
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
  };
}
