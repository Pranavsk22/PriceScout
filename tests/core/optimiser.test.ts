import { describe, expect, it } from 'vitest';
import {
  computeLinePrice,
  computeNetStoreFeeAdjustment,
  optimiseBasket,
  type FeeRules,
  type Listing,
  type OptimiserInput,
  type RequestedItem,
  type StoreId,
} from '@/core';

function makeItem(id: string, name = id, quantity = 1): RequestedItem {
  return {
    id,
    rawText: name,
    name,
    quantity,
    allowOtherBrands: false,
    allowOtherPackSizes: false,
  };
}

function makeListing(
  storeId: StoreId,
  itemId: string,
  pricePaise: number,
  avail: Listing['availability'] = 'available',
): Listing {
  return {
    storeId,
    productId: `${storeId}-${itemId}`,
    title: itemId,
    mrpPaise: pricePaise + 500,
    pricePaise,
    availability: avail,
    offers: [],
    productUrl: `https://example.com/${storeId}/${itemId}`,
  };
}

function standardFees(etaMinutes: number | null): FeeRules {
  return {
    deliveryFeePaise: 3000, // ₹30 under ₹199
    freeDeliveryThresholdPaise: 19900,
    handlingFeePaise: 1000, // ₹10
    platformFeePaise: 0,
    smallCartFeePaise: 0,
    smallCartThresholdPaise: null,
    surgeFeePaise: 0,
    cartDiscounts: [],
    etaMinutes,
    etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
    isAcceptingOrders: true,
  };
}

/**
 * Simple independent brute-force oracle for property testing (SRS Goal G6, §15).
 */
function bruteForceLowestTotal(input: OptimiserInput): {
  maxCoverage: number;
  lowestTotal: number;
} {
  const stores = (Object.keys(input.feeRulesByStore) as StoreId[]).filter(
    (s) =>
      !(input.excludedStores ?? []).includes(s) && input.feeRulesByStore[s]?.isAcceptingOrders,
  );
  const items = input.items;
  let maxCoverage = 0;
  let lowestTotal = Number.POSITIVE_INFINITY;

  // Choice index -1 means unassigned (only used if item unavailable everywhere).
  const choices: number[] = new Array(items.length).fill(-1);

  function evalChoice(): void {
    const usedStores = new Set<StoreId>();
    const subtotals = new Map<StoreId, number>();
    let covered = 0;

    for (let i = 0; i < items.length; i += 1) {
      const idx = choices[i]!;
      if (idx === -1) continue;
      const storeId = stores[idx]!;
      const listing = input.listingsByItem[items[i]!.id]?.[storeId];
      if (!listing || listing.availability !== 'available') return;
      usedStores.add(storeId);
      const lineCost = computeLinePrice(listing, items[i]!.quantity).lineTotalPaise;
      subtotals.set(storeId, (subtotals.get(storeId) ?? 0) + lineCost);
      covered += 1;
    }

    if (usedStores.size > input.maxStores || covered === 0) return;
    if (covered < maxCoverage) return;

    let total = 0;
    for (const [storeId, sub] of subtotals.entries()) {
      total += sub + computeNetStoreFeeAdjustment(sub, input.feeRulesByStore[storeId]!);
    }

    if (covered > maxCoverage) {
      maxCoverage = covered;
      lowestTotal = total;
    } else if (total < lowestTotal) {
      lowestTotal = total;
    }
  }

  function dfs(i: number, usedCount: number): void {
    if (usedCount > input.maxStores) {
      return;
    }
    if (i === items.length) {
      evalChoice();
      return;
    }
    const item = items[i]!;
    for (let s = 0; s < stores.length; s += 1) {
      const storeId = stores[s]!;
      const listing = input.listingsByItem[item.id]?.[storeId];
      if (!listing || listing.availability !== 'available') continue;
      if (listing.stockLimit !== undefined && listing.stockLimit < item.quantity) continue;
      const alreadyUsed = choices.slice(0, i).includes(s);
      choices[i] = s;
      dfs(i + 1, alreadyUsed ? usedCount : usedCount + 1);
    }
    // Always allow skipping an item so maxStores-constrained partial coverage matches SRS FR-55.
    choices[i] = -1;
    dfs(i + 1, usedCount);
  }

  dfs(0, 0);
  return { maxCoverage, lowestTotal };
}

