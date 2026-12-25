import { STORE_CATALOG, listingSchema, type Listing } from '@/core';
import {
  parseInrToPaise,
  parsePackFromText,
  parseStockLimit,
  toSafeStoreUrl,
} from '../shared/dom-helpers';

export interface RawZeptoCard {
  href?: string | null;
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

function extractZeptoProductId(url: string, fallbackIdx: number): string {
  const pvidMatch = url.match(/\/pvid\/([a-zA-Z0-9-]+)/);
  if (pvidMatch?.[1]) return pvidMatch[1];
  const pnMatch = url.match(/\/pn\/[^/]+\/([a-zA-Z0-9-]+)/);
  if (pnMatch?.[1]) return pnMatch[1];
  const slugMatch = url.match(/\/pn\/([a-zA-Z0-9-]+)/);
  if (slugMatch?.[1]) return slugMatch[1];
  return `zepto-item-${fallbackIdx}`;
}

/**
 * Strips promotional/savings/unit-price snippets (like "₹1 OFF", "Save ₹20", "₹8 / 100 ml",
 * "Earn ₹5") so a discount amount is NEVER mistaken for the product's selling price.
 */
export function stripNonPriceRupeeSnippets(raw: string): string {
  // Replace stripped snippets with a separator "|" so adjacent legitimate prices (like ₹299)
  // never accidentally fuse with trailing words like "Z-Coins" from a removed phrase.
  return raw
    .replace(/₹\s*[·|]\s*/g, '₹ ')
    .replace(/\bflat\s*\d+(?:\.\d+)?%?\s*cashback\b/gi, ' | ')
    .replace(
      /(?:save|saving|flat|extra|upto|up\s+to|earn|get|cashback|discount|off\s+of)\s*₹\s*[\d,]+(?:\.\d{1,2})?k?/gi,
      ' | ',
    )
    .replace(
      /₹\s*[\d,]+(?:\.\d{1,2})?k?(?:[ \t]*)(?:off|discount|cashback|saved|saving|coins?|z-?coins?|bonus|reward|extra|\/|per\b)/gi,
      ' | ',
    )
    .replace(/₹\s*[\d,]+(?:\.\d{1,2})?[ \t]*(?:per|\/)[ \t]*[a-z0-9]+/gi, ' | ');
}

function isSuspiciousDiscountPrice(paise: number | null, cardText: string): boolean {
  if (paise === null || paise <= 0) return true;
  // Reject tiny ₹1–₹9 tokens if the card explicitly mentions "₹1 OFF" / "₹X OFF".
  if (paise <= 900) {
    const rupees = Math.round(paise / 100);
    const offPattern = new RegExp(
      `(?:₹\\s*${rupees}\\s*(?:off|save|cashback|discount|coin)|(?:save|flat|earn)\\s*₹\\s*${rupees}\\b)`,
      'i',
    );
    if (offPattern.test(cardText)) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts selling price & MRP safely from raw card text, ignoring "₹1 OFF" savings badges.
 */
function inferPrices(card: RawZeptoCard): { sellingPaise: number; mrpPaise: number } | null {
  const rawText = card.cardText ?? '';
  const explicitSelling = parseInrToPaise(card.sellingPriceText);
  const explicitMrp = parseInrToPaise(card.mrpText);

  if (
    explicitSelling !== null &&
    explicitSelling > 0 &&
    !isSuspiciousDiscountPrice(explicitSelling, rawText)
  ) {
    const validMrp =
      explicitMrp !== null && explicitMrp >= explicitSelling ? explicitMrp : explicitSelling;
    // Guard: if a discount badge slipped in as selling (e.g. ₹1 vs ₹28 MRP), reject it and fall back.
    if (validMrp >= 1000 && explicitSelling < validMrp * 0.15) {
      // Fall through to cleaned cardText inference.
    } else {
      return { sellingPaise: explicitSelling, mrpPaise: validMrp };
    }
  }

  const cleanedText = stripNonPriceRupeeSnippets(rawText);
  const matches = [...cleanedText.matchAll(/₹\s*([\d,]+(?:\.\d{1,2})?)/g)];
  const parsedValues = matches
    .map((m) => parseInrToPaise(m[0]))
    .filter((v): v is number => v !== null && v > 0);

  if (parsedValues.length === 0) return null;

  if (parsedValues.length === 1) {
    const only = parsedValues[0]!;
    return {
      sellingPaise: only,
      mrpPaise: explicitMrp !== null && explicitMrp >= only ? explicitMrp : only,
    };
  }

  // With 2+ non-discount prices (e.g. selling ₹27 and MRP ₹28), selling is the lower one
  // and MRP is the higher one. Drop suspicious tiny tokens (< 15% of max) such as stray ₹1.
  const mrpPaise = Math.max(...parsedValues);
  const plausible = parsedValues.filter((v) => v >= mrpPaise * 0.15 || mrpPaise < 1000);
  const sellingPaise =
    plausible.length > 0 ? Math.min(...plausible) : Math.min(...parsedValues);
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
 * Converts extracted Zepto DOM card snapshots into Zod-validated Listing objects (NFR-07).
 */
export function parseZeptoCards(
  cards: readonly RawZeptoCard[],
  etaMinutes: number | null = null,
): Listing[] {
  const out: Listing[] = [];
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const baseUrl = STORE_CATALOG.zepto.baseUrl;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const title = (card.title || card.imageAlt || '').trim();
    if (!title) continue;

    const prices = inferPrices(card);
    if (!prices) continue;

    const productUrl = toSafeStoreUrl(baseUrl, card.href);
    const productId = extractZeptoProductId(productUrl, i);
    if (seenIds.has(productId)) continue;
    const pack = parsePackFromText(card.packText) ?? parsePackFromText(title);
    const sig = `${title.toLowerCase().replace(/\s+/g, ' ')}|${pack?.packSize ?? ''}|${pack?.unit ?? ''}|${prices.sellingPaise}`;
    if (seenSignatures.has(sig)) continue;
    const cardText = card.cardText ?? '';
    const oos =
      Boolean(card.isOutOfStock) ||
      /\b(sold out|out of stock|notify me|currently unavailable)\b/i.test(cardText);
    const stockLimit = parseStockLimit(cardText);

    const candidate: Listing = {
      storeId: 'zepto',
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
      reason: oos ? 'Sold out at selected Zepto dark store' : undefined,
    };

    const validated = listingSchema.safeParse(candidate);
    if (validated.success) {
      seenIds.add(productId);
      seenSignatures.add(sig);
      out.push(validated.data);
    }
  }

  return out;
}

/**
 * Validates raw Zepto listing payloads as untrusted data (NFR-07).
 */
export function parseZeptoListings(rawItems: readonly unknown[]): Listing[] {
  const valid: Listing[] = [];
  for (const raw of rawItems) {
    const parsed = listingSchema.safeParse(raw);
    if (parsed.success && parsed.data.storeId === 'zepto') {
      valid.push(parsed.data);
    }
  }
  return valid;
}
