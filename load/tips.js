// k6 load test (M8, Q-48): the cached public read GET /api/tips of a free section.
// Target: 200 requests/s for 2 minutes, p95 < 300 ms, < 0.1 % errors.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3300';

export const options = {
  scenarios: {
    tips: {
      executor: 'constant-arrival-rate',
      rate: 200,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 50,
      maxVUs: 300,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.001'],
  },
};

const SECTIONS = ['favorite-tips', 'football-tips', 'favorite-combo-tips'];

export default function () {
  const section = SECTIONS[Math.floor(Math.random() * SECTIONS.length)];
  const res = http.get(`${BASE}/api/tips?section=${section}`, { tags: { name: 'GET /api/tips' } });
  check(res, { 'status 200': (r) => r.status === 200 });
}
