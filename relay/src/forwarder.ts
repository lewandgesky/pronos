import { signRequest } from '../../supabase/functions/_shared/relay-signature.ts';
import type { Logger } from './logger.ts';
import type { RelayStore } from './store.ts';

/**
 * Forwards queued events to the Supabase Edge Function payment-webhook (§9): signed, retried after
 * 1 min, 5 min, 30 min, 2 h, then every 2 h; one alert when an event is still undelivered after
 * 24 h. Processing on the Supabase side is idempotent, so a duplicate delivery is harmless.
 */
const DELAYS_SECONDS = [60, 300, 1800, 7200];
export const STUCK_AFTER_SECONDS = 24 * 60 * 60;

/** Delay before the next attempt, given how many attempts have already failed. */
export function nextDelaySeconds(failedAttempts: number): number {
  return DELAYS_SECONDS[failedAttempts - 1] ?? 7200;
}

export interface ForwardDeps {
  fetch: typeof fetch;
  url: string;
  secret: string;
  logger: Logger;
}

export async function forwardDue(store: RelayStore, deps: ForwardDeps, now: number): Promise<void> {
  for (const item of store.due(now)) {
    let status: number | null;
    try {
      const res = await deps.fetch(deps.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(await signRequest(deps.secret, item.body, now)),
        },
        body: item.body,
      });
      status = res.status;
    } catch {
      status = null;
    }

    if (status !== null && status >= 200 && status < 300) {
      store.markDelivered(item.id, now, status);
      deps.logger.log('info', 'webhook_forwarded', {
        eventId: item.eventId,
        attempts: item.attempts + 1,
      });
      continue;
    }

    const failed = item.attempts + 1;
    store.markFailed(item.id, now + nextDelaySeconds(failed), status);
    deps.logger.log('warn', 'webhook_forward_failed', {
      eventId: item.eventId,
      status,
      attempts: failed,
    });
    if (!item.alerted && now - item.createdAt > STUCK_AFTER_SECONDS) {
      // Alert (§13 observability): an event is still not delivered after 24 h.
      deps.logger.log('error', 'webhook_forward_stuck', {
        eventId: item.eventId,
        attempts: failed,
      });
      store.markAlerted(item.id);
    }
  }
}
