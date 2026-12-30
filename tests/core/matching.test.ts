import { describe, expect, it } from 'vitest';
import {
  computeNearestPackComparison,
  evaluateMatch,
  isMatchAcceptableForPlan,
  makeChoiceKey,
  parseGroceryLine,
  rankEvaluations,
  summarizeStoreQuantity,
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

  it('summarizes requested vs available pack sizes and short stock accurately', () => {
    const milk = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const eval200 = evaluateMatch(
      milk,
      makeListing({ productId: 'm-200', packSize: 200, unit: 'ml', pricePaise: 1800 }),
    );
    const eval500 = evaluateMatch(
      milk,
      makeListing({ productId: 'm-500', packSize: 500, unit: 'ml', pricePaise: 4200 }),
    );
    const rusk = evaluateMatch(
      milk,
      makeListing({
        productId: 'rusk-1',
        title: 'Tata Soulfull Butter No Maida Rusk',
        brand: 'Tata',
        variant: undefined,
        packSize: 200,
        unit: 'g',
        pricePaise: 6500,
      }),
    );

    const summaryMissing1L = summarizeStoreQuantity(
      milk,
      rankEvaluations([eval500, eval200, rusk]),
    );
    expect(summaryMissing1L.hasExactPack).toBe(false);
    expect(summaryMissing1L.hasExactPackAvailable).toBe(false);
    expect(summaryMissing1L.availablePackLabels).toEqual(['200 ml', '500 ml']);
    expect(summaryMissing1L.statusMessage).toBe(
      '1 L not available — using nearest: 2× 500 ml',
    );
    expect(summaryMissing1L.nearestPack?.totalPaise).toBe(8400);
    expect(summaryMissing1L.matchingCount).toBe(2);

    // Exact pack exists only out of stock
    const oos1L = evaluateMatch(
      milk,
      makeListing({
        productId: 'm-1l-oos',
        packSize: 1,
        unit: 'l',
        availability: 'out_of_stock',
      }),
    );
    const summaryOos = summarizeStoreQuantity(milk, rankEvaluations([oos1L, eval500]));
    expect(summaryOos.hasExactPack).toBe(true);
    expect(summaryOos.hasExactPackAvailable).toBe(false);
    expect(summaryOos.statusMessage).toBe('1 L is out of stock — using nearest: 2× 500 ml');

    // Only unrelated rejected products
    const summaryRejected = summarizeStoreQuantity(milk, [rusk]);
    expect(summaryRejected.matchingCount).toBe(0);
    expect(summaryRejected.statusMessage).toBe(
      'No matching product found (1 unrelated result rejected)',
    );

    // Multi-quantity total & short stock warning
    const maggi = parseGroceryLine('Maggi Masala Noodles 280g x 3')!;
    const exactMaggiLowStock = evaluateMatch(
      maggi,
      makeListing({
        productId: 'mg-280',
        title: 'Maggi Masala Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 280,
        unit: 'g',
        stockLimit: 2,
      }),
    );
    const summaryLowStock = summarizeStoreQuantity(maggi, [exactMaggiLowStock]);
    expect(summaryLowStock.hasExactPackAvailable).toBe(true);
    expect(summaryLowStock.hasShortStock).toBe(true);
    expect(summaryLowStock.requestedTotalLabel).toBe('840 g');
    expect(summaryLowStock.statusMessage).toBe(
      '280 g available, but only 2 left (requested 3)',
    );
  });

  it('picks nearest weight with remainder check (1.2 kg Atta -> 1 kg + 200 g or 1 kg only)', () => {
    const atta = parseGroceryLine('Aashirvaad Whole Wheat Atta 1.2 kg')!;
    const eval1kg = evaluateMatch(
      atta,
      makeListing({
        productId: 'atta-1',
        title: 'Aashirvaad Whole Wheat Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 1,
        unit: 'kg',
        pricePaise: 6500,
      }),
    );
    const eval2kg = evaluateMatch(
      atta,
      makeListing({
        productId: 'atta-2',
        title: 'Aashirvaad Whole Wheat Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 2,
        unit: 'kg',
        pricePaise: 12500,
      }),
    );
    const eval200g = evaluateMatch(
      atta,
      makeListing({
        productId: 'atta-200',
        title: 'Aashirvaad Whole Wheat Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 200,
        unit: 'g',
        pricePaise: 1800,
      }),
    );

    // Remainder 200 g IS available -> combine 1 kg + 200 g
    const withRem = computeNearestPackComparison(atta, [eval2kg, eval1kg, eval200g]);
    expect(withRem?.basePart.packLabel).toBe('1 kg');
    expect(withRem?.remainderPart?.packLabel).toBe('200 g');
    expect(withRem?.totalPaise).toBe(8300);
    expect(withRem?.message).toBe('1.2 kg not available — using 1 kg + 200 g');

    // Remainder 200 g NOT available -> 1 kg alone, transparently flagged
    const withoutRem = computeNearestPackComparison(atta, [eval2kg, eval1kg]);
    expect(withoutRem?.basePart.packLabel).toBe('1 kg');
    expect(withoutRem?.remainderPart).toBeNull();
    expect(withoutRem?.missingRemainderLabel).toBe('200 g');
    expect(withoutRem?.totalPaise).toBe(6500);
    expect(withoutRem?.message).toBe(
      '1.2 kg not available — using 1 kg (200 g not available)',
    );
  });

  it('prefers 30 g Dairy Milk Fruit & Nut over 258 g Silk multipack for a 36 g request', () => {
    const choc = parseGroceryLine('Cadbury Dairy Milk Fruit & Nut Chocolate Bar 36 g')!;
    const evalSilk258 = evaluateMatch(
      choc,
      makeListing({
        productId: 'silk-258',
        title: 'Cadbury Dairy Milk Silk Fruit & Nut Chocolate Bar 2x129 g',
        brand: 'Cadbury',
        packSize: 258,
        unit: 'g',
        pricePaise: 38808,
      }),
    );
    const eval30 = evaluateMatch(
      choc,
      makeListing({
        productId: 'dm-30',
        title: 'Cadbury Dairy Milk Fruit & Nut Chocolate 30 g',
        brand: 'Cadbury',
        packSize: 30,
        unit: 'g',
        pricePaise: 4500,
      }),
    );
    const ranked = rankEvaluations([evalSilk258, eval30], choc);
    expect(ranked[0]?.listing.productId).toBe('dm-30');

    const nearest = computeNearestPackComparison(choc, ranked);
    expect(nearest?.basePart.packLabel).toBe('30 g');
    expect(nearest?.totalPaise).toBe(4500);
    expect(nearest?.message).toContain('30 g');
  });
});
