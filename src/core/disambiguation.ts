import type { RequestedItem, Unit } from './models';
import { formatPackSize } from './units';

export interface ClarificationOption {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly name: string;
  readonly brand?: string;
  readonly variant?: string;
  readonly packSize: number;
  readonly unit: Unit;
  readonly packFormat?: string;
}

export interface ItemClarificationPrompt {
  readonly groupId: string;
  readonly headline: string;
  readonly reason: string;
  readonly typoCorrection?: string;
  readonly isUnknownItem: boolean;
  readonly options: readonly ClarificationOption[];
}

interface DisambiguationGroup {
  readonly id: string;
  readonly headline: string;
  readonly reason: string;
  readonly match: (normalizedText: string, item: RequestedItem) => boolean;
  /**
   * Returns true if the item is already specific enough for this group and should NOT prompt.
   */
  readonly isAlreadySpecific: (normalizedText: string, item: RequestedItem) => boolean;
  readonly options: readonly ClarificationOption[];
  readonly reorderOptions?: (
    normalizedText: string,
    options: readonly ClarificationOption[],
  ) => readonly ClarificationOption[];
}

const TYPO_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/\b(?:odoma|odomous|odomus|odmos)\b/gi, 'Odomos', 'Odomos'],
  [/\b(?:hudson|hatson)\b/gi, 'Hatsun', 'Hatsun'],
  [/\b(?:ashirwad|aashirwad|ashirvaad)\b/gi, 'Aashirvaad', 'Aashirvaad'],
  [/\b(?:maggie|magi)\b/gi, 'Maggi', 'Maggi'],
  [/\bamul\s+taza\b/gi, 'Amul Taaza', 'Amul Taaza'],
  [/\bamultaza\b/gi, 'Amul Taaza', 'Amul Taaza'],
  [/\btaza\s+milk\b/gi, 'Taaza Milk', 'Taaza Milk'],
  [/\bgood\s+night\b/gi, 'Goodknight', 'Goodknight'],
  [/\ballout\b/gi, 'All Out', 'All Out'],
  [/\bdetol\b/gi, 'Dettol', 'Dettol'],
  [/\bsurfexcel\b/gi, 'Surf Excel', 'Surf Excel'],
  [/\b(?:forchun|fortun)\b/gi, 'Fortune', 'Fortune'],
  [/\barogya\b/gi, 'Arokya', 'Arokya'],
  [/\b(?:dhal|daal)\b/gi, 'Dal', 'Dal'],
  [/\b(?:paner|panir)\b/gi, 'Paneer', 'Paneer'],
  [/\b(?:cheez|chees)\b/gi, 'Cheese', 'Cheese'],
  [/\bcoffe\b/gi, 'Coffee', 'Coffee'],
  [/\b(?:biscut|biscit)\b/gi, 'Biscuit', 'Biscuit'],
  [/\bshampo\b/gi, 'Shampoo', 'Shampoo'],
  [/\b(?:ferero|ferrerro)\b/gi, 'Ferrero', 'Ferrero'],
  [/\b(?:cadburry|cadbery)\b/gi, 'Cadbury', 'Cadbury'],
];

/**
 * Normalizes common voice-to-text & spelling mistakes (e.g. "odoma" -> "Odomos",
 * "hudson" -> "Hatsun", "maggie" -> "Maggi").
 */
