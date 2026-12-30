import { STORE_CATALOG, listingSchema, type Listing } from '@/core';
import {
  parseInrToPaise,
  parsePackFromText,
  parseStockLimit,
  toSafeStoreUrl,
} from '../shared/dom-helpers';

export interface RawBigBasketCard {
  href?: string | null;
  productId?: string | null;
  title?: string | null;
  imageAlt?: string | null;
  imageUrl?: string | null;
  sellingPriceText?: string | null;
  mrpText?: string | null;
  packText?: string | null;
  cardText?: string | null;
  isOutOfStock?: boolean;
  offerTexts?: readonly string[];
}

function toSafeImageUrl(raw: string | null | undefined): string | undefined {
  if (!raw || !/^https?:\/\//i.test(raw)) return undefined;
  try {
    return new URL(raw).toString();
  } catch {
    return undefined;
  }
}

function extractBigBasketId(url: string, explicitId: string | null | undefined, idx: number) {
  if (explicitId && explicitId.trim().length > 0) return explicitId.trim();
  const match = url.match(/\/pd\/(\d+)/i);
  if (match?.[1]) return match[1];
  return `bigbasket-item-${idx}`;
}

/**
 * Cleans BigBasket card titles where sibling DOM nodes sometimes concatenate without spaces,
 * e.g. "AmulTaaza Homogenised Toned Milk4.219130 Ratings200 ml - Tetra Pak"
 *   -> "Amul Taaza Homogenised Toned Milk"
 */
export function cleanBigBasketTitle(raw: string): string {
  let cleaned = raw
    // Separate rating digits glued straight after a letter (e.g. "Milk4.219130 Ratings")
    .replace(/([a-zA-Z])(\d+(?:\.\d+)?[\d,]*\s*(?:ratings?|reviews?)\b)/gi, '$1 $2')
    // Separate pack digits glued straight after "Ratings" / "Reviews" (e.g. "Ratings200 ml")
    .replace(/\b(ratings?|reviews?)(\d)/gi, '$1 $2')
    // Remove rating decimal + count + label (e.g. "4.2 19,130 Ratings" or "4.219130 Ratings")
    .replace(/\s*\d+(?:\.\d+)?(?:\s*[\d,]+)?\s*(?:ratings?|reviews?)\b/gi, ' ')
    // Also strip standalone trailing "4.2 (123)" or bare "4.3" star-rating suffix
    .replace(/\s+[1-5]\.\d\s*\(\d[\d,kKmM.]*\)\s*$/g, ' ')
    .replace(/\s+[1-5]\.\d\s*$/g, ' ')
    // Split glued brand/product words (e.g. "AmulTaaza" -> "Amul Taaza", leaving "McCain" / "KitKat" intact)
    .replace(/([a-z]{3,})([A-Z][a-z]{3,})/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

  // Drop trailing pack suffix if it got concatenated into the heading after stripping ratings.
  cleaned = cleaned
    .replace(
      /\s+\d+(?:\.\d+)?\s*(?:g|gm|gms|kg|ml|l|ltr|pc|pcs|pack|dozen)\s*(?:-\s*[a-zA-Z][a-zA-Z\s]{1,24})?$/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || raw.replace(/\s+/g, ' ').trim();
}

function stripPromoRupees(raw: string): string {
  return raw
    .replace(/₹\s*[·|]\s*/g, '₹ ')
    .replace(
      /(?:save|saving|flat|extra|upto|up\s+to|cashback|discount|off\s+of)\s*₹\s*[\d,]+(?:\.\d{1,2})?k?/gi,
      ' | ',
    )
    .replace(
      /₹\s*[\d,]+(?:\.\d{1,2})?k?[ \t]*(?:off|discount|cashback|saved|saving|\/|per\b)/gi,
      ' | ',
    );
}

function inferPrices(
  card: RawBigBasketCard,
): { sellingPaise: number; mrpPaise: number } | null {
  const explicitSelling = parseInrToPaise(card.sellingPriceText);
  const explicitMrp = parseInrToPaise(card.mrpText);
  if (explicitSelling !== null && explicitSelling > 0) {
    const validMrp =
      explicitMrp !== null && explicitMrp >= explicitSelling ? explicitMrp : explicitSelling;
    if (!(validMrp >= 1000 && explicitSelling < validMrp * 0.15)) {
      return { sellingPaise: explicitSelling, mrpPaise: validMrp };
    }
  }

  const cleaned = stripPromoRupees(card.cardText ?? '');
  const values = [...cleaned.matchAll(/₹\s*([\d,]+(?:\.\d{1,2})?)/g)]
    .map((m) => parseInrToPaise(m[0]))
    .filter((v): v is number => v !== null && v > 0);
  if (values.length === 0) return null;
  if (values.length === 1) {
    const only = values[0]!;
    return {
      sellingPaise: only,
      mrpPaise: explicitMrp !== null && explicitMrp >= only ? explicitMrp : only,
    };
  }
  const mrpPaise = Math.max(...values);
  const plausible = values.filter((v) => v >= mrpPaise * 0.15 || mrpPaise < 1000);
  const sellingPaise = plausible.length > 0 ? Math.min(...plausible) : Math.min(...values);
  return {
    sellingPaise,
    mrpPaise: explicitMrp !== null && explicitMrp >= sellingPaise ? explicitMrp : mrpPaise,
  };
}

export function parseBigBasketCards(
  cards: readonly RawBigBasketCard[],
  etaMinutes: number | null = null,
): Listing[] {
  const out: Listing[] = [];
  const seenIds = new Set<string>();
  const baseUrl = STORE_CATALOG.bigbasket.baseUrl;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const rawTitle = (card.title || card.imageAlt || '').trim();
    if (!rawTitle) continue;
    const prices = inferPrices(card);
    if (!prices) continue;

    const productUrl = toSafeStoreUrl(baseUrl, card.href);
    const productId = extractBigBasketId(productUrl, card.productId, i);
    if (seenIds.has(productId)) continue;

    const packSourceTitle = rawTitle.replace(/\b(ratings?|reviews?)(\d)/gi, '$1 $2');
    const pack = parsePackFromText(card.packText) ?? parsePackFromText(packSourceTitle);
    const title = cleanBigBasketTitle(rawTitle);
    const cardText = card.cardText ?? '';
    const oos =
      Boolean(card.isOutOfStock) ||
      /\b(out of stock|sold out|notify me|currently unavailable)\b/i.test(cardText);

    const validated = listingSchema.safeParse({
      storeId: 'bigbasket',
      productId,
      title: title.slice(0, 240),
      packSize: pack?.packSize,
      unit: pack?.unit,
      mrpPaise: prices.mrpPaise,
      pricePaise: prices.sellingPaise,
      availability: oos ? 'out_of_stock' : 'available',
      stockLimit: parseStockLimit(cardText),
      etaMinutes,
      etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
      offers: (card.offerTexts ?? [])
        .map((label) => label.trim())
        .filter((label) => label.length > 0)
        .map((label) => ({ kind: 'note_only' as const, noteType: 'coupon' as const, label })),
      imageUrl: toSafeImageUrl(card.imageUrl),
      productUrl,
      reason: oos ? 'Out of stock at selected BigBasket store' : undefined,
    });

    if (validated.success) {
      seenIds.add(productId);
      out.push(validated.data);
    }
  }

  return out;
}

export function parseBigBasketListings(rawItems: readonly unknown[]): Listing[] {
  const valid: Listing[] = [];
  for (const raw of rawItems) {
    const parsed = listingSchema.safeParse(raw);
    if (parsed.success && parsed.data.storeId === 'bigbasket') {
      valid.push(parsed.data);
    }
  }
  return valid;
}
