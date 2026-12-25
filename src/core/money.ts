/**
 * Monetary values are always stored as whole integer paise (INR 1 = 100 paise)
 * to eliminate floating-point rounding defects (SRS §8.2).
 */
export type Paise = number;

export function toPaise(rupees: number): Paise {
  if (!Number.isFinite(rupees)) {
    throw new RangeError(`Expected finite rupee amount, got ${String(rupees)}`);
  }
  return Math.round(rupees * 100);
}

export function toRupees(paise: Paise): number {
  return paise / 100;
}

export function assertNonNegativeInt(value: number, label: string): Paise {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(
      `${label} must be a non-negative integer paise value, got ${String(value)}`,
    );
  }
  return value;
}

export function sumPaise(values: readonly Paise[]): Paise {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

export interface FormatINROptions {
  /** Force two decimal places even for whole rupee amounts. */
  showDecimals?: boolean;
  /** Use "INR " prefix instead of the rupee symbol (useful for plain logs/tests). */
  ascii?: boolean;
}

const wholeFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

const decimalFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(paise: Paise, options: FormatINROptions = {}): string {
  const isNegative = paise < 0;
  const absPaise = Math.abs(Math.round(paise));
  const hasSubRupee = absPaise % 100 !== 0;
  const rupees = absPaise / 100;
  const formatted =
    options.showDecimals || hasSubRupee
      ? decimalFormatter.format(rupees)
      : wholeFormatter.format(rupees);
  const symbol = options.ascii ? 'INR ' : '₹';
  return isNegative ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}
