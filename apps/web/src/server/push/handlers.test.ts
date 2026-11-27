import { describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../session/access.ts';
import {
  handlePushDispatch,
  handlePushSubscribe,
  handlePushUnsubscribe,
  isAllowedEndpoint,
  type DispatchDeps,
  type PushTarget,
  type SubscribeDeps,
} from './handlers.ts';

const SESSION = '00000000-0000-4000-8000-0000000000aa';
const ok: Viewer = { hasVipAccess: true, status: 'ok', sessionId: SESSION };
const P256DH =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const body = {
  subscription: {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    expirationTime: null,
    keys: { p256dh: P256DH, auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  },
  platform: 'android',
};

function subscribeDeps(result = true) {
  const subscribe = vi.fn((..._args: unknown[]) => Promise.resolve(result));
  const unsubscribe = vi.fn((..._args: unknown[]) => Promise.resolve());
  const deps: SubscribeDeps = { subscribe, unsubscribe };
  return { deps, subscribe, unsubscribe };
}

describe('POST /api/push/subscribe (§8.1)', () => {
  it('registers the endpoint of a device session -> 204', async () => {
    const { deps, subscribe } = subscribeDeps();
    const res = await handlePushSubscribe(deps, ok, body, 'en');
    expect(res.status).toBe(204);
    expect(subscribe).toHaveBeenCalledWith({
      sessionId: SESSION,
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      p256dh: P256DH,
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      platform: 'android',
      locale: 'en',
    });
  });

  it('an expired subscriber may still subscribe (J-0 reminders, renewal offers)', async () => {
    const { deps } = subscribeDeps();
    const res = await handlePushSubscribe(deps, { ...ok, status: 'expired' }, body, 'fr');
    expect(res.status).toBe(204);
  });

  it('401 without a session, or with a revoked or banned one', async () => {
    for (const viewer of [
      { hasVipAccess: false, status: 'anonymous' } as Viewer,
      { ...ok, status: 'revoked' } as Viewer,
      { ...ok, status: 'banned' } as Viewer,
    ]) {
      const { deps, subscribe } = subscribeDeps();
      expect((await handlePushSubscribe(deps, viewer, body, 'fr')).status).toBe(401);
      expect(subscribe).not.toHaveBeenCalled();
    }
  });

  it('SSRF guard: only known push services, over https', async () => {
    const { deps, subscribe } = subscribeDeps();
    for (const endpoint of [
      'https://evil.example/push',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.example/x',
    ]) {
      const res = await handlePushSubscribe(
        deps,
        ok,
        { ...body, subscription: { ...body.subscription, endpoint } },
        'fr',
      );
      expect(res.status, endpoint).toBe(422);
    }
    expect(subscribe).not.toHaveBeenCalled();
    expect(isAllowedEndpoint('https://web.push.apple.com/QGuQ')).toBe(true);
    expect(isAllowedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
  });

  it('400 on a malformed subscription', async () => {
    const { deps } = subscribeDeps();
    const res = await handlePushSubscribe(deps, ok, { subscription: { endpoint: 'x' } }, 'fr');
    expect(res.status).toBe(400);
  });

  it('unsubscribe -> 204', async () => {
    const { deps, unsubscribe } = subscribeDeps();
    const res = await handlePushUnsubscribe(deps, ok, { endpoint: body.subscription.endpoint });
    expect(res.status).toBe(204);
    expect(unsubscribe).toHaveBeenCalledWith(body.subscription.endpoint);
  });
});

describe('POST /api/push/dispatch (pg_cron, every minute)', () => {
  const SECRET = 's'.repeat(40);
  const target = (id: string, locale: 'fr' | 'en' = 'fr'): PushTarget => ({
    id,
    endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
    p256dh: P256DH,
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    locale,
  });

  function dispatchDeps(statuses: Record<string, number>) {
    const lines: string[] = [];
    const send = vi.fn((t: PushTarget, _payload: unknown) =>
      Promise.resolve(statuses[t.id] ?? 201),
    );
    const purge = vi.fn((ids: string[]) => Promise.resolve(ids.length));
    const record = vi.fn((..._args: unknown[]) => Promise.resolve());
    const targets = vi.fn((id: string) =>
      Promise.resolve(
        id === 'n-vip' ? [target('a'), target('b', 'en'), target('gone'), target('old')] : [],
      ),
    );
    const deps: DispatchDeps = {
      secret: SECRET,
      claimDue: () =>
        Promise.resolve([
          {
            id: 'n-vip',
            title: { fr: 'Nouveau prono', en: 'New tip' },
            body: { fr: 'Section', en: 'Section' },
            url: '/s/special-vip',
          },
        ]),
      targets,
      send,
      purge,
      record,
      log: (line) => lines.push(line),
    };
    return { deps, send, purge, record, targets, lines };
  }

  it('refuses a call without the shared secret', async () => {
    const { deps, send } = dispatchDeps({});
    expect((await handlePushDispatch(deps, null)).status).toBe(401);
    expect((await handlePushDispatch(deps, 'Bearer wrong')).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends to the audience only, in each target language', async () => {
    const { deps, send, targets } = dispatchDeps({});
    const res = await handlePushDispatch(deps, `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(targets).toHaveBeenCalledWith('n-vip');
    expect(send.mock.calls.map(([t]) => t.id)).toEqual(['a', 'b', 'gone', 'old']);
    expect(send.mock.calls[1]?.[1]).toEqual({
      title: 'New tip',
      body: 'Section',
      url: '/s/special-vip',
      tag: 'n-vip',
    });
  });

  it('purges endpoints answered 404 or 410, keeps the others, records counts', async () => {
    const { deps, purge, record } = dispatchDeps({ gone: 410, old: 404, b: 500 });
    const res = await handlePushDispatch(deps, `Bearer ${SECRET}`);
    expect(purge).toHaveBeenCalledWith(['gone', 'old']);
    expect(record).toHaveBeenCalledWith('n-vip', { sent: 1, failed: 3, purged: 2 });
    expect(res.body).toEqual({ notifications: 1, sent: 1, failed: 3, purged: 2 });
  });

  it('INV-03: logs carry counts only, no endpoint or key', async () => {
    const { deps, lines } = dispatchDeps({});
    await handlePushDispatch(deps, `Bearer ${SECRET}`);
    expect(lines.join('\n')).not.toMatch(/fcm|googleapis|BCVx|BTBZ/);
  });
});
