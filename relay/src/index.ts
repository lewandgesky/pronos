import { EnvValidationError } from '@pronostics/shared';
import { loadRelayEnv } from './env.ts';
import { forwardDue } from './forwarder.ts';
import { createLogger } from './logger.ts';
import { MockPaymentProvider } from './provider/mock.ts';
import { MoneyFusionProvider } from './provider/moneyfusion.ts';
import { createRelayServer } from './server.ts';
import { RelayStore } from './store.ts';

const logger = createLogger();
const FORWARD_EVERY_MS = 15_000;

try {
  const env = loadRelayEnv(process.env);
  const mockMode = env.PAYMENT_PROVIDER === 'mock';
  const provider = mockMode
    ? new MockPaymentProvider({ paymentBaseUrl: `${env.RELAY_PUBLIC_URL}/mock/pay` })
    : new MoneyFusionProvider({
        apiUrl: env.MONEYFUSION_API_URL ?? '',
        statusUrl: env.MONEYFUSION_STATUS_URL,
      });
  const store = new RelayStore(env.RELAY_STORE_PATH);
  const app = createRelayServer({
    provider,
    store,
    logger,
    secret: env.RELAY_SHARED_SECRET,
    publicUrl: env.RELAY_PUBLIC_URL,
    mockMode,
  });

  const forward = () => {
    forwardDue(
      store,
      { fetch, url: env.SUPABASE_WEBHOOK_URL, secret: env.RELAY_SHARED_SECRET, logger },
      Math.floor(Date.now() / 1000),
    ).catch(() => {
      logger.log('error', 'forwarder_crashed');
    });
  };
  setInterval(forward, FORWARD_EVERY_MS).unref();

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  logger.log('info', 'relay_started', { port: env.PORT, provider: env.PAYMENT_PROVIDER });
} catch (error) {
  if (error instanceof EnvValidationError) {
    logger.log('error', 'relay_env_invalid', { variables: error.variables });
    process.exit(1);
  }
  throw error;
}
