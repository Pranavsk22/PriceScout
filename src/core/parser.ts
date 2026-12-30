import { normalizeInputTypos } from './disambiguation';
import type { RequestedItem, Unit } from './models';

const UNIT_ALIASES: Readonly<Record<string, Unit>> = {
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  ml: 'ml',
  millilitre: 'ml',
  milliliter: 'ml',
  l: 'l',
  lt: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  liter: 'l',
  litres: 'l',
  liters: 'l',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  pieces: 'pc',
  pack: 'pack',
  packs: 'pack',
  pkt: 'pack',
  pkts: 'pack',
  packet: 'pack',
  packets: 'pack',
  dozen: 'dozen',
  doz: 'dozen',
  dz: 'dozen',
};

const KNOWN_BRANDS: readonly string[] = [
  'Mother Dairy',
  'India Gate',
  'Surf Excel',
  'Red Label',
  'Taj Mahal',
  'Harvest Gold',
  'Milky Mist',
  'Gold Winner',
  'Tata Sampann',
  'Top Ramen',
  'ID Fresh',
  'Hatsun',
  'Arokya',
  'Aavin',
  'Udhaiyam',
  'Sakthi',
  'Aachi',
  'Yippee',
  'Sunfeast',
  'Pillsbury',
  'Fortune',
  'Aashirvaad',
  'Saffola',
  'Britannia',
  'Haldiram',
  'Nescafe',
  'Epigamia',
  'Patanjali',
  'Everest',
  'Nandini',
  'Daawat',
  'Nestle',
  'Amul',
  'Tata',
  'Maggi',
  'Parle',
  'Dabur',
  'MDH',
  'Bru',
  'Modern',
  'Kissan',
  'Tropicana',
  'Real',
  'Ariel',
  'Tide',
  'Vim',
  'Dettol',
  'Lizol',
  'Harpic',
  'Odomos',
  'Goodknight',
  'All Out',
  'Cadbury',
  'KitKat',
  'Ferrero',
  'Hersheys',
  'Oreo',
  'Dark Fantasy',
  'Hide and Seek',
  'Lays',
  'Kurkure',
  'Doritos',
  'Bingo',
  'Bikano',
  'Balaji',
  'Pringles',
  'ACT II',
  'Colgate',
  'Sensodyne',
  'Pepsi',
  'Coca Cola',
  'Thums Up',
  'Sprite',
  'Fanta',
  'Limca',
  'Maaza',
  'Slice',
  'Frooti',
  'Sting',
  'Red Bull',
  'Monster',
  'Paper Boat',
  'Dove',
  'Clinic Plus',
  'Pantene',
  'Sunsilk',
  'Tresemme',
  'Lifebuoy',
  'Lux',
  'Pears',
  'Santoor',
  'Cinthol',
  'Nivea',
  'Vaseline',
  'Garnier',
  'Loreal',
  'Ponds',
  'Lakme',
  'Whisper',
  'Stayfree',
  'Pampers',
  'MamyPoko',
  'Huggies',
  'Himalaya',
  'Horlicks',
  'Bournvita',
  'Boost',
  'Complan',
  'Kwality Walls',
  'Baskin Robbins',
  'Havmor',
  'Suhana',
  'Catch',
  'MTR',
  'Gits',
  'Quaker',
  'Kelloggs',
  'Organic India',
  '24 Mantra',
  'bb Royal',
  'Fresho',
];

const VARIANT_PHRASES: readonly string[] = [
  'double toned',
  'full cream',
  'low fat',
  'whole wheat',
  'cold pressed',
  'extra virgin',
  'zero sugar',
  'sugar free',
  'brown',
  'white',
  'toned',
  'skimmed',
  'multigrain',
  'basmati',
  'sona masoori',
  'iodised',
  'iodized',
  'rock',
  'refined',
  'unsalted',
  'salted',
  'classic',
  'masala',
  'organic',
  'premium',
  'gold',
  'taaza',
  'shakti',
  'chakki',
  'roasted',
  'raw',
  'green',
  'black',
];

const WEIGHT_VOLUME_UNIT_PATTERN =
  /\b(\d+(?:\.\d+)?)\s*(grams?|gms?|gm|g|kilograms?|kilos?|kgs?|kg|millilit(?:re|er)s?|ml|lit(?:re|er)s?|ltrs?|ltr|lt|l)\b/i;

const UNIT_PATTERN =
  /\b(\d+(?:\.\d+)?)\s*(grams?|gms?|gm|g|kilograms?|kilos?|kgs?|kg|millilit(?:re|er)s?|ml|lit(?:re|er)s?|ltrs?|ltr|lt|l|pieces?|pcs?|pc|packets?|pkts?|packs?|pack|dozen|doz|dz)\b/i;

