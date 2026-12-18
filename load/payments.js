// k6 load test (M8, Q-48): payment creation through the BFF, Fapshi mock behind the Edge Function.
// Target: 20 creations/s for 1 minute, p95 < 800 ms, < 0.1 % errors.
// Each iteration is a different visitor (own IP through X-Forwarded-For, as set by the hosting
// proxy in production, and own number), so the per-IP and per-number limits (§8) do not apply.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3300';

export const options = {
  scenarios: {
    create: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 30,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.001'],
  },
};

export default function () {
  // One number per iteration: 69 + 6 digits + 5 (never one of the sandbox failing numbers).
  const n = (__VU * 10000 + __ITER) % 1000000;
  const phone = `69${String(n).padStart(6, '0')}5`;
  const ip = `10.${__VU % 250}.${Math.floor(__ITER / 250) % 250}.${__ITER % 250}`;
  const res = http.post(`${BASE}/api/payments`, JSON.stringify({ phone, plan: 'weekly' }), {
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'pronostics',
      origin: BASE,
      'x-forwarded-for': ip,
    },
    tags: { name: 'POST /api/payments' },
  });
  check(res, { 'status 201 or 200': (r) => r.status === 201 || r.status === 200 });
}
