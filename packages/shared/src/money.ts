/**
 * ADR-07 / INV-10: money is always an integer amount of XAF (FCFA). Never a float.
 * The brand makes it impossible to pass an unchecked number where an amount is expected.
 */
export type Xaf = number & { readonly __brand: 'Xaf' };

export class InvalidAmountError extends Error {
  constructor(value: unknown) {
    super(`Invalid XAF amount: ${String(value)}`);
    this.name = 'InvalidAmountError';
  }
}

/** Validates and brands an amount. Rejects floats, negatives, NaN and unsafe integers. */
export function xaf(value: number): Xaf {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new InvalidAmountError(value);
  }
  return value as Xaf;
}
