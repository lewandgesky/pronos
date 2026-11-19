import { EnvValidationError } from '@pronostics/shared';
import { loadRelayEnv } from './env.ts';
import { createLogger } from './logger.ts';
import { createRelayServer } from './server.ts';

const logger = createLogger();

try {
  const env = loadRelayEnv(process.env);
  const server = createRelayServer(logger);
  server.listen(env.PORT, () => {
    logger.log('info', 'relay_started', { port: env.PORT, provider: env.PAYMENT_PROVIDER });
  });
} catch (error) {
  if (error instanceof EnvValidationError) {
    logger.log('error', 'relay_env_invalid', { variables: error.variables });
    process.exit(1);
  }
  throw error;
}
