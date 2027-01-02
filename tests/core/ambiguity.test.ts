import { describe, expect, it } from 'vitest';
import {
  ALL_STORE_IDS,
  applyClarificationOption,
  detectItemAmbiguity,
  evaluateMatch,
  getSmartItemSuggestions,
  isMatchAcceptableForPlan,
  normalizeInputTypos,
  parseGroceryLine,
  toPaise,
  type Listing,
} from '@/core';
import { collectHostPatternsForStores } from '@/platform/permissions';

describe('intelligent item disambiguation & voice-to-text typo handling', () => {
  it('normalizes common voice-to-text typos cleanly', () => {
    expect(normalizeInputTypos('odoma spray')).toBe('Odomos spray');
    expect(normalizeInputTypos('hudson curd')).toBe('Hatsun curd');
    expect(normalizeInputTypos('maggie noodles')).toBe('Maggi noodles');
    expect(normalizeInputTypos('ashirwad atta')).toBe('Aashirvaad atta');
    expect(normalizeInputTypos('amul taza milk')).toBe('Amul Taaza milk');
  });

  it('asks which Amul Taaza Milk pack (Pouch vs Tetra Pack & size) and locks selection', () => {
    const item = parseGroceryLine('Amul Taaza milk')!;
    const prompt = detectItemAmbiguity(item);
    expect(prompt).not.toBeNull();
    expect(prompt?.groupId).toBe('amul-taaza-milk');
    expect(prompt?.options.map((o) => o.label)).toEqual(
      expect.arrayContaining(['500 ml Pouch', '1 L Pouch', '1 L Tetra Pack']),
    );

    const tetra = prompt!.options.find((o) => o.id === 'amul-taaza-1l-tetra')!;
    const locked = applyClarificationOption(item, tetra, 2);
    expect(locked).toMatchObject({
      brand: 'Amul',
      variant: 'toned',
      packSize: 1,
      unit: 'l',
      packFormat: 'Tetra Pack',
      quantity: 2,
      clarified: true,
    });
    expect(detectItemAmbiguity(locked)).toBeNull();
  });

  it('prioritizes 1 L options first when user wrote "Amul Taaza Toned Milk 1L"', () => {
    const item = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const prompt = detectItemAmbiguity(item);
    expect(prompt).not.toBeNull();
    expect(prompt?.options[0]?.packSize).toBe(1);
    expect(prompt?.options[0]?.unit).toBe('l');
    expect(prompt?.options[1]?.packSize).toBe(1);
    expect(prompt?.options[1]?.unit).toBe('l');
  });

  it('asks which exact Amul Milk variant when user types "Amul milk"', () => {
    const item = parseGroceryLine('Amul milk')!;
    const prompt = detectItemAmbiguity(item);
    expect(prompt?.groupId).toBe('amul-milk');
    expect(prompt?.options.some((o) => o.label.includes('Gold'))).toBe(true);
    expect(prompt?.options.some((o) => o.label.includes('Taaza'))).toBe(true);
  });

  it('handles voice-to-text "odoma spray" and offers Odomos spray, cream, and roll-on', () => {
    const item = parseGroceryLine('odoma spray')!;
    expect(item.brand).toBe('Odomos');
    const prompt = detectItemAmbiguity(item);
    expect(prompt).not.toBeNull();
    expect(prompt?.groupId).toBe('odomos');
    expect(prompt?.typoCorrection).toBe('Odomos');
    expect(prompt?.options.map((o) => o.label)).toEqual(
      expect.arrayContaining([
        'Non-Sticky Spray · 100 ml',
        'Non-Sticky Spray · 50 ml',
        'Naturals Cream · 100 g',
        'Fabric Roll-On · 8 ml',
      ]),
    );

    const suggestions = getSmartItemSuggestions('odoma', [], Date.now(), 8);
    expect(suggestions.some((s) => s.brand === 'Odomos')).toBe(true);
  });

  it('corrects "hudson milk" to Hatsun and asks Cow / Full Cream / Toned + size', () => {
    const item = parseGroceryLine('hudson milk')!;
    expect(item.brand).toBe('Hatsun');
    const prompt = detectItemAmbiguity(item);
    expect(prompt?.groupId).toBe('hatsun-milk');
  });

  it('does not nag on already unambiguous pantry items', () => {
    const exactLines = [
      'Aashirvaad Whole Wheat Atta 5 kg',
      'Tata Salt Iodised 1 kg',
      'Fortune Sunlite Refined Oil 1 L',
      'Brown Eggs 6 pcs',
      'Maggi Masala Noodles 280g x 3',
    ];
    for (const line of exactLines) {
      expect(detectItemAmbiguity(parseGroceryLine(line)!)).toBeNull();
    }
  });

  it('marks unknown items without pack size for optional live clarification', () => {
    const item = parseGroceryLine('Dabur Chyawanprash')!;
    const prompt = detectItemAmbiguity(item);
    expect(prompt).not.toBeNull();
    expect(prompt?.isUnknownItem).toBe(true);
    expect(prompt?.options).toHaveLength(0);
  });

  it('respects explicit packFormat (Pouch vs Tetra Pack) during matching', () => {
    const pouchItem = {
      ...parseGroceryLine('Amul Taaza Toned Milk 1L')!,
      packFormat: 'Pouch',
      clarified: true,
    };
    const tetraListing: Listing = {
      storeId: 'blinkit',
      productId: 'amul-tetra-1l',
      title: 'Amul Taaza Homogenised Toned Milk Tetra Pak',
      brand: 'Amul',
      variant: 'toned',
      packSize: 1,
      unit: 'l',
      mrpPaise: toPaise(80),
      pricePaise: toPaise(80),
      availability: 'available',
      offers: [],
      productUrl: 'https://blinkit.com/prn/amul-tetra',
    };
    const pouchListing: Listing = {
      ...tetraListing,
      productId: 'amul-pouch-1l',
      title: 'Amul Taaza Toned Milk Pouch',
    };

    const tetraEval = evaluateMatch(pouchItem, tetraListing);
    expect(tetraEval.label).toBe('similar');
    expect(tetraEval.reasons.some((r) => r.startsWith('Different format'))).toBe(true);
    expect(isMatchAcceptableForPlan(tetraEval, pouchItem)).toBe(false);

    const pouchEval = evaluateMatch(pouchItem, pouchListing);
    expect(pouchEval.label).toBe('exact');
    expect(isMatchAcceptableForPlan(pouchEval, pouchItem)).toBe(true);
  });

  it('deduplicates store host patterns for single batched permission requests', () => {
    const patterns = collectHostPatternsForStores([...ALL_STORE_IDS, 'zepto', 'blinkit']);
    expect(new Set(patterns).size).toBe(patterns.length);
    expect(patterns.length).toBeGreaterThanOrEqual(9);
  });

  it('prompts for common ambiguous categories and reorders based on user hints', () => {
    expect(detectItemAmbiguity(parseGroceryLine('milk')!)?.groupId).toBe('generic-milk');
    expect(detectItemAmbiguity(parseGroceryLine('Arokya milk')!)?.groupId).toBe('arokya-milk');
    expect(
      detectItemAmbiguity(parseGroceryLine('Amul Taaza 500ml')!)?.options[0]?.packSize,
    ).toBe(500);
    expect(
      detectItemAmbiguity(parseGroceryLine('Odomos cream')!)?.options[0]?.packFormat,
    ).toBe('Cream');
    expect(
      detectItemAmbiguity(parseGroceryLine('Odomos roll on')!)?.options[0]?.packFormat,
    ).toBe('Roll-On');
    expect(detectItemAmbiguity(parseGroceryLine('Goodknight refill')!)?.groupId).toBe(
      'mosquito-repellent',
    );
    expect(detectItemAmbiguity(parseGroceryLine('atta')!)?.groupId).toBe('atta');
    expect(detectItemAmbiguity(parseGroceryLine('oil')!)?.groupId).toBe('oil');
    expect(detectItemAmbiguity(parseGroceryLine('salt')!)?.groupId).toBe('salt');
    expect(detectItemAmbiguity(parseGroceryLine('eggs')!)?.groupId).toBe('eggs');
    expect(detectItemAmbiguity(parseGroceryLine('maggi')!)?.groupId).toBe('maggi');
    expect(detectItemAmbiguity(parseGroceryLine('curd')!)?.groupId).toBe('curd');
    expect(detectItemAmbiguity(parseGroceryLine('dettol')!)?.groupId).toBe('dettol');
    expect(detectItemAmbiguity(parseGroceryLine('bread')!)?.groupId).toBe('bread');
  });

  it('does not misclassify Cadbury Dairy Milk or flavored/non-dairy items as plain milk', () => {
    const dairyMilk = parseGroceryLine('Cadbury Dairy Milk')!;
    expect(dairyMilk.brand).toBe('Cadbury');
    const prompt = detectItemAmbiguity(dairyMilk);
    expect(prompt?.groupId).toBe('dairy-milk');
    expect(prompt?.isUnknownItem).toBe(false);
    expect(prompt?.options.some((o) => o.label.includes('Fruit & Nut'))).toBe(true);

    // Additional household disambiguators
    expect(detectItemAmbiguity(parseGroceryLine('cheese')!)?.groupId).toBe('cheese');
    expect(detectItemAmbiguity(parseGroceryLine('paneer')!)?.groupId).toBe('paneer');
    expect(detectItemAmbiguity(parseGroceryLine('dhal')!)?.groupId).toBe('dal');
    expect(detectItemAmbiguity(parseGroceryLine('rice')!)?.groupId).toBe('rice');
    expect(detectItemAmbiguity(parseGroceryLine('butter')!)?.groupId).toBe('butter');
    expect(detectItemAmbiguity(parseGroceryLine('tea')!)?.groupId).toBe('tea-coffee');
    expect(detectItemAmbiguity(parseGroceryLine('coffee')!)?.groupId).toBe('coffee');
    expect(detectItemAmbiguity(parseGroceryLine('ferrero rocher')!)?.groupId).toBe(
      'ferrero-rocher',
    );

    const nonMilkLines = [
      'Cadbury Dairy Milk Silk',
      'Britannia Milk Bikis',
      'Chocolate Milkshake',
      'Condensed Milk',
      'Buttermilk',
      'Almond Milk',
      'Hair Oil',
      'Bath Salt',
      'Eggless Cake',
      'Breadcrumbs',
    ];
    for (const line of nonMilkLines) {
      const p = detectItemAmbiguity(parseGroceryLine(line)!);
      expect(p?.groupId ?? 'none').not.toBe('generic-milk');
      expect(p?.groupId ?? 'none').not.toBe('oil');
      expect(p?.groupId ?? 'none').not.toBe('salt');
      expect(p?.groupId ?? 'none').not.toBe('eggs');
      expect(p?.groupId ?? 'none').not.toBe('bread');
    }
  });
});
