import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  computeFrequencySuggestion,
  detectBasketCadence,
  getDueAndTypicalSuggestions,
  getSmartItemSuggestions,
  makePatternKey,
  parseGroceryLine,
  recordPurchasePatterns,
  setCustomItemCadence,
} from '@/core';

describe('smart catalog & frequency buying patterns (local-only)', () => {
  it('immediately suggests Hatsun products when typing "HAT"', () => {
    const results = getSmartItemSuggestions('HAT', [], Date.now(), 8);
    expect(results.length).toBeGreaterThanOrEqual(4);
    expect(results[0]?.brand).toBe('Hatsun');
    expect(results.some((r) => r.displayLabel === 'Hatsun Curd')).toBe(true);
    expect(results.some((r) => r.displayLabel === 'Hatsun Cow Milk')).toBe(true);
  });

  it('parses custom free-text entries when not matching the built-in catalog', () => {
    const results = getSmartItemSuggestions('Dragon Fruit 2 pcs', [], Date.now(), 8);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      name: 'Dragon Fruit',
      packSize: 2,
      unit: 'pc',
      source: 'custom_parse',
    });
  });

  it('learns alternate-day cadence and usual quantity (4 packets of milk every 2 days)', () => {
    const milk = { ...parseGroceryLine('Hatsun Cow Milk 500 ml')!, quantity: 4 };
    const t0 = Date.UTC(2026, 11, 20);
    let patterns = recordPurchasePatterns([], [milk], t0);
    // Retry within 6 hours must NOT create a duplicate interval sample.
    patterns = recordPurchasePatterns(patterns, [milk], t0 + 60 * 60 * 1000);
    expect(patterns[0]?.timestamps).toHaveLength(1);

    // Next two alternate-day purchases
    patterns = recordPurchasePatterns(patterns, [milk], t0 + 2 * DAY_MS);
    patterns = recordPurchasePatterns(patterns, [milk], t0 + 4 * DAY_MS);

    const freq = computeFrequencySuggestion(patterns[0]!, t0 + 6 * DAY_MS);
    expect(freq).toMatchObject({
      intervalDays: 2,
      intervalLabel: 'Every 2 days',
      suggestedQuantity: 4,
      isDue: true,
      source: 'learned',
    });

    // Autocomplete prioritizes learned pattern with usual Qty 4!
    const suggestions = getSmartItemSuggestions('hat', patterns, t0 + 6 * DAY_MS);
    const cowMilk = suggestions.find((s) => s.key === makePatternKey(milk));
    expect(cowMilk).toMatchObject({
      source: 'history',
      suggestedQuantity: 4,
      frequencyLabel: 'Every 2 days',
      isDue: true,
    });
  });

  it('supports explicit custom cadence (e.g. Oil once a month, Milk every 2 days)', () => {
    const oil = parseGroceryLine('Fortune Sunlite Refined Oil 1 L')!;
    const t0 = Date.UTC(2026, 11, 1);
    const patterns = setCustomItemCadence([], oil, 30, t0);

    const notDueYet = computeFrequencySuggestion(patterns[0]!, t0 + 10 * DAY_MS);
    expect(notDueYet).toMatchObject({
      intervalDays: 30,
      intervalLabel: 'Monthly',
      isDue: false,
      source: 'custom',
    });

    const dueNow = computeFrequencySuggestion(patterns[0]!, t0 + 29 * DAY_MS);
    expect(dueNow?.isDue).toBe(true);

    const shelf = getDueAndTypicalSuggestions(patterns, t0 + 30 * DAY_MS, 6);
    expect(shelf[0]).toMatchObject({
      displayLabel: 'Fortune Refined Sunlite Oil',
      frequencyLabel: 'Monthly',
      isDue: true,
      source: 'history',
    });
  });

  it('classifies baskets automatically as alternate-day, weekly, monthly, or mixed', () => {
    const now = Date.UTC(2026, 11, 30);

    const dailyItems = [
      parseGroceryLine('Hatsun Cow Milk 500 ml')!,
      parseGroceryLine('Hatsun Curd 500 g')!,
    ];
    expect(detectBasketCadence(dailyItems, [], now)?.label).toBe('Alternate-day shop');

    const weeklyItems = [
      parseGroceryLine('Brown Eggs 6 pcs')!,
      parseGroceryLine('Onion 1 kg')!,
      parseGroceryLine('Tomato 1 kg')!,
    ];
    expect(detectBasketCadence(weeklyItems, [], now)?.label).toBe('Weekly shop');

    const monthlyItems = [
      parseGroceryLine('Aashirvaad Whole Wheat Atta 5 kg')!,
      parseGroceryLine('Fortune Sunlite Refined Oil 1 L')!,
      parseGroceryLine('Tata Salt Iodised 1 kg')!,
    ];
    expect(detectBasketCadence(monthlyItems, [], now)?.label).toBe('Monthly restock');

    const mixedItems = [
      parseGroceryLine('Amul Taaza Toned Milk 1 L')!,
      parseGroceryLine('Brown Eggs 6 pcs')!,
      parseGroceryLine('Aashirvaad Whole Wheat Atta 5 kg')!,
      parseGroceryLine('Fortune Sunlite Refined Oil 1 L')!,
    ];
    const mixed = detectBasketCadence(mixedItems, [], now);
    expect(mixed?.kind).toBe('mixed');
    expect(mixed?.summary).toContain('monthly');
    expect(detectBasketCadence([], [], now)).toBeNull();
  });

  it('returns instant (< 20 ms) local suggestions for every core Indian household staple and typo', () => {
    const queries = [
      'bread',
      'break',
      'milk',
      'eggs',
      'atta',
      'noodles',
      'dhal',
      'dal',
      'curd',
      'paneer',
      'cheese',
      'butter',
      'ghee',
      'rice',
      'sugar',
      'salt',
      'oil',
      'tea',
      'coffee',
      'soap',
      'shampoo',
      'detergent',
      'toothpaste',
      'biscuit',
      'chips',
      'cadbury dairy milk',
      'ferrero rocher',
      'odomos',
      'onion',
      'tomato',
      'apple',
      'badam',
    ];

    const start = performance.now();
    for (const q of queries) {
      const hits = getSmartItemSuggestions(q, [], Date.now(), 8).filter(
        (s) => s.source === 'catalog',
      );
      expect(hits.length, `Expected local catalog hit for "${q}"`).toBeGreaterThan(0);
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(150);
  });
});
