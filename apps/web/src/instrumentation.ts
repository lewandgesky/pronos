/** Runs once when the server starts: refuse to boot with an invalid environment (ADR-13). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getWebEnv } = await import('./server/env.ts');
    getWebEnv();
  }
}
