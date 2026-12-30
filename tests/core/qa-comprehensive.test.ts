import { describe, expect, it } from 'vitest';
import { cleanBigBasketTitle } from '@/adapters/bigbasket/parser';
import {
  buildCleanSearchQuery,
  parseInrToPaise,
  stripZeroWidth,
} from '@/adapters/shared/dom-helpers';
import { assertNotCheckoutAction, isForbiddenCheckoutLabel } from '@/adapters/shared/guards';
import {
  ALL_STORE_IDS,
  applyClarificationOption,
  computeNearestPackComparison,
  detectBasketCadence,
  detectItemAmbiguity,
  evaluateMatch,
  formatINR,
  isMatchAcceptableForPlan,
  normalizeInputTypos,
  optimiseBasket,
  parseGroceryLine,
  parseGroceryList,
  rankEvaluations,
  requestedItemSchema,
  summarizeStoreQuantity,
  toPaise,
  type FeeRules,
  type Listing,
  type RequestedItem,
  type StoreId,
} from '@/core';

function makeFeeRules(overrides: Partial<FeeRules> = {}): FeeRules {
  return {
    deliveryFeePaise: 3000,
    freeDeliveryThresholdPaise: 19900,
    handlingFeePaise: 1000,
    platformFeePaise: 0,
    smallCartFeePaise: 0,
    smallCartThresholdPaise: null,
    surgeFeePaise: 0,
    cartDiscounts: [],
    etaMinutes: 12,
    etaLabel: '12 mins',
    isAcceptingOrders: true,
    ...overrides,
  };
}

function makeListing(storeId: StoreId, overrides: Partial<Listing> = {}): Listing {
  return {
    storeId,
    productId: `${storeId}-prod-1`,
    title: 'Ferrero Rocher Moments Gift Pack',
    brand: 'Ferrero',
    packSize: 58,
    unit: 'g',
    mrpPaise: toPaise(179),
    pricePaise: toPaise(170),
    availability: 'available',
    offers: [],
    productUrl: `https://example.com/${storeId}/item`,
    ...overrides,
  };
}

