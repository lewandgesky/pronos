import type { PaymentProvider } from '@pronostics/shared';
import { apiError } from '@pronostics/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ReplayGuard, verifyRequest } from '../../supabase/functions/_shared/relay-signature.ts';
import type { Logger } from './logger.ts';
import { MockPaymentProvider } from './provider/mock.ts';
import type { RelayStore } from './store.ts';
import { processProviderWebhook } from './webhook.ts';

/**
 * Relay HTTP API (§9), behind a fixed IP:
 * - POST /payments: from the Edge Function payment-create, signed (HMAC, 5 min, no replay);
 * - POST /webhooks/moneyfusion: from the provider, answered 200 at once, then re-verified;
 * - GET /healthz;
 * - /mock/pay (mock provider only): a test payment page that triggers the webhooks.
 * The relay holds neither service_role nor any database access.
 */
export interface RelayServerOptions {
  provider: PaymentProvider;
  store: RelayStore;
  logger: Logger;
  secret: string;
  publicUrl: string;
  mockMode: boolean;
  /** Unix seconds (injectable for tests). */
  now?: () => number;
}

const BODY_LIMIT = 16 * 1024;

const createSchema = z
  .object({
    orderId: z.uuid(),
    amountXaf: z.number().int().positive(),
    phone: z.string().regex(/^\+2376\d{8}$/),
    returnUrl: z.url(),
  })
  .strict();

const webhookSchema = z.object({ tokenPay: z.string().min(1).max(200) });

export function createRelayServer(options: RelayServerOptions): FastifyInstance {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const replays = new ReplayGuard();
  const app = Fastify({ logger: false, bodyLimit: BODY_LIMIT });

  // Keep the raw body: the signature covers the exact bytes.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    done(null, body);
  });
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body, done) => {
      done(null, body);
    },
  );

  app.get('/healthz', () => ({ ok: true }));

  app.post('/payments', async (req, reply) => {
    const raw = typeof req.body === 'string' ? req.body : '';
    const headers = {
      'x-timestamp': req.headers['x-timestamp'] as string | undefined,
      'x-signature': req.headers['x-signature'] as string | undefined,
    };
    const verified = await verifyRequest(options.secret, raw, headers, now());
    if (!verified.ok || !replays.firstSeen(headers['x-signature'] ?? '', now())) {
      options.logger.log('warn', 'relay_signature_rejected', {
        reason: verified.ok ? 'replay' : verified.reason,
      });
      return reply.code(401).send(apiError('unauthorized', 'Unauthorized'));
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return reply.code(400).send(apiError('invalid_request', 'Invalid request'));
    }
    const input = createSchema.safeParse(json);
    if (!input.success) return reply.code(400).send(apiError('invalid_request', 'Invalid request'));

    try {
      const created = await options.provider.createPayment({
        orderId: input.data.orderId,
        amountXaf: input.data.amountXaf,
        phone: input.data.phone,
        returnUrl: input.data.returnUrl,
        webhookUrl: `${options.publicUrl}/webhooks/moneyfusion`,
        metadata: {},
      });
      options.store.rememberPayment(
        created.providerRef,
        input.data.orderId,
        input.data.amountXaf,
        now(),
      );
      options.logger.log('info', 'payment_created', {
        orderId: input.data.orderId,
        providerRef: created.providerRef,
      });
      return created;
    } catch {
      options.logger.log('error', 'payment_create_failed', { orderId: input.data.orderId });
      return reply.code(502).send(apiError('provider_unavailable', 'Provider unavailable'));
    }
  });

  const handleWebhook = (providerRef: string) => {
    processProviderWebhook(options.store, options.provider, providerRef, now())
      .then((outcome) => {
        options.logger.log('info', 'provider_webhook_processed', { providerRef, outcome });
      })
      .catch(() => {
        // Not lost for good: the provider repeats notifications and reconcile-payments (M8)
        // compares pending orders with the provider.
        options.logger.log('error', 'provider_webhook_failed', { providerRef });
      });
  };

  app.post('/webhooks/moneyfusion', (req, reply) => {
    let json: unknown;
    try {
      json = typeof req.body === 'string' ? JSON.parse(req.body) : null;
    } catch {
      json = null;
    }
    const parsed = webhookSchema.safeParse(json);
    if (!parsed.success)
      return reply.code(400).send(apiError('invalid_request', 'Invalid request'));
    // Answer fast (§9), process after: the body itself is never trusted.
    handleWebhook(parsed.data.tokenPay);
    return reply.code(200).send({ received: true });
  });

  if (options.mockMode && options.provider instanceof MockPaymentProvider) {
    const mock = options.provider;
    const returnSchema = z.url().refine((u) => /^https?:/.test(u));

    app.get('/mock/pay', (req, reply) => {
      const query = req.query as Record<string, string | undefined>;
      const ref = query['ref'] ?? '';
      const back = query['return'] ?? '';
      if (!/^mock_[0-9a-f-]{36}$/.test(ref) || !returnSchema.safeParse(back).success) {
        return reply.code(400).send(apiError('invalid_request', 'Invalid request'));
      }
      // Test-only page, never served with the real provider.
      return reply
        .type('text/html; charset=utf-8')
        .send(
          `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Mock payment</title></head>` +
            `<body><h1>Mock Mobile Money</h1><form method="post" action="/mock/pay/complete">` +
            `<input type="hidden" name="ref" value="${ref}"><input type="hidden" name="return" value="${encodeURI(back)}">` +
            `<button type="submit">Pay</button></form></body></html>`,
        );
    });

    app.post('/mock/pay/complete', async (req, reply) => {
      const form = new URLSearchParams(typeof req.body === 'string' ? req.body : '');
      const ref = form.get('ref') ?? '';
      const back = form.get('return') ?? '';
      if (!options.store.orderFor(ref) || !returnSchema.safeParse(back).success) {
        return reply.code(400).send(apiError('invalid_request', 'Invalid request'));
      }
      for (let i = 0; i < mock.webhookDeliveries(ref); i += 1) {
        await processProviderWebhook(options.store, mock, ref, now());
      }
      return reply.redirect(back, 303);
    });
  }

  return app;
}
