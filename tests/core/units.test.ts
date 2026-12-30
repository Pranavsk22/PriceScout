import { describe, expect, it } from 'vitest';
import {
  arePackSizesEquivalent,
  computeUnitPrice,
  formatPackSize,
  formatTotalQuantity,
  normalizePackQuantity,
} from '@/core';

describe('units & unit price (FR-38)', () => {
  it('normalises weight, volume, count, and pack units', () => {
    expect(normalizePackQuantity(1, 'kg')).toEqual({ kind: 'weight_g', amount: 1000 });
    expect(normalizePackQuantity(500, 'g')).toEqual({ kind: 'weight_g', amount: 500 });
    expect(normalizePackQuantity(1, 'l')).toEqual({ kind: 'volume_ml', amount: 1000 });
    expect(normalizePackQuantity(250, 'ml')).toEqual({ kind: 'volume_ml', amount: 250 });
    expect(normalizePackQuantity(1, 'dozen')).toEqual({ kind: 'count_pc', amount: 12 });
    expect(normalizePackQuantity(6, 'pc')).toEqual({ kind: 'count_pc', amount: 6 });
    expect(normalizePackQuantity(2, 'pack')).toEqual({ kind: 'pack', amount: 2 });
    expect(normalizePackQuantity(0, 'g')).toBeNull();
    expect(normalizePackQuantity(1, undefined)).toBeNull();
  });

  it('compares equivalent pack sizes across unit conversions', () => {
    expect(arePackSizesEquivalent(1, 'kg', 1000, 'g')).toBe(true);
    expect(arePackSizesEquivalent(0.5, 'l', 500, 'ml')).toBe(true);
    expect(arePackSizesEquivalent(1, 'dozen', 12, 'pc')).toBe(true);
    expect(arePackSizesEquivalent(1, 'kg', 1, 'l')).toBe(false);
    expect(arePackSizesEquivalent(500, 'g', 1, 'kg')).toBe(false);
    expect(arePackSizesEquivalent(undefined, 'g', 500, 'g')).toBe(false);
  });

  it('computes unit price per 100 g, 100 ml, piece, and pack', () => {
    expect(computeUnitPrice(5000, 500, 'g')).toEqual({
      perAmountPaise: 1000,
      basisLabel: '100 g',
      label: '₹10 / 100 g',
    });
    expect(computeUnitPrice(7200, 1, 'l')).toEqual({
      perAmountPaise: 720,
      basisLabel: '100 ml',
      label: '₹7.20 / 100 ml',
    });
    expect(computeUnitPrice(7200, 1, 'dozen')).toEqual({
      perAmountPaise: 600,
      basisLabel: 'pc',
      label: '₹6 / pc',
    });
    expect(computeUnitPrice(9900, 3, 'pack')).toEqual({
      perAmountPaise: 3300,
      basisLabel: 'pack',
      label: '₹33 / pack',
    });
    expect(computeUnitPrice(5000, undefined, undefined)).toBeNull();
  });

  it('formats pack sizes consistently', () => {
    expect(formatPackSize(1, 'l')).toBe('1 L');
    expect(formatPackSize(1, 'dozen')).toBe('1 dozen');
    expect(formatPackSize(2, 'dozen')).toBe('2 dozen');
    expect(formatPackSize(1, 'pc')).toBe('1 pc');
    expect(formatPackSize(6, 'pc')).toBe('6 pcs');
    expect(formatPackSize(1, 'pack')).toBe('1 pack');
    expect(formatPackSize(2, 'pack')).toBe('2 packs');
    expect(formatPackSize(500, 'g')).toBe('500 g');
    expect(formatPackSize(undefined, 'g')).toBeNull();
  });

  it('formats total delivered quantities across multiples and upgrades g/ml to kg/L', () => {
    expect(formatTotalQuantity(280, 'g', 3)).toBe('840 g');
    expect(formatTotalQuantity(500, 'g', 2)).toBe('1 kg');
    expect(formatTotalQuantity(500, 'ml', 3)).toBe('1.5 L');
    expect(formatTotalQuantity(1, 'l', 2)).toBe('2 L');
    expect(formatTotalQuantity(6, 'pc', 2)).toBe('12 pcs');
    expect(formatTotalQuantity(undefined, 'g', 2)).toBeNull();
    expect(formatTotalQuantity(500, 'g', 0)).toBeNull();
  });
});
