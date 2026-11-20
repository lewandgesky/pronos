/** Runs once when the server starts (see instrumentation-node.ts for the environment check). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node.ts');
  }
}