export function normalizeInputTypos(input: string): string {
  let out = input;
  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Returns a gentle human-friendly correction suggestion if the user typed a known
 * voice-to-text / typo word, e.g. "Odomos" for "odoma spray".
 */
export function detectTypoCorrection(raw: string): string | undefined {
  for (const [pattern, , display] of TYPO_REPLACEMENTS) {
    pattern.lastIndex = 0;
    if (pattern.test(raw)) {
      return display;
    }
  }
  return undefined;
}

function normalizedCombined(item: RequestedItem): string {
  const combined = [item.brand, item.variant, item.name, item.packFormat, item.rawText]
    .filter(Boolean)
    .join(' ');
  return normalizeInputTypos(combined)
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasPackSize(item: RequestedItem): boolean {
  return item.packSize !== undefined && item.packSize > 0 && item.unit !== undefined;
}

function hasMilkFormat(text: string, item: RequestedItem): boolean {
  if (item.packFormat) return true;
  return /\b(pouch|tetra\s*pak|tetra\s*pack|tetra|carton|homogenis|homogeniz|uht)\b/i.test(
    text,
  );
}

function isNonPlainMilkProduct(text: string): boolean {
  return /\b(dairy\s*milk|cadbury|chocolate|choco|silk|crackle|fruit\s*(?:and|&)\s*nut|roast\s*almond|bubbly|lickables|bikis|milkshake|shake|condensed|milkmaid|powder|biscuit|cookie|cake|candy|toffee|soap|body\s*wash|lotion|moisturiz|moisturis|cleanser|face\s*wash|buttermilk|butter\s*milk|chaas|rose\s*milk|badam\s*milk|almond\s*milk|oat\s*milk|soy\s*milk|soya\s*milk|coconut\s*milk|flavour(?:ed)?|flavor(?:ed)?)\b/.test(
    text,
  );
}

const DISAMBIGUATION_GROUPS: readonly DisambiguationGroup[] = [
  {
    id: 'amul-taaza-milk',
    headline: 'Which Amul Taaza Milk pack do you want?',
    reason: 'Amul Taaza comes in fresh pouches and long-life Tetra Packs of different sizes.',
    match: (text) => /\bamul\b/.test(text) && /\btaaza\b/.test(text),
    isAlreadySpecific: (text, item) => hasPackSize(item) && hasMilkFormat(text, item),
    options: [
      {
        id: 'amul-taaza-500ml-pouch',
        label: '500 ml Pouch',
        detail: 'Fresh toned milk · daily pouch',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'amul-taaza-1l-pouch',
        label: '1 L Pouch',
        detail: 'Fresh toned milk · family pouch',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'amul-taaza-500ml-tetra',
        label: '500 ml Tetra Pack',
        detail: 'Homogenised toned milk · carton',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Tetra Pack',
      },
      {
        id: 'amul-taaza-1l-tetra',
        label: '1 L Tetra Pack',
        detail: 'Homogenised toned milk · carton',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Tetra Pack',
      },
      {
        id: 'amul-taaza-200ml-tetra',
        label: '200 ml Tetra Pack',
        detail: 'Small homogenised toned carton',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 200,
        unit: 'ml',
        packFormat: 'Tetra Pack',
      },
    ],
    reorderOptions: (text, options) => {
      // If user already mentioned "1 l" / "1l", put 1 L choices first.
      if (/\b1\s*(?:l|ltr|litre|liter)\b/.test(text)) {
        return [
          ...options.filter((o) => o.packSize === 1 && o.unit === 'l'),
          ...options.filter((o) => !(o.packSize === 1 && o.unit === 'l')),
        ];
      }
      if (/\b500\s*ml\b/.test(text)) {
        return [
          ...options.filter((o) => o.packSize === 500 && o.unit === 'ml'),
          ...options.filter((o) => !(o.packSize === 500 && o.unit === 'ml')),
        ];
      }
      return options;
    },
  },
  {
    id: 'amul-milk',
    headline: 'Which exact Amul Milk did you mean?',
    reason:
      'Pick the milk type, pack style (Pouch or Tetra Pack), and size once so every store matches it.',
    match: (text) => /\bamul\b/.test(text) && /\bmilk\b/.test(text),
    isAlreadySpecific: (text, item) =>
      hasPackSize(item) &&
      hasMilkFormat(text, item) &&
      /\b(taaza|gold|shakti|toned|full cream)\b/.test(text),
    options: [
      {
        id: 'amul-taaza-500-pouch',
        label: 'Taaza Toned · 500 ml Pouch',
        detail: 'Fresh daily pouch',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'amul-taaza-1l-pouch',
        label: 'Taaza Toned · 1 L Pouch',
        detail: 'Fresh family pouch',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'amul-taaza-1l-tetra',
        label: 'Taaza Toned · 1 L Tetra Pack',
        detail: 'Homogenised long-life carton',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Tetra Pack',
      },
      {
        id: 'amul-gold-500-pouch',
        label: 'Gold Full Cream · 500 ml Pouch',
        detail: 'Rich full cream pouch',
        name: 'Gold Milk',
        brand: 'Amul',
        variant: 'full cream',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'amul-gold-1l-tetra',
        label: 'Gold Full Cream · 1 L Tetra Pack',
        detail: 'Homogenised full cream carton',
        name: 'Gold Milk',
        brand: 'Amul',
        variant: 'full cream',
        packSize: 1,
        unit: 'l',
        packFormat: 'Tetra Pack',
      },
      {
        id: 'amul-shakti-500-pouch',
        label: 'Shakti · 500 ml Pouch',
        detail: 'Standardised milk pouch',
        name: 'Shakti Milk',
        brand: 'Amul',
        variant: 'shakti',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'hatsun-milk',
    headline: 'Which Hatsun Milk do you want?',
    reason: 'Hatsun sells Cow Milk, Full Cream, and Toned in 500 ml and 1 L pouches.',
    match: (text) => /\bhatsun\b/.test(text) && /\bmilk\b/.test(text),
    isAlreadySpecific: (text, item) =>
      hasPackSize(item) && /\b(cow|full cream|toned)\b/.test(text),
    options: [
      {
        id: 'hatsun-cow-500',
        label: 'Cow Milk · 500 ml Pouch',
        name: 'Cow Milk',
        brand: 'Hatsun',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-cow-1l',
        label: 'Cow Milk · 1 L Pouch',
        name: 'Cow Milk',
        brand: 'Hatsun',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-fc-500',
        label: 'Full Cream · 500 ml Pouch',
        name: 'Full Cream Milk',
        brand: 'Hatsun',
        variant: 'full cream',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-fc-1l',
        label: 'Full Cream · 1 L Pouch',
        name: 'Full Cream Milk',
        brand: 'Hatsun',
        variant: 'full cream',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-toned-500',
        label: 'Toned Milk · 500 ml Pouch',
        name: 'Toned Milk',
        brand: 'Hatsun',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-toned-1l',
        label: 'Toned Milk · 1 L Pouch',
        name: 'Toned Milk',
        brand: 'Hatsun',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'arokya-milk',
    headline: 'Which Arokya Milk do you want?',
    reason: 'Choose Full Cream or Toned and the pouch size.',
    match: (text) => /\barokya\b/.test(text) && /\bmilk\b/.test(text),
    isAlreadySpecific: (text, item) =>
      hasPackSize(item) && /\b(full cream|toned)\b/.test(text),
    options: [
      {
        id: 'arokya-fc-500',
        label: 'Full Cream · 500 ml Pouch',
        name: 'Full Cream Milk',
        brand: 'Arokya',
        variant: 'full cream',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'arokya-fc-1l',
        label: 'Full Cream · 1 L Pouch',
        name: 'Full Cream Milk',
        brand: 'Arokya',
        variant: 'full cream',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'arokya-toned-500',
        label: 'Toned Milk · 500 ml Pouch',
        name: 'Toned Milk',
        brand: 'Arokya',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'arokya-toned-1l',
        label: 'Toned Milk · 1 L Pouch',
        name: 'Toned Milk',
        brand: 'Arokya',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'generic-milk',
    headline: 'Which brand and size of Milk did you mean?',
    reason: 'Milk prices vary a lot by brand, fat type, and Pouch vs Tetra Pack.',
    match: (text) => /\b(milk|paal)\b/.test(text) && !isNonPlainMilkProduct(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'milk-amul-taaza-1l-tetra',
        label: 'Amul Taaza · 1 L Tetra Pack',
        detail: 'Homogenised toned milk',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        packFormat: 'Tetra Pack',
      },
      {
        id: 'milk-amul-taaza-500-pouch',
        label: 'Amul Taaza · 500 ml Pouch',
        detail: 'Fresh toned pouch',
        name: 'Taaza Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'milk-hatsun-cow-500',
        label: 'Hatsun Cow · 500 ml Pouch',
        name: 'Cow Milk',
        brand: 'Hatsun',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'milk-arokya-fc-500',
        label: 'Arokya Full Cream · 500 ml Pouch',
        name: 'Full Cream Milk',
        brand: 'Arokya',
        variant: 'full cream',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
      {
        id: 'milk-aavin-toned-500',
        label: 'Aavin Toned · 500 ml Pouch',
        name: 'Toned Milk',
        brand: 'Aavin',
        variant: 'toned',
        packSize: 500,
        unit: 'ml',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'odomos',
    headline: 'Which Odomos pack did you mean?',
    reason:
      'Odomos comes as Non-Sticky Spray, Naturals Cream, and Fabric Roll-On in multiple sizes.',
    match: (text) => /\bodomos\b/.test(text),
    isAlreadySpecific: (text, item) =>
      hasPackSize(item) && /\b(spray|cream|roll\s*on|rollon)\b/.test(text),
    options: [
      {
        id: 'odomos-spray-100ml',
        label: 'Non-Sticky Spray · 100 ml',
        detail: 'Mosquito repellent spray bottle',
        name: 'Mosquito Spray',
        brand: 'Odomos',
        variant: 'spray',
        packSize: 100,
        unit: 'ml',
        packFormat: 'Spray',
      },
      {
        id: 'odomos-spray-50ml',
        label: 'Non-Sticky Spray · 50 ml',
        detail: 'Travel spray bottle',
        name: 'Mosquito Spray',
        brand: 'Odomos',
        variant: 'spray',
        packSize: 50,
        unit: 'ml',
        packFormat: 'Spray',
      },
      {
        id: 'odomos-cream-100g',
        label: 'Naturals Cream · 100 g',
        detail: 'Skin mosquito repellent tube',
        name: 'Mosquito Cream',
        brand: 'Odomos',
        variant: 'cream',
        packSize: 100,
        unit: 'g',
        packFormat: 'Cream',
      },
      {
        id: 'odomos-cream-50g',
        label: 'Naturals Cream · 50 g',
        detail: 'Small repellent cream tube',
        name: 'Mosquito Cream',
        brand: 'Odomos',
        variant: 'cream',
        packSize: 50,
        unit: 'g',
        packFormat: 'Cream',
      },
      {
        id: 'odomos-rollon-8ml',
        label: 'Fabric Roll-On · 8 ml',
        detail: 'Apply on clothes',
        name: 'Fabric Roll-On',
        brand: 'Odomos',
        variant: 'roll on',
        packSize: 8,
        unit: 'ml',
        packFormat: 'Roll-On',
      },
    ],
    reorderOptions: (text, options) => {
      if (/\bcream\b/.test(text)) {
        return [
          ...options.filter((o) => o.packFormat === 'Cream'),
          ...options.filter((o) => o.packFormat !== 'Cream'),
        ];
      }
      if (/\broll\s*on\b/.test(text)) {
        return [
          ...options.filter((o) => o.packFormat === 'Roll-On'),
          ...options.filter((o) => o.packFormat !== 'Roll-On'),
        ];
      }
      return options;
    },
  },
  {
    id: 'mosquito-repellent',
    headline: 'Which mosquito repellent pack do you want?',
    reason: 'Pick the brand, type (Refill, Spray, or Cream), and pack size.',
    match: (text) => /\b(goodknight|all out|mosquito)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'goodknight-refill-45ml',
        label: 'Goodknight Flash Refill · 45 ml',
        name: 'Gold Flash Refill',
        brand: 'Goodknight',
        variant: 'refill',
        packSize: 45,
        unit: 'ml',
        packFormat: 'Refill',
      },
      {
        id: 'goodknight-refill-90ml',
        label: 'Goodknight Refill Twin · 90 ml',
        detail: '2 × 45 ml pack',
        name: 'Gold Flash Refill',
        brand: 'Goodknight',
        variant: 'refill',
        packSize: 90,
        unit: 'ml',
        packFormat: 'Refill',
      },
      {
        id: 'allout-refill-45ml',
        label: 'All Out Ultra Refill · 45 ml',
        name: 'Ultra Refill',
        brand: 'All Out',
        variant: 'refill',
        packSize: 45,
        unit: 'ml',
        packFormat: 'Refill',
      },
      {
        id: 'allout-refill-90ml',
        label: 'All Out Refill Twin · 90 ml',
        detail: '2 × 45 ml pack',
        name: 'Ultra Refill',
        brand: 'All Out',
        variant: 'refill',
        packSize: 90,
        unit: 'ml',
        packFormat: 'Refill',
      },
      {
        id: 'repel-odomos-100ml',
        label: 'Odomos Spray · 100 ml',
        name: 'Mosquito Spray',
        brand: 'Odomos',
        variant: 'spray',
        packSize: 100,
        unit: 'ml',
        packFormat: 'Spray',
      },
    ],
  },
  {
    id: 'atta',
    headline: 'Which Atta brand and bag size?',
    reason:
      'Picking the exact weight (1 kg, 5 kg, or 10 kg) avoids comparing mismatched bags.',
    match: (text) => /\b(atta|wheat flour)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'aashirvaad-5kg',
        label: 'Aashirvaad Whole Wheat · 5 kg',
        name: 'Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 5,
        unit: 'kg',
      },
      {
        id: 'aashirvaad-10kg',
        label: 'Aashirvaad Whole Wheat · 10 kg',
        name: 'Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 10,
        unit: 'kg',
      },
      {
        id: 'aashirvaad-1kg',
        label: 'Aashirvaad Whole Wheat · 1 kg',
        name: 'Atta',
        brand: 'Aashirvaad',
        variant: 'whole wheat',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'pillsbury-5kg',
        label: 'Pillsbury Whole Wheat · 5 kg',
        name: 'Atta',
        brand: 'Pillsbury',
        variant: 'whole wheat',
        packSize: 5,
        unit: 'kg',
      },
      {
        id: 'aashirvaad-multi-5kg',
        label: 'Aashirvaad Multigrain · 5 kg',
        name: 'Atta',
        brand: 'Aashirvaad',
        variant: 'multigrain',
        packSize: 5,
        unit: 'kg',
      },
    ],
  },
  {
    id: 'oil',
    headline: 'Which cooking oil and pack size?',
    reason: 'Select the brand and bottle/pouch size you want to compare.',
    match: (text) =>
      /\b(oil|sunlite|ennai)\b/.test(text) &&
      !/\b(hair|baby|beard|body|essential|massage|perfume|engine|lamp|eucalyptus)\s*oil\b/.test(
        text,
      ),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'fortune-sunlite-1l',
        label: 'Fortune Sunlite · 1 L Pouch',
        name: 'Sunlite Oil',
        brand: 'Fortune',
        variant: 'refined',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'fortune-sunlite-5l',
        label: 'Fortune Sunlite · 5 L Jar',
        name: 'Sunlite Oil',
        brand: 'Fortune',
        variant: 'refined',
        packSize: 5,
        unit: 'l',
        packFormat: 'Jar',
      },
      {
        id: 'gold-winner-1l',
        label: 'Gold Winner · 1 L Pouch',
        name: 'Sunflower Oil',
        brand: 'Gold Winner',
        variant: 'refined',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
      {
        id: 'gold-winner-5l',
        label: 'Gold Winner · 5 L Can',
        name: 'Sunflower Oil',
        brand: 'Gold Winner',
        variant: 'refined',
        packSize: 5,
        unit: 'l',
        packFormat: 'Can',
      },
      {
        id: 'saffola-gold-1l',
        label: 'Saffola Gold · 1 L Pouch',
        name: 'Gold Cooking Oil',
        brand: 'Saffola',
        packSize: 1,
        unit: 'l',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'salt',
    headline: 'Which salt type and pack size?',
    reason: 'Regular iodised, low-sodium Lite, and rock salt are priced differently.',
    match: (text) =>
      /\b(salt|namak|uppu)\b/.test(text) && !/\b(bath|epsom)\s*salt\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'tata-salt-1kg',
        label: 'Tata Iodised · 1 kg',
        name: 'Salt',
        brand: 'Tata',
        variant: 'iodised',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'tata-lite-1kg',
        label: 'Tata Salt Lite · 1 kg',
        detail: 'Low sodium',
        name: 'Salt Lite',
        brand: 'Tata',
        variant: 'iodised',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'tata-rock-1kg',
        label: 'Tata Rock Salt · 1 kg',
        name: 'Rock Salt',
        brand: 'Tata',
        variant: 'rock',
        packSize: 1,
        unit: 'kg',
      },
    ],
  },
  {
    id: 'eggs',
    headline: 'Which eggs and tray count?',
    reason: 'Pick brown or white eggs and how many eggs are in one pack.',
    match: (text) =>
      /\b(egg|eggs|muttai)\b/.test(text) &&
      !/\b(eggless|kinder|egg\s*roll|egg\s*noodle)\b/.test(text),
    isAlreadySpecific: (_text, item) => hasPackSize(item) && Boolean(item.variant),
    options: [
      {
        id: 'brown-eggs-6',
        label: 'Brown Eggs · 6 pcs',
        name: 'Eggs',
        variant: 'brown',
        packSize: 6,
        unit: 'pc',
      },
      {
        id: 'brown-eggs-12',
        label: 'Brown Eggs · 12 pcs',
        name: 'Eggs',
        variant: 'brown',
        packSize: 12,
        unit: 'pc',
      },
      {
        id: 'white-eggs-6',
        label: 'White Eggs · 6 pcs',
        name: 'Eggs',
        variant: 'white',
        packSize: 6,
        unit: 'pc',
      },
      {
        id: 'white-eggs-12',
        label: 'White Eggs · 12 pcs',
        name: 'Eggs',
        variant: 'white',
        packSize: 12,
        unit: 'pc',
      },
      {
        id: 'white-eggs-30',
        label: 'White Eggs · 30 pcs Tray',
        name: 'Eggs',
        variant: 'white',
        packSize: 30,
        unit: 'pc',
      },
    ],
  },
  {
    id: 'maggi',
    headline: 'Which Maggi Noodles pack size?',
    reason: 'Single 70 g, 2-pack, 4-pack (280 g), and 8-pack are listed separately.',
    match: (text) => /\b(maggi|noodle|noodles)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'maggi-70g',
        label: 'Single Pack · 70 g',
        name: 'Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 70,
        unit: 'g',
      },
      {
        id: 'maggi-140g',
        label: '2-Pack · 140 g',
        name: 'Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 140,
        unit: 'g',
      },
      {
        id: 'maggi-280g',
        label: '4-Pack · 280 g',
        name: 'Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 280,
        unit: 'g',
      },
      {
        id: 'maggi-420g',
        label: '6-Pack · 420 g',
        name: 'Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 420,
        unit: 'g',
      },
      {
        id: 'maggi-560g',
        label: '8-Pack · 560 g',
        name: 'Noodles',
        brand: 'Maggi',
        variant: 'masala',
        packSize: 560,
        unit: 'g',
      },
    ],
  },
  {
    id: 'curd',
    headline: 'Which Curd brand and size?',
    reason: 'Choose your preferred brand and pouch or cup weight.',
    match: (text) =>
      /\b(curd|dahi|thayir)\b/.test(text) && !/\b(curd\s*rice|curd\s*chilli)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'hatsun-curd-500g',
        label: 'Hatsun Curd · 500 g Pouch',
        name: 'Curd',
        brand: 'Hatsun',
        packSize: 500,
        unit: 'g',
        packFormat: 'Pouch',
      },
      {
        id: 'hatsun-curd-1kg',
        label: 'Hatsun Curd · 1 kg',
        name: 'Curd',
        brand: 'Hatsun',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'milky-mist-curd-400g',
        label: 'Milky Mist Curd · 400 g Cup',
        name: 'Curd',
        brand: 'Milky Mist',
        packSize: 400,
        unit: 'g',
      },
      {
        id: 'amul-dahi-400g',
        label: 'Amul Masti Dahi · 400 g Cup',
        name: 'Curd',
        brand: 'Amul',
        packSize: 400,
        unit: 'g',
      },
    ],
  },
  {
    id: 'dettol',
    headline: 'Which Dettol product and size?',
    reason: 'Pick Antiseptic Liquid or Handwash and the bottle size.',
    match: (text) => /\bdettol\b/.test(text),
    isAlreadySpecific: (_text, item) => hasPackSize(item) && Boolean(item.variant),
    options: [
      {
        id: 'dettol-liquid-125ml',
        label: 'Antiseptic Liquid · 125 ml',
        name: 'Antiseptic Liquid',
        brand: 'Dettol',
        variant: 'antiseptic',
        packSize: 125,
        unit: 'ml',
        packFormat: 'Bottle',
      },
      {
        id: 'dettol-liquid-250ml',
        label: 'Antiseptic Liquid · 250 ml',
        name: 'Antiseptic Liquid',
        brand: 'Dettol',
        variant: 'antiseptic',
        packSize: 250,
        unit: 'ml',
        packFormat: 'Bottle',
      },
      {
        id: 'dettol-liquid-550ml',
        label: 'Antiseptic Liquid · 550 ml',
        name: 'Antiseptic Liquid',
        brand: 'Dettol',
        variant: 'antiseptic',
        packSize: 550,
        unit: 'ml',
        packFormat: 'Bottle',
      },
      {
        id: 'dettol-handwash-200ml',
        label: 'Original Handwash · 200 ml',
        name: 'Handwash',
        brand: 'Dettol',
        variant: 'handwash',
        packSize: 200,
        unit: 'ml',
        packFormat: 'Pump',
      },
      {
        id: 'dettol-handwash-675ml',
        label: 'Handwash Refill · 675 ml',
        name: 'Handwash',
        brand: 'Dettol',
        variant: 'handwash',
        packSize: 675,
        unit: 'ml',
        packFormat: 'Pouch',
      },
    ],
  },
  {
    id: 'bread',
    headline: 'Which Bread type and size?',
    reason: 'Pick whole wheat, milk bread, or multigrain.',
    match: (text) =>
      /\bbread\b/.test(text) && !/\b(bread\s*crumb|breadcrumbs|bread\s*spread)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'britannia-ww-400g',
        label: 'Britannia Whole Wheat · 400 g',
        name: 'Whole Wheat Bread',
        brand: 'Britannia',
        variant: 'whole wheat',
        packSize: 400,
        unit: 'g',
      },
      {
        id: 'modern-milk-400g',
        label: 'Modern Milk Bread · 400 g',
        name: 'Milk Bread',
        brand: 'Modern',
        packSize: 400,
        unit: 'g',
      },
      {
        id: 'britannia-multi-400g',
        label: 'Britannia Multigrain · 400 g',
        name: 'Multigrain Bread',
        brand: 'Britannia',
        variant: 'multigrain',
        packSize: 400,
        unit: 'g',
      },
    ],
  },
  {
    id: 'cheese',
    headline: 'Which Cheese format and pack size?',
    reason: 'Slices, cubes, block, and mozzarella have very different prices per 100 g.',
    match: (text) => /\bcheese\b/.test(text),
    isAlreadySpecific: (_text, item) =>
      hasPackSize(item) &&
      Boolean(item.brand) &&
      /\b(slice|cube|block|mozzarella)\b/i.test(`${item.name} ${item.variant ?? ''}`),
    options: [
      {
        id: 'amul-cheese-slices-200',
        label: 'Amul Slices · 200 g',
        name: 'Cheese Slices',
        brand: 'Amul',
        variant: 'processed',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'amul-cheese-cubes-200',
        label: 'Amul Cubes · 200 g',
        name: 'Cheese Cubes',
        brand: 'Amul',
        variant: 'processed',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'amul-cheese-block-200',
        label: 'Amul Block · 200 g',
        name: 'Cheese Block',
        brand: 'Amul',
        variant: 'processed',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'amul-mozzarella-200',
        label: 'Amul Mozzarella · 200 g',
        name: 'Mozzarella Cheese',
        brand: 'Amul',
        variant: 'diced',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'britannia-cheese-slices-200',
        label: 'Britannia Slices · 200 g',
        name: 'Cheese Slices',
        brand: 'Britannia',
        packSize: 200,
        unit: 'g',
      },
    ],
  },
  {
    id: 'paneer',
    headline: 'Which Paneer brand and size?',
    reason: 'Most households pick 200 g or 500 g fresh paneer.',
    match: (text) => /\bpaneer\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'amul-paneer-200',
        label: 'Amul Paneer · 200 g',
        name: 'Paneer',
        brand: 'Amul',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'milky-mist-paneer-200',
        label: 'Milky Mist · 200 g',
        name: 'Paneer',
        brand: 'Milky Mist',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'hatsun-paneer-200',
        label: 'Hatsun Paneer · 200 g',
        name: 'Paneer',
        brand: 'Hatsun',
        packSize: 200,
        unit: 'g',
      },
      {
        id: 'id-paneer-200',
        label: 'ID Fresh Paneer · 200 g',
        name: 'Fresh Paneer',
        brand: 'ID Fresh',
        packSize: 200,
        unit: 'g',
      },
    ],
  },
  {
    id: 'dal',
    headline: 'Which Dal / Dhal and pack size?',
    reason: 'Pick the dal variety and weight so stores compare the same lentil.',
    match: (text) =>
      /\b(dal|paruppu)\b/.test(text) && !/\b(roasted|pottukadalai)\b/.test(text),
    isAlreadySpecific: (_text, item) =>
      hasPackSize(item) && /\b(toor|moong|urad|chana|masoor)\b/i.test(item.name),
    options: [
      {
        id: 'toor-dal-1kg',
        label: 'Toor Dal · 1 kg',
        name: 'Toor Dal',
        brand: 'Tata Sampann',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'moong-dal-1kg',
        label: 'Moong Dal · 1 kg',
        name: 'Moong Dal',
        brand: 'Tata Sampann',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'urad-dal-1kg',
        label: 'Urad Dal · 1 kg',
        name: 'Urad Dal',
        brand: 'Udhaiyam',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'chana-dal-1kg',
        label: 'Chana Dal · 1 kg',
        name: 'Chana Dal',
        brand: 'Tata Sampann',
        packSize: 1,
        unit: 'kg',
      },
      {
        id: 'masoor-dal-1kg',
        label: 'Masoor Dal · 1 kg',
        name: 'Masoor Dal',
        brand: 'Tata Sampann',
        packSize: 1,
        unit: 'kg',
      },
    ],
  },
  {
    id: 'rice',
    headline: 'Which Rice variety and bag size?',
    reason: 'Basmati, Sona Masoori, Ponni, and Idli Rice differ widely in price.',
    match: (text) =>
      /\b(rice|arisi|chawal)\b/.test(text) &&
      !/\b(rice\s*flour|curd\s*rice|rice\s*bran|rice\s*cake|puffed\s*rice)\b/.test(text),
    isAlreadySpecific: (_text, item) =>
      hasPackSize(item) &&
      /\b(basmati|sona masoori|ponni|idli)\b/i.test(`${item.name} ${item.variant ?? ''}`),
    options: [
      {
        id: 'sona-masoori-5kg',
        label: 'Sona Masoori · 5 kg',
        name: 'Sona Masoori Rice',
        packSize: 5,
        unit: 'kg',
      },
      {
        id: 'india-gate-basmati-5kg',
        label: 'India Gate Basmati · 5 kg',
        name: 'Basmati Rice',
        brand: 'India Gate',
        variant: 'basmati',
        packSize: 5,
        unit: 'kg',
      },
      {
        id: 'ponni-rice-5kg',
        label: 'Ponni Boiled · 5 kg',
        name: 'Ponni Boiled Rice',
        packSize: 5,
        unit: 'kg',
      },
      {
        id: 'idli-rice-5kg',
        label: 'Idli Rice · 5 kg',
        name: 'Idli Rice',
        brand: 'Udhaiyam',
        packSize: 5,
        unit: 'kg',
      },
    ],
  },
  {
    id: 'dairy-milk',
    headline: 'Which Cadbury Dairy Milk bar and weight?',
    reason: 'Classic, Fruit & Nut, and Silk come in several gram weights.',
    match: (text) => /\bdairy\s*milk\b/.test(text),
    isAlreadySpecific: (_text, item) => hasPackSize(item),
    options: [
      {
        id: 'dm-classic-30g',
        label: 'Classic · 30 g',
        name: 'Dairy Milk Chocolate',
        brand: 'Cadbury',
        packSize: 30,
        unit: 'g',
      },
      {
        id: 'dm-classic-50g',
        label: 'Classic · 50 g',
        name: 'Dairy Milk Chocolate',
        brand: 'Cadbury',
        packSize: 50,
        unit: 'g',
      },
      {
        id: 'dm-fruitnut-36g',
        label: 'Fruit & Nut · 36 g',
        name: 'Dairy Milk Fruit & Nut',
        brand: 'Cadbury',
        packSize: 36,
        unit: 'g',
      },
      {
        id: 'dm-silk-60g',
        label: 'Silk · 60 g',
        name: 'Dairy Milk Silk',
        brand: 'Cadbury',
        variant: 'silk',
        packSize: 60,
        unit: 'g',
      },
    ],
  },
  {
    id: 'ferrero-rocher',
    headline: 'Which Ferrero Rocher pack size?',
    reason: 'Classic Gift Pack and Moments come in different gram weights.',
    match: (text) => /\bferrero\b/.test(text),
    isAlreadySpecific: (_text, item) => hasPackSize(item),
    options: [
      {
        id: 'ferrero-50g',
        label: 'Gift Pack (4 pcs) · 50 g',
        name: 'Ferrero Rocher Gift Pack',
        brand: 'Ferrero',
        packSize: 50,
        unit: 'g',
      },
      {
        id: 'ferrero-moments-58g',
        label: 'Moments Gift Pack · 58 g',
        name: 'Ferrero Rocher Moments',
        brand: 'Ferrero',
        packSize: 58,
        unit: 'g',
      },
      {
        id: 'ferrero-200g',
        label: 'Gift Pack (16 pcs) · 200 g',
        name: 'Ferrero Rocher Gift Pack',
        brand: 'Ferrero',
        packSize: 200,
        unit: 'g',
      },
    ],
  },
  {
    id: 'butter',
    headline: 'Which Butter and pack size?',
    reason: 'Salted and unsalted butter come in 100 g and 500 g packs.',
    match: (text) =>
      /\bbutter\b/.test(text) && !/\b(peanut|buttermilk|butter\s*milk|biscuit)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'amul-butter-100',
        label: 'Amul Salted · 100 g',
        name: 'Butter',
        brand: 'Amul',
        variant: 'salted',
        packSize: 100,
        unit: 'g',
      },
      {
        id: 'amul-butter-500',
        label: 'Amul Salted · 500 g',
        name: 'Butter',
        brand: 'Amul',
        variant: 'salted',
        packSize: 500,
        unit: 'g',
      },
      {
        id: 'amul-unsalted-100',
        label: 'Amul Unsalted · 100 g',
        name: 'Butter',
        brand: 'Amul',
        variant: 'unsalted',
        packSize: 100,
        unit: 'g',
      },
    ],
  },
  {
    id: 'tea-coffee',
    headline: 'Which Tea pack do you want?',
    reason: 'Pick your tea brand and pack weight.',
    match: (text) =>
      /\b(tea|chai)\b/.test(text) && !/\b(biscuit|rusk|toastea|green\s*tea)\b/.test(text),
    isAlreadySpecific: (_text, item) => Boolean(item.brand) && hasPackSize(item),
    options: [
      {
        id: 'red-label-500',
        label: 'Red Label · 500 g',
        name: 'Tea',
        brand: 'Red Label',
        packSize: 500,
        unit: 'g',
      },
      {
        id: 'taj-mahal-500',
        label: 'Taj Mahal · 500 g',
        name: 'Tea',
        brand: 'Taj Mahal',
        packSize: 500,
        unit: 'g',
      },
      {
        id: 'tata-tea-gold-500',
        label: 'Tata Tea Gold · 500 g',
        name: 'Gold Tea',
        brand: 'Tata',
        packSize: 500,
        unit: 'g',
      },
    ],
  },
  {
    id: 'coffee',
    headline: 'Which Coffee and jar/pack size?',
    reason: 'Pick Instant or Filter Coffee and pack weight.',
    match: (text) => /\bcoffee\b/.test(text),
    isAlreadySpecific: (_text, item) => hasPackSize(item),
    options: [
      {
        id: 'bru-100',
        label: 'Bru Instant · 100 g',
        name: 'Instant Coffee',
        brand: 'Bru',
        packSize: 100,
        unit: 'g',
      },
      {
        id: 'nescafe-100',
        label: 'Nescafe Classic · 100 g',
        name: 'Classic Instant Coffee',
        brand: 'Nescafe',
        variant: 'classic',
        packSize: 100,
        unit: 'g',
      },
      {
        id: 'filter-coffee-200',
        label: 'Filter Coffee · 200 g',
        name: 'Filter Coffee Powder',
        packSize: 200,
        unit: 'g',
      },
    ],
  },
];

