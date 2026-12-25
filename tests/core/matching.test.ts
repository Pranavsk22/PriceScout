import { describe, expect, it } from 'vitest';
import {
  evaluateMatch,
  isMatchAcceptableForPlan,
  makeChoiceKey,
  parseGroceryLine,
  rankEvaluations,
  type Listing,
  type ProductChoice,
} from '@/core';

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    storeId: 'zepto',
    productId: 'p-1',
    title: 'Amul Taaza Toned Milk',
    brand: 'Amul',
    variant: 'toned',
    packSize: 1,
    unit: 'l',
    mrpPaise: 7400,
    pricePaise: 7200,
    availability: 'available',
    offers: [],
    productUrl: 'https://www.zeptonow.com/pn/p-1',
    ...overrides,
  };
}

describe('matching & remembered choices (FR-36, FR-37, AC-09, AC-11)', () => {
  it('marks exact matches including converted equivalent pack sizes (1 kg === 1000 g)', () => {
    const item = parseGroceryLine('Tata Salt Iodised 1 kg')!;
    const listing = makeListing({
      productId: 'salt-1',
      title: 'Tata Vacuum Iodised Salt',
      brand: 'Tata',
      variant: 'iodised',
      packSize: 1000,
      unit: 'g',
      pricePaise: 2800,
      mrpPaise: 3000,
    });

    const evalResult = evaluateMatch(item, listing);
    expect(evalResult.label).toBe('exact');
    expect(evalResult.reasons).toHaveLength(0);
    expect(evalResult.unitPriceLabel).toBe('₹2.80 / 100 g');
    expect(isMatchAcceptableForPlan(evalResult, item)).toBe(true);
  });

  it('matches multi-word variants like whole wheat without synonym mismatch', () => {
    const item = parseGroceryLine('Aashirvaad Whole Wheat Atta 5 kg')!;
    const listing = makeListing({
      productId: 'atta-5',
      title: 'Aashirvaad Shudh Chakki Whole Wheat Atta',
      brand: 'Aashirvaad',
      variant: 'whole wheat',
      packSize: 5,
      unit: 'kg',
      mrpPaise: 29900,
      pricePaise: 24900,
    });
    const evalResult = evaluateMatch(item, listing);
    expect(evalResult.label).toBe('exact');
    expect(evalResult.reasons).toHaveLength(0);
    expect(isMatchAcceptableForPlan(evalResult, item)).toBe(true);
  });

  it('AC-09: marks different pack size as Similar and excludes it when flexibility is off', () => {
    const item = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const smaller = makeListing({
      productId: 'milk-500',
      packSize: 500,
      unit: 'ml',
      pricePaise: 2800,
    });

    const evalResult = evaluateMatch(item, smaller);
    expect(evalResult.label).toBe('similar');
    expect(evalResult.reasons.some((r) => r.startsWith('Different pack size:'))).toBe(true);
    expect(isMatchAcceptableForPlan(evalResult, item)).toBe(false);

    const flexibleItem = { ...item, allowOtherPackSizes: true };
    expect(isMatchAcceptableForPlan(evalResult, flexibleItem)).toBe(true);
  });

  it('respects brand flexibility and rejects unrelated items', () => {
    const item = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const otherBrand = makeListing({
      productId: 'md-1',
      brand: 'Mother Dairy',
      title: 'Mother Dairy Taaza Toned Milk',
    });
    const otherBrandEval = evaluateMatch(item, otherBrand);
    expect(otherBrandEval.label).toBe('similar');
    expect(isMatchAcceptableForPlan(otherBrandEval, item)).toBe(false);
    expect(isMatchAcceptableForPlan(otherBrandEval, { ...item, allowOtherBrands: true })).toBe(
      true,
    );

    const butter = makeListing({
      productId: 'butter-1',
      title: 'Amul Pasteurised Butter',
      packSize: 100,
      unit: 'g',
      variant: undefined,
    });
    const butterEval = evaluateMatch(item, butter);
    expect(butterEval.label).toBe('rejected');
    expect(isMatchAcceptableForPlan(butterEval, item)).toBe(false);
  });

  it('AC-11: reuses a remembered confirmed choice when still sold', () => {
    const item = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const altListing = makeListing({
      productId: 'milk-custom',
      title: 'Amul Taaza Homogenised Milk Tetra',
      packSize: 1,
      unit: 'l',
    });
    const remembered: ProductChoice = {
      key: makeChoiceKey(item),
      storeId: 'zepto',
      productId: 'milk-custom',
      title: altListing.title,
      packSize: 1,
      unit: 'l',
      confirmedAt: Date.now(),
    };

    const evalResult = evaluateMatch(item, altListing, remembered);
    expect(evalResult.label).toBe('exact');
    expect(evalResult.fromRememberedChoice).toBe(true);
    expect(isMatchAcceptableForPlan(evalResult, item)).toBe(true);
  });

  it('excludes out-of-stock and stock-limited offers from plans (AC-07)', () => {
    const item = { ...parseGroceryLine('Tata Salt 1 kg')!, quantity: 3 };
    const oos = evaluateMatch(
      item,
      makeListing({
        title: 'Tata Salt',
        brand: 'Tata',
        packSize: 1,
        unit: 'kg',
        availability: 'out_of_stock',
      }),
    );
    expect(isMatchAcceptableForPlan(oos, item)).toBe(false);

    const lowStock = evaluateMatch(
      item,
      makeListing({
        title: 'Tata Salt',
        brand: 'Tata',
        packSize: 1,
        unit: 'kg',
        stockLimit: 2,
      }),
    );
    expect(isMatchAcceptableForPlan(lowStock, item)).toBe(false);
    expect(lowStock.reasons.some((r) => r.includes('Stock limit is 2'))).toBe(true);
  });

  it('ranks remembered > exact > similar > rejected and lower price within tier', () => {
    const item = parseGroceryLine('Tata Salt 1 kg')!;
    const eExpensive = evaluateMatch(
      item,
      makeListing({
        productId: 'a',
        title: 'Tata Salt',
        brand: 'Tata',
        packSize: 1,
        unit: 'kg',
        pricePaise: 3000,
      }),
    );
    const eCheap = evaluateMatch(
      item,
      makeListing({
        productId: 'b',
        title: 'Tata Salt',
        brand: 'Tata',
        packSize: 1,
        unit: 'kg',
        pricePaise: 2500,
      }),
    );
    const eSimilar = evaluateMatch(
      item,
      makeListing({
        productId: 'c',
        title: 'Tata Salt',
        brand: 'Tata',
        packSize: 500,
        unit: 'g',
        pricePaise: 1500,
      }),
    );
    const ranked = rankEvaluations([eSimilar, eExpensive, eCheap]);
    expect(ranked.map((r) => r.listing.productId)).toEqual(['b', 'a', 'c']);
  });
});
