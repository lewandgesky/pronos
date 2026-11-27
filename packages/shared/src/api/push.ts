import { z } from 'zod';

/** §8.1 POST /api/push/subscribe (M7): the browser PushSubscription, as `toJSON()` gives it. */
export const pushSubscribeInputSchema = z
  .object({
    subscription: z.object({
      endpoint: z.url().max(1024),
      expirationTime: z.number().nullable().optional(),
      keys: z.object({
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
      }),
    }),
    platform: z.enum(['android', 'ios', 'desktop', 'other']).default('other'),
  })
  .strict();
export type PushSubscribeInput = z.infer<typeof pushSubscribeInputSchema>;

export const pushUnsubscribeInputSchema = z.object({ endpoint: z.url().max(1024) }).strict();

/** What the service worker receives (encrypted end to end, RFC 8291). Never VIP content. */
export const pushPayloadSchema = z.object({
  title: z.string().max(80),
  body: z.string().max(240),
  url: z.string().regex(/^\/[A-Za-z0-9/_?=&.-]*$/),
  tag: z.string().max(64),
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;

/** Admin (§8.3 Notifications, super_admin and editor). */
export const NOTIFICATION_AUDIENCES = ['all', 'vip', 'free', 'expiring'] as const;
const i18nText = (max: number) =>
  z.object({ fr: z.string().trim().min(1).max(max), en: z.string().trim().min(1).max(max) });

export const createNotificationInputSchema = z.object({
  title: i18nText(80),
  body: i18nText(240),
  audience: z.enum(NOTIFICATION_AUDIENCES),
  scheduledAt: z.iso.datetime({ offset: true }).nullable(),
  url: z.string().regex(/^\/[A-Za-z0-9/_?=&.-]*$/),
});
export type CreateNotificationInput = z.infer<typeof createNotificationInputSchema>;

export const adminNotificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['new_tip', 'expiry_reminder', 'broadcast']),
  title: z.object({ fr: z.string(), en: z.string() }),
  body: z.object({ fr: z.string(), en: z.string() }),
  audience: z.string(),
  url: z.string(),
  scheduledAt: z.iso.datetime({ offset: true }).nullable(),
  sentAt: z.iso.datetime({ offset: true }).nullable(),
  delivery: z
    .object({ sent: z.number().int(), failed: z.number().int(), purged: z.number().int() })
    .nullable(),
});
export type AdminNotification = z.infer<typeof adminNotificationSchema>;
export const listNotificationsOutputSchema = z.object({
  notifications: z.array(adminNotificationSchema),
});
export const setTipNotifyInputSchema = z.object({ id: z.uuid(), notify: z.boolean() });

export const NOTIFICATION_ERROR_CODES = [
  'invalid_audience',
  'invalid_text',
  'invalid_url',
  'scheduled_in_past',
] as const;
