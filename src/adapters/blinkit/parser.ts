import { STORE_CATALOG, listingSchema, type Listing } from '@/core';
import {
  parseInrToPaise,
  parsePackFromText,
  parseStockLimit,
  toSafeStoreUrl,
} from '../shared/dom-helpers';

export interface RawBlinkitCard {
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

function extractBlinkitPrid(
  url: string,
  explicitId: string | null | undefined,
  idx: number,
): string {
  if (explicitId && explicitId.trim().length > 0) return explicitId.trim();
  const match = url.match(/\/prid\/(\d+)/i);
  if (match?.[1]) return match[1];
  const slugMatch = url.match(/\/prn\/([^/?#]+)/i);
  if (slugMatch?.[1]) return slugMatch[1];
  return `blinkit-item-${idx}`;
}

function stripNonPriceRupeeSnippets(raw: string): string {
  return raw
    .replace(/₹\s*[·|]\s*/g, '₹ ')
    .replace(/\bflat\s*\d+(?:\.\d+)?%?\s*cashback\b/gi, ' | ')
    .replace(
      /(?:save|saving|flat|extra|upto|up\s+to|earn|get|cashback|discount|off\s+of)\s*₹\s*[\d,]+(?:\.\d{1,2})?k?/gi,
      ' | ',
    )
    .replace(
      /₹\s*[\d,]+(?:\.\d{1,2})?k?[ \t]*(?:off|discount|cashback|saved|saving|coins?|bonus|reward|extra|\/|per\b)/gi,
      ' | ',
    );
}

function inferPrices(card: RawBlinkitCard): { sellingPaise: number; mrpPaise: number } | null {
  const rawText = card.cardText ?? '';
  const explicitSelling = parseInrToPaise(card.sellingPriceText);
  const explicitMrp = parseInrToPaise(card.mrpText);
  if (explicitSelling !== null && explicitSelling > 0) {
    const validMrp =
      explicitMrp !== null && explicitMrp >= explicitSelling ? explicitMrp : explicitSelling;
    if (!(validMrp >= 1000 && explicitSelling < validMrp * 0.15)) {
      return { sellingPaise: explicitSelling, mrpPaise: validMrp };
    }
  }

  const cleanedText = stripNonPriceRupeeSnippets(rawText);
  const matches = [...cleanedText.matchAll(/₹\s*([\d,]+(?:\.\d{1,2})?)/g)];
  const values = matches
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

function toSafeImageUrl(raw: string | null | undefined): string | undefined {
  if (!raw || !/^https?:\/\//i.test(raw)) return undefined;
  try {
    return new URL(raw).toString();
  } catch {
    return undefined;
  }
}

/**
 * Converts Blinkit DOM card snapshots into Zod-validated Listing objects (NFR-07).
 */
export function parseBlinkitCards(
  cards: readonly RawBlinkitCard[],
  etaMinutes: number | null = null,
): Listing[] {
  const out: Listing[] = [];
  const seenIds = new Set<string>();
  const baseUrl = STORE_CATALOG.blinkit.baseUrl;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const title = (card.title || card.imageAlt || '').trim();
    if (!title) continue;

    const prices = inferPrices(card);
    if (!prices) continue;

    const productUrl = toSafeStoreUrl(baseUrl, card.href);
    const productId = extractBlinkitPrid(
      card.productId ? `${baseUrl}/prn/item/prid/${card.productId}` : productUrl,
      card.productId,
      i,
    );
    if (seenIds.has(productId)) continue;
    const pack = parsePackFromText(card.packText) ?? parsePackFromText(title);
    const cardText = card.cardText ?? '';
    const oos =
      Boolean(card.isOutOfStock) ||
      /\b(out of stock|sold out|notify me|currently unavailable)\b/i.test(cardText);
    const stockLimit = parseStockLimit(cardText);

    const candidate: Listing = {
      storeId: 'blinkit',
      productId,
      title: title.slice(0, 240),
      packSize: pack?.packSize,
      unit: pack?.unit,
      mrpPaise: prices.mrpPaise,
      pricePaise: prices.sellingPaise,
      availability: oos ? 'out_of_stock' : 'available',
      stockLimit,
      etaMinutes,
      etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
      offers: (card.offerTexts ?? [])
        .map((label) => label.trim())
        .filter((label) => label.length > 0)
        .map((label) => ({
          kind: 'note_only' as const,
          noteType: 'coupon' as const,
          label,
        })),
      imageUrl: toSafeImageUrl(card.imageUrl),
      productUrl,
      reason: oos ? 'Out of stock at selected Blinkit store' : undefined,
    };

    const validated = listingSchema.safeParse(candidate);
    if (validated.success) {
      seenIds.add(productId);
      out.push(validated.data);
    }
  }

  return out;
}

/**
 * Validates structured Blinkit WebMCP tool output or raw listing payloads (NFR-07).
 */
export function parseBlinkitListings(rawItems: readonly unknown[]): Listing[] {
  const valid: Listing[] = [];
  for (const raw of rawItems) {
    const parsed = listingSchema.safeParse(raw);
    if (parsed.success && parsed.data.storeId === 'blinkit') {
      valid.push(parsed.data);
    }
  }
  return valid;
}
