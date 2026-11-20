import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };
import fr from '../../messages/fr.json' with { type: 'json' };
import { ADMIN_MESSAGES, ERROR_CODES, errorKey } from './messages.ts';

describe('admin messages (ADR-10)', () => {
  it('French and English have the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
  });

  it('every API error code has a translated message in both languages', () => {
    for (const code of ERROR_CODES) {
      for (const locale of ['fr', 'en'] as const) {
        expect(ADMIN_MESSAGES[locale], `${locale} error.${code}`).toHaveProperty([`error.${code}`]);
      }
    }
  });

  it('unknown codes fall back to the generic message', () => {
    expect(errorKey('something internal')).toBe('error.internal_error');
    expect(errorKey('kickoff_too_soon')).toBe('error.kickoff_too_soon');
  });
});