function normalizeSpaces(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeItemId(index: number, raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `item-${index + 1}-${slug || 'entry'}`;
}

export function createEmptyItem(id: string): RequestedItem {
  return {
    id,
    rawText: '',
    name: '',
    quantity: 1,
    allowOtherBrands: false,
    allowOtherPackSizes: false,
  };
}

/**
 * Parses a single grocery line into structured fields (FR-11).
 * Defaults `allowOtherBrands` and `allowOtherPackSizes` to false (FR-12).
 */
export function parseGroceryLine(rawLine: string, index = 0): RequestedItem | null {
  const cleaned = normalizeSpaces(
    rawLine.replace(/^[-*•\d.)]+\s+(?=[a-zA-Z])/, (match) => {
      // Strip bullet symbols or numbered lists like "1. Milk", "2) Bread", "- Eggs".
      // Preserve quantities like "2 x Milk" or "2 packs Maggi".
      if (/^[-*•]/.test(match) || /^\d+[.)]\s+/.test(match)) {
        return '';
      }
      return match;
    }),
  );

  if (!cleaned) {
    return null;
  }

  let working = normalizeInputTypos(cleaned);
  let quantity = 1;

  // Quantity markers: "x 2", "×2", "qty 3", "qty: 3", "(3)"
  const trailingQtyMatch = working.match(/(?:\s+[x×]\s*|\s+qty[:\s]+)(\d+)\s*$/i);
  if (trailingQtyMatch?.[1]) {
    quantity = Math.max(1, Number.parseInt(trailingQtyMatch[1], 10));
    working = normalizeSpaces(working.slice(0, trailingQtyMatch.index));
  } else {
    const leadingXMatch = working.match(/^(\d+)\s*[x×]\s+(.+)$/i);
    if (leadingXMatch?.[1] && leadingXMatch[2]) {
      quantity = Math.max(1, Number.parseInt(leadingXMatch[1], 10));
      working = normalizeSpaces(leadingXMatch[2]);
    } else {
      const leadingQtyWord = working.match(/^qty[:\s]+(\d+)\s+(.+)$/i);
      if (leadingQtyWord?.[1] && leadingQtyWord[2]) {
        quantity = Math.max(1, Number.parseInt(leadingQtyWord[1], 10));
        working = normalizeSpaces(leadingQtyWord[2]);
      }
    }
  }

  // Extract pack size and unit (e.g., "500g", "1 kg", "1L", "12 pcs", "1 dozen").
  // Prefer weight/volume over parenthetical counts so "(4 pieces) 50g" parses as "50 g", not "4 pc".
  let packSize: number | undefined;
  let unit: Unit | undefined;
  const unitMatch = working.match(WEIGHT_VOLUME_UNIT_PATTERN) ?? working.match(UNIT_PATTERN);
  if (unitMatch?.[1] && unitMatch[2]) {
    const parsedSize = Number.parseFloat(unitMatch[1]);
    const mappedUnit = UNIT_ALIASES[unitMatch[2].toLowerCase()];
    if (Number.isFinite(parsedSize) && parsedSize > 0 && mappedUnit) {
      packSize = parsedSize;
      unit = mappedUnit;
      working = normalizeSpaces(
        `${working.slice(0, unitMatch.index)} ${working.slice((unitMatch.index ?? 0) + unitMatch[0].length)}`,
      );
    }
  } else {
    // Handle standalone "2 milk" / "6 eggs" when no unit suffix exists.
    const leadingCountMatch = working.match(/^(\d+)\s+([a-zA-Z].*)$/);
    if (leadingCountMatch?.[1] && leadingCountMatch[2]) {
      const count = Number.parseInt(leadingCountMatch[1], 10);
      if (count >= 1 && count <= 50) {
        quantity = count;
        working = normalizeSpaces(leadingCountMatch[2]);
      }
    }
  }

  // Extract known brand.
  let brand: string | undefined;
  for (const candidate of KNOWN_BRANDS) {
    const regex = new RegExp(`\\b${escapeRegExp(candidate)}\\b`, 'i');
    const match = working.match(regex);
    if (match) {
      brand = candidate;
      working = normalizeSpaces(
        `${working.slice(0, match.index)} ${working.slice((match.index ?? 0) + match[0].length)}`,
      );
      break;
    }
  }

  // Extract variant phrase.
  let variant: string | undefined;
  for (const phrase of VARIANT_PHRASES) {
    const regex = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'i');
    const match = working.match(regex);
    if (match) {
      variant = phrase;
      working = normalizeSpaces(
        `${working.slice(0, match.index)} ${working.slice((match.index ?? 0) + match[0].length)}`,
      );
      break;
    }
  }

  // Clean stray separators and empty parentheses left after stripping tokens.
  const remainingName = normalizeSpaces(
    working.replace(/\(\s*\)/g, ' ').replace(/^[,;\-–/]+|[,;\-–/]+$/g, ''),
  );

  const name = remainingName || [brand, variant].filter(Boolean).join(' ') || cleaned;

  const item: RequestedItem = {
    id: makeItemId(index, cleaned),
    rawText: cleaned,
    name: capitalizeFirst(name),
    quantity,
    allowOtherBrands: false,
    allowOtherPackSizes: false,
  };

  if (brand) {
    item.brand = brand;
  }
  if (variant) {
    item.variant = variant;
  }
  if (packSize !== undefined && unit) {
    item.packSize = packSize;
    item.unit = unit;
  }

  return item;
}

function capitalizeFirst(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Parses a multi-line or comma-separated grocery list (1 to 20 items, FR-10).
 */
export function parseGroceryList(
  rawText: string,
  maxItems = 20,
): {
  items: RequestedItem[];
  truncatedCount: number;
} {
  const segments = rawText
    .split(/\r?\n|,|;/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  const parsed: RequestedItem[] = [];
  for (const segment of segments) {
    const item = parseGroceryLine(segment, parsed.length);
    if (item) {
      parsed.push(item);
    }
  }

  if (parsed.length > maxItems) {
    return {
      items: parsed.slice(0, maxItems),
      truncatedCount: parsed.length - maxItems,
    };
  }

  return {
    items: parsed,
    truncatedCount: 0,
  };
}
