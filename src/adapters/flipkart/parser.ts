import { STORE_CATALOG, listingSchema, type Listing } from '@/core';
import {
  parseInrToPaise,
  parsePackFromText,
  parseStockLimit,
  toSafeStoreUrl,
} from '../shared/dom-helpers';

export interface RawFlipkartCard {
  productId?: string | null;
  href?: string | null;
  title?: string | null;
  imageAlt?: string | null;
  imageUrl?: string | null;
  sellingPriceText?: string | null;
  mrpText?: string | null;
  packText?: string | null;
  cardText?: string | null;
  isOutOfStock?: boolean;
  isNotDeliverable?: boolean;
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

function extractFlipkartId(url: string, explicitId: string | null | undefined, idx: number) {
  if (explicitId && explicitId.trim().length > 0) return explicitId.trim();
  const match = url.match(/\/p\/([a-zA-Z0-9]+)/i);
  if (match?.[1]) return match[1];
  return `flipkart-item-${idx}`;
}

function inferPrices(
  card: RawFlipkartCard,
): { sellingPaise: number; mrpPaise: number } | null {
  const explicitSelling = parseInrToPaise(card.sellingPriceText);
  const explicitMrp = parseInrToPaise(card.mrpText);
  if (explicitSelling !== null && explicitSelling > 0) {
    const validMrp =
      explicitMrp !== null && explicitMrp >= explicitSelling ? explicitMrp : explicitSelling;
    return { sellingPaise: explicitSelling, mrpPaise: validMrp };
  }

  const text = (card.cardText ?? '').replace(
    /(?:save|extra|flat)\s*₹\s*[\d,]+(?:\.\d{1,2})?|₹\s*[\d,]+(?:\.\d{1,2})?\s*off/gi,
    ' | ',
  );
  const values = [...text.matchAll(/₹\s*([\d,]+(?:\.\d{1,2})?)/g)]
    .map((m) => parseInrToPaise(m[0]))
    .filter((v): v is number => v !== null && v > 0);
  if (values.length === 0) return null;
  if (values.length === 1) {
    const only = values[0]!;
    return {
      sellingPaise: only,
      mrpPaise: explicitMrp && explicitMrp >= only ? explicitMrp : only,
    };
  }
  const mrpPaise = Math.max(...values);
  const plausible = values.filter((v) => v >= mrpPaise * 0.15 || mrpPaise < 1000);
  const sellingPaise = plausible.length > 0 ? Math.min(...plausible) : Math.min(...values);
  return {
    sellingPaise,
    mrpPaise: explicitMrp && explicitMrp >= sellingPaise ? explicitMrp : mrpPaise,
  };
}

export function parseFlipkartCards(
  cards: readonly RawFlipkartCard[],
  etaMinutes: number | null = null,
): Listing[] {
  const out: Listing[] = [];
  const seenIds = new Set<string>();
  const baseUrl = 'https://www.flipkart.com';

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const title = (card.title || card.imageAlt || '').trim();
    if (!title) continue;
    const prices = inferPrices(card);
    if (!prices) continue;

    const productUrl = toSafeStoreUrl(baseUrl, card.href ?? STORE_CATALOG.flipkart.baseUrl);
    const productId = extractFlipkartId(productUrl, card.productId, i);
    if (seenIds.has(productId)) continue;

    const pack = parsePackFromText(card.packText) ?? parsePackFromText(title);
    const cardText = card.cardText ?? '';
    const notDeliverable =
      Boolean(card.isNotDeliverable) || /\bnot\s+deliverable\b/i.test(cardText);
    const oos =
      !notDeliverable &&
      (Boolean(card.isOutOfStock) ||
        /\b(out of stock|sold out|currently unavailable|coming soon)\b/i.test(cardText));

    const validated = listingSchema.safeParse({
      storeId: 'flipkart',
      productId,
      title: title.slice(0, 240),
      packSize: pack?.packSize,
      unit: pack?.unit,
      mrpPaise: prices.mrpPaise,
      pricePaise: prices.sellingPaise,
      availability: notDeliverable ? 'not_serviceable' : oos ? 'out_of_stock' : 'available',
      stockLimit: parseStockLimit(cardText),
      etaMinutes,
      etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
      offers: (card.offerTexts ?? [])
        .map((label) => label.trim())
        .filter((label) => label.length > 0)
        .map((label) => ({ kind: 'note_only' as const, noteType: 'coupon' as const, label })),
      imageUrl: toSafeImageUrl(card.imageUrl),
      productUrl,
      reason: notDeliverable
        ? 'Not deliverable to selected PIN on Flipkart Grocery'
        : oos
          ? 'Out of stock on Flipkart Grocery'
          : undefined,
    });

    if (validated.success) {
      seenIds.add(productId);
      out.push(validated.data);
    }
  }

  return out;
}

export function parseFlipkartListings(rawItems: readonly unknown[]): Listing[] {
  const valid: Listing[] = [];
  for (const raw of rawItems) {
    const parsed = listingSchema.safeParse(raw);
    if (parsed.success && parsed.data.storeId === 'flipkart') {
      valid.push(parsed.data);
    }
  }
  return valid;
}
