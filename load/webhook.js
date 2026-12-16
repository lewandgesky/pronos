// k6 load test (M8, Q-48): the Fapshi webhook replayed 50 times per second for 1 minute on one
// paid order. Target: p95 < 500 ms, no error, and a single activation (checked afterwards in SQL
// by the CI job: the subscription grows by 7 days once, one webhook event is stored).
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3300';
const FUNCTIONS = __ENV.FUNCTIONS_URL || 'http://127.0.0.1:54321/functions/v1';
const SECRET = __ENV.FAPSHI_WEBHOOK_SECRET;

export const options = {
  scenarios: {
    replay: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 50,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.001'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE}/api/payments`,
    JSON.stringify({ phone: '690000000', plan: 'weekly' }),
    {
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'pronostics',
        origin: BASE,
        'x-forwarded-for': '10.255.0.1',
      },
    },
  );
  const orderId = res.json('orderId');
  if (!orderId) throw new Error(`order creation failed: HTTP ${res.status}`);
  console.log(`LOAD_WEBHOOK_ORDER=${orderId}`);
  // The mock provider encodes the outcome in the transaction id (supabase/functions/_shared/fapshi.ts).
  return { transId: `mock_ok_600_${orderId}` };
}

export default function (data) {
  const res = http.post(
    `${FUNCTIONS}/payment-webhook`,
    JSON.stringify({ transId: data.transId, status: 'SUCCESSFUL' }),
    {
      headers: { 'content-type': 'application/json', 'x-wh-secret': SECRET },
      tags: { name: 'POST payment-webhook' },
    },
  );
  check(res, { 'status 200': (r) => r.status === 200 });
}
