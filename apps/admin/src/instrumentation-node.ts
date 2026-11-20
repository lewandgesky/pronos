import { getAdminEnv } from './server/env.ts';

/**
 * Node-only startup check (imported by instrumentation.ts when NEXT_RUNTIME is "nodejs"):
 * refuse to boot with an invalid environment (ADR-13, §5). Next only logs errors thrown during
 * instrumentation and keeps serving, so the process exits explicitly. Names only, no values.
 */
try {
  getAdminEnv();
} catch (error) {
  process.stderr.write(`admin: refusing to start: ${(error as Error).message}\n`);
  process.exit(1);
}