/**
 * Detects whether a drafted grocery item is ambiguous (missing size, pack format like
 * Pouch vs Tetra Pack, or product type like Odomos Spray vs Cream).
 * Returns `null` when the item is already unambiguous or explicitly confirmed.
 */
export function detectItemAmbiguity(item: RequestedItem): ItemClarificationPrompt | null {
  if (item.clarified === true) return null;
  const trimmedName = item.name.trim();
  if (trimmedName.length < 2) return null;

  const text = normalizedCombined(item);
  const typoCorrection = detectTypoCorrection(
    [item.brand, item.name, item.rawText].filter(Boolean).join(' '),
  );

  for (const group of DISAMBIGUATION_GROUPS) {
    if (!group.match(text, item)) continue;
    if (group.isAlreadySpecific(text, item)) {
      return null;
    }
    const ordered = group.reorderOptions
      ? group.reorderOptions(text, group.options)
      : group.options;
    return {
      groupId: group.id,
      headline: group.headline,
      reason: group.reason,
      typoCorrection,
      isUnknownItem: false,
      options: ordered,
    };
  }

  // Generic fallback for any item not in our local dictionary that still lacks a pack size.
  if (!hasPackSize(item)) {
    const label = [item.brand, item.name].filter(Boolean).join(' ').trim();
    return {
      groupId: 'missing-size',
      headline: `Which size of “${label}” do you want?`,
      reason:
        'Pick a size or check live store options so every store compares the exact same pack.',
      typoCorrection,
      isUnknownItem: true,
      options: [],
    };
  }

  return null;
}

/**
 * Applies a chosen clarification option to a grocery item and locks it as unambiguous.
 */
export function applyClarificationOption(
  item: RequestedItem,
  option: ClarificationOption,
  quantityOverride?: number,
): RequestedItem {
  const qty =
    quantityOverride !== undefined
      ? Math.max(1, Math.min(99, Math.round(quantityOverride)))
      : item.quantity;
  const packText = formatPackSize(option.packSize, option.unit);
  const rawParts = [
    option.brand,
    option.variant,
    option.name,
    packText,
    option.packFormat,
    qty > 1 ? `x ${qty}` : undefined,
  ].filter(Boolean);

  return {
    ...item,
    rawText: rawParts.join(' '),
    name: option.name,
    brand: option.brand,
    variant: option.variant,
    packSize: option.packSize,
    unit: option.unit,
    packFormat: option.packFormat,
    quantity: qty,
    clarified: true,
  };
}
