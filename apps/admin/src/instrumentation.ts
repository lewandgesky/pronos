/**
 * Runs once when the server starts: refuse to boot with an invalid environment (ADR-13, §5).
 * Next only logs errors thrown here and keeps serving, so the process exits explicitly.
 * Only variable names are printed, never values (INV-09).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getAdminEnv } = await import('./server/env.ts');
  try {
    getAdminEnv();
  } catch (error) {
    process.stderr.write(`admin: refusing to start: ${(error as Error).message}\n`);
    process.exit(1);
  }
}
