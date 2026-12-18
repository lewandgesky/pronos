import { describe, expect, it } from 'vitest';
import { evaluateOpsHealth, handleOpsHealth, type OpsMetrics } from './health.ts';

const SECRET = 'o'.repeat(40);
const QUIET: OpsMetrics = {
  pendingStale: 0,
  pendingWithoutRef: 0,
  webhookErrors24h: 0,
  webhookUnprocessed: 0,
  anomalies24h: 0,
  confirmed24h: 40,
  failed24h: 3,
  expired24h: 25,
};

describe('evaluateOpsHealth (§13 alerts)', () => {
  it('stays quiet on a normal day (abandoned orders that expire are not failures)', () => {
    expect(evaluateOpsHealth(QUIET)).toEqual([]);
  });

  it('raises one alert per symptom', () => {
    expect(evaluateOpsHealth({ ...QUIET, pendingStale: 1 })).toEqual(['expire_job_stuck']);
    expect(evaluateOpsHealth({ ...QUIET, pendingWithoutRef: 2 })).toEqual([]);
    expect(evaluateOpsHealth({ ...QUIET, pendingWithoutRef: 3 })).toEqual(['fapshi_unreachable']);
    expect(evaluateOpsHealth({ ...QUIET, webhookErrors24h: 1 })).toEqual(['webhook_errors']);
    expect(evaluateOpsHealth({ ...QUIET, webhookUnprocessed: 1 })).toEqual(['webhook_stuck']);
    expect(evaluateOpsHealth({ ...QUIET, anomalies24h: 1 })).toEqual(['payment_anomalies']);
  });

  it('alerts on a failure rate above 30 % once there are at least 10 decided payments', () => {
    expect(evaluateOpsHealth({ ...QUIET, confirmed24h: 6, failed24h: 4 })).toEqual([
      'payment_failure_rate',
    ]);
    expect(evaluateOpsHealth({ ...QUIET, confirmed24h: 7, failed24h: 3 })).toEqual([]);
    expect(evaluateOpsHealth({ ...QUIET, confirmed24h: 1, failed24h: 8 })).toEqual([]);
  });
});

describe('GET /api/ops/health', () => {
  const deps = (metrics: unknown) => ({ secret: SECRET, metrics: () => Promise.resolve(metrics) });

  it('needs the secret', async () => {
    for (const auth of [null, 'Bearer nope', SECRET])
      expect((await handleOpsHealth(deps(QUIET), auth)).status).toBe(401);
    const weak = { secret: 'short', metrics: () => Promise.resolve(QUIET) };
    expect((await handleOpsHealth(weak, 'Bearer short')).status).toBe(401);
  });

  it('answers 200 when quiet and 503 with the alert codes otherwise', async () => {
    const ok = await handleOpsHealth(deps(QUIET), `Bearer ${SECRET}`);
    expect(ok).toMatchObject({ status: 200, body: { status: 'ok' } });
    const bad = await handleOpsHealth(deps({ ...QUIET, webhookErrors24h: 2 }), `Bearer ${SECRET}`);
    expect(bad).toMatchObject({
      status: 503,
      body: { status: 'alert', alerts: ['webhook_errors'] },
    });
  });

  it('treats an unreachable or malformed database answer as an alert', async () => {
    const down = { secret: SECRET, metrics: () => Promise.reject(new Error('down')) };
    expect(await handleOpsHealth(down, `Bearer ${SECRET}`)).toMatchObject({
      status: 503,
      body: { alerts: ['database_unreachable'] },
    });
    expect((await handleOpsHealth(deps({ nope: 1 }), `Bearer ${SECRET}`)).status).toBe(503);
  });
});
