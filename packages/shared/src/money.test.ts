import { describe, expect, it } from 'vitest';
import { InvalidAmountError, xaf } from './money.ts';

describe('xaf (INV-10)', () => {
  it('accepts non-negative integers', () => {
    expect(xaf(0)).toBe(0);
    expect(xaf(600)).toBe(600);
    expect(xaf(2000)).toBe(2000);
  });

  it.each([0.5, 599.99, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'rejects %s',
    (value) => {
      expect(() => xaf(value)).toThrow(InvalidAmountError);
    },
  );
});
