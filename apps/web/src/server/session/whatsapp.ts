import type { ProofProvider } from './handlers.ts';

/**
 * Recovery code over WhatsApp (O-05, decided 2026-11-20), via Meta's WhatsApp Cloud API.
 * Uses an approved "authentication" template whose body is the code and whose copy-code button
 * carries it too. The template (name + language) is created in WhatsApp Manager beforehand.
 */
export interface WhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  template: string;
  language: string;
  apiVersion: string;
}

const TIMEOUT_MS = 10_000;

export function createWhatsAppProof(
  config: WhatsAppConfig,
  fetchImpl: typeof fetch = fetch,
): ProofProvider {
  const url = `https://graph.facebook.com/${config.apiVersion}/${encodeURIComponent(config.phoneNumberId)}/messages`;
  return {
    async sendCode({ phone, code }) {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${config.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          // E.164 without the "+", as the Cloud API expects.
          to: phone.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: config.template,
            language: { code: config.language },
            components: [
              { type: 'body', parameters: [{ type: 'text', text: code }] },
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: code }],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Never put the token, number or code in the error (logs).
      if (!res.ok) throw new Error(`whatsapp send failed (${String(res.status)})`);
    },
  };
}