describe('optimiser (SRS §8, AC-03 to AC-07, G6, NFR-02)', () => {
  it('AC-03 (Case A): picks All Blinkit at ₹380 over splitting at ₹390', () => {
    const items = [1, 2, 3, 4, 5].map((n) => makeItem(`i${n}`, `Item ${n}`));
    const listingsByItem = {
      i1: {
        zepto: makeListing('zepto', 'i1', 7000),
        blinkit: makeListing('blinkit', 'i1', 8000),
      },
      i2: {
        zepto: makeListing('zepto', 'i2', 7000),
        blinkit: makeListing('blinkit', 'i2', 8000),
      },
      i3: {
        zepto: makeListing('zepto', 'i3', 6000),
        blinkit: makeListing('blinkit', 'i3', 7000),
      },
      i4: {
        zepto: makeListing('zepto', 'i4', 9000),
        blinkit: makeListing('blinkit', 'i4', 7000),
      },
      i5: {
        zepto: makeListing('zepto', 'i5', 9000),
        blinkit: makeListing('blinkit', 'i5', 7000),
      },
    };
    const result = optimiseBasket({
      items,
      listingsByItem,
      feeRulesByStore: { zepto: standardFees(12), blinkit: standardFees(15) },
      maxStores: 2,
    });

    expect(result.cheapest?.totalPaise).toBe(38000);
    expect(result.cheapest?.orders).toHaveLength(1);
    expect(result.cheapest?.orders[0]?.storeId).toBe('blinkit');
    expect(result.splitSavingVsSingleStorePaise).toBe(0);
  });

  it('AC-04 (Case B): picks split (1-3 Zepto, 4-5 Blinkit) at ₹390 saving ₹60', () => {
    const items = [1, 2, 3, 4, 5].map((n) => makeItem(`i${n}`, `Item ${n}`));
    const listingsByItem = {
      i1: {
        zepto: makeListing('zepto', 'i1', 7000),
        blinkit: makeListing('blinkit', 'i1', 10000),
      },
      i2: {
        zepto: makeListing('zepto', 'i2', 7000),
        blinkit: makeListing('blinkit', 'i2', 10000),
      },
      i3: {
        zepto: makeListing('zepto', 'i3', 6000),
        blinkit: makeListing('blinkit', 'i3', 10000),
      },
      i4: {
        zepto: makeListing('zepto', 'i4', 13000),
        blinkit: makeListing('blinkit', 'i4', 7000),
      },
      i5: {
        zepto: makeListing('zepto', 'i5', 13000),
        blinkit: makeListing('blinkit', 'i5', 7000),
      },
    };
    const result = optimiseBasket({
      items,
      listingsByItem,
      feeRulesByStore: { zepto: standardFees(12), blinkit: standardFees(15) },
      maxStores: 2,
    });

    expect(result.cheapest?.totalPaise).toBe(39000);
    expect(result.cheapest?.orders).toHaveLength(2);
    expect(result.bestSingleStore?.totalPaise).toBe(45000);
    expect(result.splitSavingVsSingleStorePaise).toBe(6000);
  });

  it('AC-05: selects faster plan within INR 20 tolerance as Best', () => {
    const items = [makeItem('i1')];
    const result = optimiseBasket({
      items,
      listingsByItem: {
        i1: {
          zepto: makeListing('zepto', 'i1', 38000), // +1000 handling = 39000, 30 min
          blinkit: makeListing('blinkit', 'i1', 39500), // +1000 handling = 40500, 12 min
        },
      },
      feeRulesByStore: { zepto: standardFees(30), blinkit: standardFees(12) },
      maxStores: 2,
      bestTolerancePaise: 2000,
    });

    expect(result.cheapest?.totalPaise).toBe(39000);
    expect(result.best?.totalPaise).toBe(40500);
    expect(result.fastest?.totalPaise).toBe(40500);
  });

  it('excludes unknown ETA plans from Fastest and Best (SRS §8.3)', () => {
    const result = optimiseBasket({
      items: [makeItem('i1')],
      listingsByItem: {
        i1: {
          flipkart: makeListing('flipkart', 'i1', 10000),
        },
      },
      feeRulesByStore: { flipkart: standardFees(null) },
      maxStores: 2,
    });

    expect(result.cheapest?.orders[0]?.storeId).toBe('flipkart');
    expect(result.fastest).toBeNull();
    expect(result.best).toBeNull();
  });

  it('AC-07 & FR-55: never assigns out-of-stock items and surfaces partial coverage', () => {
    const result = optimiseBasket({
      items: [makeItem('i1'), makeItem('i2')],
      listingsByItem: {
        i1: {
          zepto: makeListing('zepto', 'i1', 10000, 'out_of_stock'),
          blinkit: makeListing('blinkit', 'i1', 12000),
        },
        i2: {},
      },
      feeRulesByStore: { zepto: standardFees(10), blinkit: standardFees(12) },
      maxStores: 2,
    });

    expect(result.cheapest?.coveredItemIds).toEqual(['i1']);
    expect(result.cheapest?.missingItemIds).toEqual(['i2']);
    expect(result.cheapest?.orders[0]?.storeId).toBe('blinkit');
  });

  it('matches brute-force oracle across 40 randomized baskets (G6)', () => {
    let seed = 42;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pool: StoreId[] = ['zepto', 'blinkit', 'instamart', 'bigbasket'];

    for (let trial = 0; trial < 40; trial += 1) {
      const itemCount = 3 + Math.floor(rand() * 4); // 3..6 items
      const items = Array.from({ length: itemCount }, (_, i) =>
        makeItem(`item-${i}`, `Item ${i}`, 1 + Math.floor(rand() * 2)),
      );
      const listingsByItem: Record<string, Partial<Record<StoreId, Listing>>> = {};
      for (const item of items) {
        const storeMap: Partial<Record<StoreId, Listing>> = {};
        for (const s of pool) {
          if (rand() > 0.25) {
            const price = (20 + Math.floor(rand() * 140)) * 100;
            storeMap[s] = makeListing(s, item.id, price);
          }
        }
        listingsByItem[item.id] = storeMap;
      }

      const feeRulesByStore: Partial<Record<StoreId, FeeRules>> = {};
      for (const s of pool) {
        feeRulesByStore[s] = {
          deliveryFeePaise: Math.floor(rand() * 4) * 1000,
          freeDeliveryThresholdPaise: 15000 + Math.floor(rand() * 20) * 1000,
          handlingFeePaise: Math.floor(rand() * 3) * 500,
          platformFeePaise: Math.floor(rand() * 2) * 300,
          smallCartFeePaise: Math.floor(rand() * 2) * 1500,
          smallCartThresholdPaise: 12000,
          surgeFeePaise: Math.floor(rand() * 2) * 500,
          cartDiscounts:
            rand() > 0.5
              ? [
                  {
                    id: `d-${s}`,
                    label: 'Auto off',
                    minSubtotalPaise: 25000,
                    discountPaise: 2000,
                  },
                ]
              : [],
          etaMinutes: 10 + Math.floor(rand() * 25),
          etaLabel: 'varies',
          isAcceptingOrders: true,
        };
      }

      const maxStores = (1 + Math.floor(rand() * 2)) as 1 | 2;
      const input: OptimiserInput = { items, listingsByItem, feeRulesByStore, maxStores };
      const oracle = bruteForceLowestTotal(input);
      const actual = optimiseBasket(input);

      expect(actual.maxCoveredCount).toBe(oracle.maxCoverage);
      if (oracle.maxCoverage > 0) {
        expect(actual.cheapest?.totalPaise).toBe(oracle.lowestTotal);
      } else {
        expect(actual.cheapest).toBeNull();
      }
    }
  });

  it('throws clear RangeError when item limits are exceeded', () => {
    const items21 = Array.from({ length: 21 }, (_, i) => makeItem(`i${i}`));
    expect(() =>
      optimiseBasket({
        items: items21,
        listingsByItem: {},
        feeRulesByStore: { zepto: standardFees(10) },
        maxStores: 2,
      }),
    ).toThrow(RangeError);

    const items13 = Array.from({ length: 13 }, (_, i) => makeItem(`i${i}`));
    expect(() =>
      optimiseBasket({
        items: items13,
        listingsByItem: {},
        feeRulesByStore: { zepto: standardFees(10) },
        maxStores: 3,
      }),
    ).toThrow(RangeError);
  });

  it('handles 20 equal-priced items across 2 stores cleanly within NFR-02 budget', () => {
    const items = Array.from({ length: 20 }, (_, i) => makeItem(`i${i}`));
    const listingsByItem: Record<string, Partial<Record<StoreId, Listing>>> = {};
    for (const item of items) {
      listingsByItem[item.id] = {
        zepto: makeListing('zepto', item.id, 5000),
        blinkit: makeListing('blinkit', item.id, 5000),
      };
    }
    const result = optimiseBasket({
      items,
      listingsByItem,
      feeRulesByStore: { zepto: standardFees(12), blinkit: standardFees(15) },
      maxStores: 2,
    });
    expect(result.cheapest?.totalPaise).toBe(20 * 5000 + 1000);
    expect(result.durationMs).toBeLessThan(5000);
  });
});
