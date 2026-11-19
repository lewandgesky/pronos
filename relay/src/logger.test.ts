import { describe, expect, it } from 'vitest';
import { createLogger, redact } from './logger.ts';

describe('logger redaction (INV-03, INV-09)', () => {
  it('redacts sensitive keys and phone-looking strings', () => {
    const lines: string[] = [];
    createLogger((line) => lines.push(line)).log('info', 'payment_created', {
      orderId: 'abc',
      phone: '+237600000000',
      note: 'customer +237611111111 paid',
      headers: { authorization: 'Bearer xyz', 'x-signature': 'deadbeef' },
    });
    const line = lines[0] ?? '';
    expect(line).not.toContain('600000000');
    expect(line).not.toContain('611111111');
    expect(line).not.toContain('xyz');
    expect(line).not.toContain('deadbeef');
    expect(line).toContain('"orderId":"abc"');
  });

  it('leaves non-sensitive primitives alone', () => {
    expect(redact({ amountXaf: 600, status: 'confirmed' })).toEqual({
      amountXaf: 600,
      status: 'confirmed',
    });
  });
});
