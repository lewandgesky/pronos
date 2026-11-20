import type { PaymentProvider } from '@pronostics/shared';
import { PROVIDER } from '../../supabase/functions/_shared/payment-webhook.ts';
import type { RelayStore } from './store.ts';

/**
 * A provider webhook only tells us "something happened to token X". It is never trusted (§9):
 * the order comes from our own store, the status and amount from verifyPayment. Pending payments
 * are not forwarded. The queued event carries no phone number (INV-03).
 */
export type WebhookOutcome = 'queued' | 'duplicate' | 'pending' | 'unknown';

export async function processProviderWebhook(
  store: RelayStore,
  provider: PaymentProvider,
  providerRef: string,
  now: number,
): Promise<WebhookOutcome> {
  const order = store.orderFor(providerRef);
  if (!order) return 'unknown';

  const verified = await provider.verifyPayment(providerRef);
  if (verified.status === 'pending') return 'pending';

  const queued = store.enqueue(
    {
      eventId: `${PROVIDER}:${providerRef}:${verified.status}`,
      orderId: order.orderId,
      providerRef,
      status: verified.status,
      amountXaf: verified.amountXaf,
    },
    now,
  );
  return queued ? 'queued' : 'duplicate';
}
