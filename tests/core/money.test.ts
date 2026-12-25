import { describe, expect, it } from 'vitest';
import { assertNonNegativeInt, formatINR, sumPaise, toPaise, toRupees } from '@/core';

describe('money helpers', () => {
  it('converts rupees to whole paise without floating-point drift', () => {
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toRupees(1999)).toBe(19.99);
  });

  it('rejects non-finite inputs', () => {
    expect(() => toPaise(Number.NaN)).toThrow(RangeError);
    expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('validates non-negative integer paise', () => {
    expect(assertNonNegativeInt(0, 'fee')).toBe(0);
    expect(assertNonNegativeInt(1500, 'fee')).toBe(1500);
    expect(() => assertNonNegativeInt(-1, 'fee')).toThrow(RangeError);
    expect(() => assertNonNegativeInt(12.5, 'fee')).toThrow(RangeError);
  });

  it('sums paise and formats INR cleanly', () => {
    expect(sumPaise([1000, 2500, 500])).toBe(4000);
    expect(formatINR(39000)).toBe('₹390');
    expect(formatINR(39050)).toBe('₹390.50');
    expect(formatINR(39000, { showDecimals: true })).toBe('₹390.00');
    expect(formatINR(12500000, { ascii: true })).toBe('INR 1,25,000');
    expect(formatINR(-2000)).toBe('-₹20');
  });
});
