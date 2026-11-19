import { createServer, type Server } from 'node:http';
import { apiError } from '@pronostics/shared';
import type { Logger } from './logger.ts';

/**
 * M0 skeleton. Payment creation and webhook reception arrive in M3 (§9, §14).
 * For now: GET /healthz only; everything else is a normalized 404.
 */
export function createRelayServer(logger: Logger): Server {
  return createServer((req, res) => {
    const json = (status: number, body: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && req.url === '/healthz') {
      json(200, { ok: true });
      return;
    }

    logger.log('info', 'route_not_found', { method: req.method, path: req.url?.split('?')[0] });
    json(404, apiError('not_found', 'Not found'));
  });
}
