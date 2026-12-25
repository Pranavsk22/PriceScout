import { describe, expect, it } from 'vitest';
import { createEmptyItem, parseGroceryLine, parseGroceryList } from '@/core';

describe('grocery list parser (FR-10, FR-11, FR-12)', () => {
  it('extracts brand, variant, pack size, unit, and defaults flexibility off', () => {
    const item = parseGroceryLine('Amul Taaza Toned Milk 1L');
    expect(item).not.toBeNull();
    expect(item?.brand).toBe('Amul');
    expect(item?.variant).toBe('toned');
    expect(item?.packSize).toBe(1);
    expect(item?.unit).toBe('l');
    expect(item?.quantity).toBe(1);
    expect(item?.allowOtherBrands).toBe(false);
    expect(item?.allowOtherPackSizes).toBe(false);
  });

  it('parses trailing, leading x, and qty-keyword quantities', () => {
    expect(parseGroceryLine('Maggi Masala Noodles 280g x 3')?.quantity).toBe(3);
    expect(parseGroceryLine('2 x 500ml Amul milk')).toMatchObject({
      brand: 'Amul',
      packSize: 500,
      unit: 'ml',
      quantity: 2,
    });
    expect(parseGroceryLine('qty 4 Tata Salt 1 kg')?.quantity).toBe(4);
    expect(parseGroceryLine('6 eggs')).toMatchObject({
      name: 'Eggs',
      quantity: 6,
    });
  });

  it('strips bullet and numbered list prefixes', () => {
    expect(parseGroceryLine('1. Aashirvaad Whole Wheat Atta 5 kg')).toMatchObject({
      brand: 'Aashirvaad',
      variant: 'whole wheat',
      packSize: 5,
      unit: 'kg',
      quantity: 1,
    });
    expect(parseGroceryLine('- 1 dozen bananas')).toMatchObject({
      packSize: 1,
      unit: 'dozen',
      quantity: 1,
    });
  });

  it('returns null for blank lines and enforces the 20-item limit', () => {
    expect(parseGroceryLine('   ')).toBeNull();
    const lines = Array.from({ length: 24 }, (_, i) => `Item ${i + 1}`).join('\n');
    const result = parseGroceryList(lines);
    expect(result.items).toHaveLength(20);
    expect(result.truncatedCount).toBe(4);
  });

  it('creates an empty editable row with flexibility off', () => {
    const empty = createEmptyItem('custom-1');
    expect(empty.id).toBe('custom-1');
    expect(empty.allowOtherBrands).toBe(false);
    expect(empty.allowOtherPackSizes).toBe(false);
    expect(empty.quantity).toBe(1);
  });
});
