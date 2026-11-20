import { describe, expect, it, vi } from 'vitest';
import { createWhatsAppProof } from './whatsapp.ts';

const config = {
  phoneNumberId: '1234567890',
  accessToken: 'EAAG-test-token',
  template: 'recovery_code',
  language: 'fr',
  apiVersion: 'v26.0',
};

function fakeFetch(status = 200) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status })),
  );
}

describe('WhatsApp recovery code channel (O-05, Cloud API)', () => {
  it('sends the authentication template to the number, code in body and copy button', async () => {
    const fetchMock = fakeFetch();
    const proof = createWhatsAppProof(config, fetchMock);
    await proof.sendCode({ phone: '+237677123456', code: '042917', challengeId: 'c1' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://graph.facebook.com/v26.0/1234567890/messages');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer EAAG-test-token');
    expect(JSON.parse(init?.body as string)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '237677123456',
      type: 'template',
      template: {
        name: 'recovery_code',
        language: { code: 'fr' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: '042917' }] },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [{ type: 'text', text: '042917' }],
          },
        ],
      },
    });
  });

  it('fails on a non-2xx answer without leaking the token, number or code', async () => {
    const proof = createWhatsAppProof(config, fakeFetch(401));
    const error = await proof
      .sendCode({ phone: '+237677123456', code: '042917', challengeId: 'c1' })
      .then(
        () => null,
        (e: unknown) => e as Error,
      );
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain('401');
    for (const secret of ['EAAG-test-token', '677123456', '042917']) {
      expect(error?.message).not.toContain(secret);
    }
  });
});