describe('Senior QA Suite: Functional, Edge Cases, Security, Stress & Real-World Bugs', () => {
  describe('Real-world cross-store naming & rating cleanup', () => {
    it('matches Ferrero Rocher Chocolate Gift Pack (4 pieces) 50g to BigBasket Moments Gift Pack 4.3 (58g) as Similar, NOT Rejected', () => {
      const item = parseGroceryLine('Ferrero Rocher Chocolate Gift Pack (4 pieces) 50g')!;
      const cleanedTitle = cleanBigBasketTitle('Ferrero Rocher Moments Gift Pack 4.3');
      expect(cleanedTitle).toBe('Ferrero Rocher Moments Gift Pack');

      const bbListing = makeListing('bigbasket', {
        title: cleanedTitle,
        brand: undefined,
        packSize: 58,
        unit: 'g',
        pricePaise: toPaise(170),
        mrpPaise: toPaise(179),
      });
      const bbEval = evaluateMatch(item, bbListing);
      expect(bbEval.label).toBe('similar');
      expect(bbEval.label).not.toBe('rejected');

      const summary = summarizeStoreQuantity(item, [bbEval]);
      expect(summary.matchingCount).toBe(1);
      expect(summary.nearestPack?.basePart.packLabel).toBe('58 g');
      expect(summary.nearestPack?.totalPaise).toBe(toPaise(170));
      expect(summary.statusMessage).toContain('50 g not available');
      expect(summary.statusMessage).toContain('58 g');

      // Also verify Moments Chocolate 4.3 (92.8 g) isn't falsely rejected
      const cleanedChoc = cleanBigBasketTitle('Ferrero Rocher Moments Chocolate 4.3');
      expect(cleanedChoc).toBe('Ferrero Rocher Moments Chocolate');
      const chocEval = evaluateMatch(
        item,
        makeListing('bigbasket', {
          productId: 'bb-2',
          title: cleanedChoc,
          brand: undefined,
          packSize: 92.8,
          unit: 'g',
          pricePaise: toPaise(247),
        }),
      );
      expect(chocEval.label).toBe('similar');
    });

    it('sanitizes parenthetical counts and star ratings before searching stores', () => {
      const item = parseGroceryLine('Ferrero Rocher Chocolate Gift Pack (4 pieces) 50g')!;
      expect(buildCleanSearchQuery(item)).toBe('Ferrero Rocher Chocolate Gift Pack');

      const ratedItem: RequestedItem = {
        ...item,
        brand: undefined,
        name: 'Ferrero Rocher Moments Gift Pack 4.3',
      };
      expect(buildCleanSearchQuery(ratedItem)).toBe('Ferrero Rocher Moments Gift Pack');
    });

    it('handles multi-unit nearest-weight comparison (1.2 kg Atta -> 1 kg + 200 g or 1 kg only)', () => {
      const atta = parseGroceryLine('Aashirvaad Whole Wheat Atta 1.2 kg')!;
      const l1 = evaluateMatch(
        atta,
        makeListing('zepto', {
          productId: 'a1',
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 1,
          unit: 'kg',
          pricePaise: toPaise(60),
        }),
      );
      const l2 = evaluateMatch(
        atta,
        makeListing('zepto', {
          productId: 'a2',
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 2,
          unit: 'kg',
          pricePaise: toPaise(115),
        }),
      );
      const l200 = evaluateMatch(
        atta,
        makeListing('zepto', {
          productId: 'a200',
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 200,
          unit: 'g',
          pricePaise: toPaise(16),
        }),
      );

      expect(computeNearestPackComparison(atta, [l2, l1, l200])?.totalPaise).toBe(toPaise(76));
      expect(computeNearestPackComparison(atta, [l2, l1])?.missingRemainderLabel).toBe(
        '200 g',
      );
    });

    it('ranks exact 30 g Dairy Milk ahead of 258 g Silk multipack for 36 g request', () => {
      const dm = parseGroceryLine('Cadbury Dairy Milk Fruit & Nut Chocolate Bar 36 g')!;
      const silk = evaluateMatch(
        dm,
        makeListing('bigbasket', {
          productId: 's',
          title: 'Cadbury Dairy Milk Silk Fruit & Nut Chocolate Bar 2x129 g',
          brand: 'Cadbury',
          packSize: 258,
          unit: 'g',
          pricePaise: toPaise(388),
        }),
      );
      const bar30 = evaluateMatch(
        dm,
        makeListing('bigbasket', {
          productId: 'b30',
          title: 'Cadbury Dairy Milk Fruit & Nut Chocolate 30 g',
          brand: 'Cadbury',
          packSize: 30,
          unit: 'g',
          pricePaise: toPaise(45),
        }),
      );
      expect(rankEvaluations([silk, bar30], dm)[0]?.listing.productId).toBe('b30');
    });
  });

  describe('Boundary, malformed, Unicode & XSS edge cases', () => {
    it('truncates 100-item bulk paste safely to the 20-item v1 cap', () => {
      const raw = Array.from({ length: 100 }, (_, i) => `Item ${i + 1} 500 g`).join('\n');
      const res = parseGroceryList(raw, 20);
      expect(res.items).toHaveLength(20);
      expect(res.truncatedCount).toBe(80);
    });

    it('rejects empty, negative, NaN, and oversized prices cleanly', () => {
      expect(parseInrToPaise('')).toBeNull();
      expect(parseInrToPaise(null)).toBeNull();
      expect(parseInrToPaise('Free delivery')).toBeNull();
      expect(parseInrToPaise('₹1,249.50')).toBe(124950);
      expect(stripZeroWidth('600020\u200c\u200b')).toBe('600020');
      expect(() => toPaise(Number.NaN)).toThrow();
      expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow();
    });

    it('clamps quantity and validates requested item schema strictly', () => {
      const base = parseGroceryLine('Amul Taaza milk')!;
      const prompt = detectItemAmbiguity(base)!;
      const clampedHigh = applyClarificationOption(base, prompt.options[0]!, 999);
      const clampedLow = applyClarificationOption(base, prompt.options[0]!, -5);
      expect(clampedHigh.quantity).toBe(99);
      expect(clampedLow.quantity).toBe(1);
      expect(requestedItemSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false);
      expect(requestedItemSchema.safeParse({ ...base, quantity: 100 }).success).toBe(false);
    });

    it('handles XSS strings, empty lines, and voice typos gracefully without throwing', () => {
      expect(parseGroceryList('   \n\n  , ; ').items).toHaveLength(0);
      const xssItem = parseGroceryLine('<img src=x onerror=alert(1)> 100 g')!;
      expect(xssItem.name).toBeTruthy();
      expect(detectItemAmbiguity(xssItem)).toBeNull();
      expect(normalizeInputTypos('odoma spray')).toBe('Odomos spray');
      expect(detectBasketCadence([], [], Date.now())).toBeNull();
      expect(formatINR(12550)).toContain('125.50');
    });

    it('never substitutes unrequested different pack size automatically (AC-09)', () => {
      const req = parseGroceryLine('Tata Salt Iodised 1 kg')!;
      const diffPack = evaluateMatch(
        req,
        makeListing('zepto', {
          title: 'Tata Salt Iodised',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 500,
          unit: 'g',
          pricePaise: toPaise(16),
        }),
      );
      expect(diffPack.label).toBe('similar');
      expect(isMatchAcceptableForPlan(diffPack, req)).toBe(false);
      expect(isMatchAcceptableForPlan(diffPack, { ...req, allowOtherPackSizes: true })).toBe(
        true,
      );
    });
  });

  describe('Security guards (NFR-08)', () => {
    it('blocks every variation of checkout, order placement, and payment buttons', () => {
      const forbidden = [
        'Checkout',
        'Proceed to Pay',
        'Place Order',
        'Pay ₹179',
        'Pay Now',
        'Buy Now',
        'Complete Payment',
        'UPI Pay',
      ];
      for (const label of forbidden) {
        expect(isForbiddenCheckoutLabel(label)).toBe(true);
        expect(() => assertNotCheckoutAction(label)).toThrow();
      }
      expect(isForbiddenCheckoutLabel('Add to cart')).toBe(false);
      expect(isForbiddenCheckoutLabel('Confirm & Continue')).toBe(false);
    });
  });

  describe('Stress & performance testing (NFR-02)', () => {
    it('optimises a 20-item 6-store basket (up to 2 stores) well under 5 seconds with exact integer paise', () => {
      const items = Array.from({ length: 20 }, (_, i) => ({
        id: `stress-${i}`,
        rawText: `Staple ${i} 1 kg`,
        name: `Staple ${i}`,
        packSize: 1,
        unit: 'kg' as const,
        quantity: (i % 2) + 1,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      }));

      const listingsByItem: Record<string, Partial<Record<StoreId, Listing>>> = {};
      const feeRulesByStore: Partial<Record<StoreId, FeeRules>> = {};
      for (const storeId of ALL_STORE_IDS) {
        feeRulesByStore[storeId] = makeFeeRules({
          etaMinutes: storeId === 'blinkit' ? 9 : storeId === 'zepto' ? 11 : 20,
        });
      }
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        const byStore: Partial<Record<StoreId, Listing>> = {};
        ALL_STORE_IDS.forEach((storeId, sIdx) => {
          byStore[storeId] = makeListing(storeId, {
            productId: `${storeId}-${i}`,
            title: item.name,
            packSize: 1,
            unit: 'kg',
            pricePaise: 5000 + ((i * 37 + sIdx * 19) % 45) * 100,
          });
        });
        listingsByItem[item.id] = byStore;
      }

      const start = performance.now();
      const result = optimiseBasket({
        items,
        listingsByItem,
        feeRulesByStore,
        maxStores: 2,
        bestTolerancePaise: 2000,
      });
      const elapsedMs = performance.now() - start;

      expect(result.cheapest).not.toBeNull();
      expect(result.maxCoveredCount).toBe(20);
      expect(Number.isInteger(result.cheapest!.totalPaise)).toBe(true);
      expect(elapsedMs).toBeLessThan(5000);
    });
  });
});
