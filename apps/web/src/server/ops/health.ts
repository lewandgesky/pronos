import { z } from 'zod';

/**
 * Operational health (§13, M8, Q-50): the alerting job (GitHub Actions, every 15 minutes) calls
 * GET /api/ops/health with `Authorization: Bearer OPS_HEALTH_SECRET`. 200 = all good; 503 = at
 * least one alert, which fails the job and makes GitHub e-mail the owner. Counts only, no
 * personal data (INV-03). Thresholds are documented in docs/runbooks/alerts.md.
 */
export const opsMetricsSchema = z.object({
  pendingStale: z.number().int().nonnegative(),
  pendingWithoutRef: z.number().int().nonnegative(),
  webhookErrors24h: z.number().int().nonnegative(),
  webhookUnprocessed: z.number().int().nonnegative(),
  anomalies24h: z.number().int().nonnegative(),
  confirmed24h: z.number().int().nonnegative(),
  failed24h: z.number().int().nonnegative(),
  expired24h: z.number().int().nonnegative(),
});
export type OpsMetrics = z.infer<typeof opsMetricsSchema>;

export type OpsAlert =
  | 'expire_job_stuck'
  | 'fapshi_unreachable'
  | 'webhook_errors'
  | 'webhook_stuck'
  | 'payment_anomalies'
  | 'payment_failure_rate';

/** Below this many decided payments in 24 h, a failure rate means nothing. */
export const FAILURE_RATE_MIN_SAMPLE = 10;
export const FAILURE_RATE_MAX = 0.3;
export const FAPSHI_UNREACHABLE_MIN = 3;

export function evaluateOpsHealth(m: OpsMetrics): OpsAlert[] {
  const alerts: OpsAlert[] = [];
  if (m.pendingStale > 0) alerts.push('expire_job_stuck');
  if (m.pendingWithoutRef >= FAPSHI_UNREACHABLE_MIN) alerts.push('fapshi_unreachable');
  if (m.webhookErrors24h > 0) alerts.push('webhook_errors');
  if (m.webhookUnprocessed > 0) alerts.push('webhook_stuck');
  if (m.anomalies24h > 0) alerts.push('payment_anomalies');
  const decided = m.confirmed24h + m.failed24h;
  if (decided >= FAILURE_RATE_MIN_SAMPLE && m.failed24h / decided > FAILURE_RATE_MAX) {
    alerts.push('payment_failure_rate');
  }
  return alerts;
}

export interface OpsDeps {
  secret: string;
  metrics(): Promise<unknown>;
}

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleOpsHealth(
  deps: OpsDeps,
  authorization: string | null,
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (deps.secret.length < 32 || !sameSecret(authorization ?? '', `Bearer ${deps.secret}`)) {
    return { status: 401, body: { error: { code: 'unauthorized', message: 'Unauthorized' } } };
  }
  let metrics: OpsMetrics;
  try {
    metrics = opsMetricsSchema.parse(await deps.metrics());
  } catch {
    // The database itself is unreachable: that is an alert too.
    return { status: 503, body: { status: 'alert', alerts: ['database_unreachable'] } };
  }
  const alerts = evaluateOpsHealth(metrics);
  return alerts.length === 0
    ? { status: 200, body: { status: 'ok', metrics } }
    : { status: 503, body: { status: 'alert', alerts, metrics } };
}
