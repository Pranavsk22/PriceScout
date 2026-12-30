import type {
  Listing,
  MatchEvaluation,
  MatchLabel,
  ProductChoice,
  RequestedItem,
} from './models';
import {
  arePackSizesEquivalent,
  computeUnitPrice,
  formatPackSize,
  formatTotalQuantity,
  normalizePackQuantity,
} from './units';

const SYNONYMS: Readonly<Record<string, string>> = {
  dahi: 'curd',
  bhindi: 'okra',
  pyaaz: 'onion',
  pyaz: 'onion',
  onions: 'onion',
  aloo: 'potato',
  potatoes: 'potato',
  tamatar: 'tomato',
  tomatoes: 'tomato',
  chawal: 'rice',
  cheeni: 'sugar',
  namak: 'salt',
  eggs: 'egg',
  bananas: 'banana',
  apples: 'apple',
  oranges: 'orange',
  biscuits: 'biscuit',
  noodles: 'noodle',
  iodized: 'iodised',
  sunlight: 'sunlite',
  wholewheat: 'whole wheat',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  ltr: 'l',
  litre: 'l',
  liter: 'l',
  pcs: 'pc',
};

const STOP_WORDS = new Set([
  'fresh',
  'pack',
  'of',
  'the',
  'and',
  'with',
  'in',
  'a',
  'an',
  'new',
]);

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/whole\s*wheat/g, 'wholewheat')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(value: string): string[] {
  const normalized = normalizeText(value);
  if (!normalized) return [];
  const rawTokens = normalized.split(' ');
  const out: string[] = [];
  for (const token of rawTokens) {
    if (!token || STOP_WORDS.has(token)) continue;
    // Drop pure size tokens so "500g" doesn't skew name overlap.
    if (/^\d+(g|kg|ml|l|pc|pack|dozen)?$/.test(token)) continue;
    const mapped = SYNONYMS[token] ?? token;
    if (!out.includes(mapped)) {
      out.push(mapped);
    }
  }
  return out;
}

/**
 * Generates a stable key for remembering user-confirmed product choices (FR-37).
 */
export function makeChoiceKey(item: RequestedItem): string {
  const parts = [
    normalizeText(item.brand ?? ''),
    normalizeText(item.variant ?? ''),
    normalizeText(item.name),
    item.packSize !== undefined && item.unit ? `${item.packSize}${item.unit}` : '',
  ];
  if (item.packFormat) {
    parts.push(normalizeText(item.packFormat));
  }
  return parts.join('|');
}

function effectiveUnitPrice(listing: Listing) {
  const unitPricePaise =
    listing.isMemberActive && listing.membershipPricePaise !== undefined
      ? listing.membershipPricePaise
      : listing.pricePaise;
  return computeUnitPrice(unitPricePaise, listing.packSize, listing.unit);
}

/**
 * Evaluates how well a store listing matches a requested grocery item (FR-36, FR-37, AC-09, AC-11).
 */
export function evaluateMatch(
  item: RequestedItem,
  listing: Listing,
  rememberedChoice?: ProductChoice,
): MatchEvaluation {
  const unitPrice = effectiveUnitPrice(listing);

  // Remembered confirmed choice wins immediately if still sold (AC-11).
  if (
    rememberedChoice &&
    rememberedChoice.storeId === listing.storeId &&
    rememberedChoice.productId === listing.productId &&
    listing.availability !== 'not_found'
  ) {
    return {
      listing,
      label: 'exact',
      score: 1,
      reasons: ['Remembered from your previous confirmation'],
      unitPricePaise: unitPrice?.perAmountPaise ?? null,
      unitPriceLabel: unitPrice?.label ?? null,
      fromRememberedChoice: true,
    };
  }

  const reasons: string[] = [];
  const itemNameTokens = tokenize(item.name);
  const listingTokens = tokenize(
    [listing.brand, listing.variant, listing.title].filter(Boolean).join(' '),
  );
  const listingTokenSet = new Set(listingTokens);

  const missingNameTokens: string[] = [];
  let nameHits = 0;
  for (const token of itemNameTokens) {
    if (listingTokenSet.has(token)) {
      nameHits += 1;
    } else {
      missingNameTokens.push(token);
    }
  }
  const nameRatio = itemNameTokens.length > 0 ? nameHits / itemNameTokens.length : 0;

  if (nameRatio < 0.5) {
    return {
      listing,
      label: 'rejected',
      score: nameRatio * 0.4,
      reasons: ['Product name does not match requested item'],
      unitPricePaise: unitPrice?.perAmountPaise ?? null,
      unitPriceLabel: unitPrice?.label ?? null,
      fromRememberedChoice: false,
    };
  }

  if (missingNameTokens.length > 0) {
    reasons.push(`Missing keyword: ${missingNameTokens.join(', ')}`);
  }

  let hasBrandMismatch = false;
  let hasVariantMismatch = false;
  let hasPackMismatch = false;
  let score = 0.55 * nameRatio;

  // Brand check (compare token sets so spacing/synonyms match consistently).
  if (item.brand) {
    const reqBrandTokens = tokenize(item.brand);
    const listingBrandTokens = new Set(tokenize(`${listing.brand ?? ''} ${listing.title}`));
    const brandMatched =
      reqBrandTokens.length > 0 && reqBrandTokens.every((t) => listingBrandTokens.has(t));
    if (brandMatched) {
      score += 0.2;
    } else {
      hasBrandMismatch = true;
      reasons.push(
        `Different brand: ${listing.brand ?? 'unbranded'} (requested ${item.brand})`,
      );
    }
  } else {
    score += 0.15;
  }

  // Variant check (compare token sets so multi-word variants like "whole wheat" match).
  if (item.variant) {
    const reqVariantTokens = tokenize(item.variant);
    const listingVariantTokens = new Set(
      tokenize(`${listing.variant ?? ''} ${listing.title}`),
    );
    const variantMatched =
      reqVariantTokens.length > 0 &&
      reqVariantTokens.every((t) => listingVariantTokens.has(t));
    if (variantMatched) {
      score += 0.1;
    } else {
      hasVariantMismatch = true;
      reasons.push(`Different variant: ${listing.variant ?? listing.title}`);
    }
  } else {
    score += 0.1;
  }

  // Pack size check (with unit normalisation: 1 kg === 1000 g).
  if (item.packSize !== undefined && item.unit) {
    const listingHasPack = listing.packSize !== undefined && listing.unit !== undefined;
    if (
      listingHasPack &&
      arePackSizesEquivalent(item.packSize, item.unit, listing.packSize, listing.unit)
    ) {
      score += 0.15;
    } else {
      hasPackMismatch = true;
      const reqLabel = formatPackSize(item.packSize, item.unit) ?? '';
      const gotLabel = formatPackSize(listing.packSize, listing.unit) ?? 'unknown size';
      reasons.push(`Different pack size: ${gotLabel} (requested ${reqLabel})`);
    }
  } else {
    score += 0.15;
  }

  if (listing.stockLimit !== undefined && listing.stockLimit < item.quantity) {
    reasons.push(`Stock limit is ${listing.stockLimit} (requested ${item.quantity})`);
  }

  // Pack format check (only when the user explicitly chose Pouch vs Tetra Pack, etc.).
  let hasFormatMismatch = false;
  if (item.packFormat) {
    const reqFmt = normalizeText(item.packFormat);
    const titleLower = listing.title.toLowerCase();
    const isTetraListing =
      /\b(tetra\s*pak|tetra\s*pack|tetra|homogenis|homogeniz|carton|uht)\b/.test(titleLower);
    if (reqFmt === 'tetra pack' && !isTetraListing) {
      hasFormatMismatch = true;
      reasons.push('Different format (requested Tetra Pack)');
    } else if (reqFmt === 'pouch' && isTetraListing) {
      hasFormatMismatch = true;
      reasons.push('Different format: Tetra Pack (requested Pouch)');
    }
  }

  let label: MatchLabel;
  if (
    nameRatio < 1 ||
    hasBrandMismatch ||
    hasVariantMismatch ||
    hasPackMismatch ||
    hasFormatMismatch
  ) {
    label = nameRatio < 0.65 && (hasBrandMismatch || hasPackMismatch) ? 'rejected' : 'similar';
  } else {
    label = 'exact';
  }

  return {
    listing,
    label,
    score: Math.min(1, Math.max(0, Number(score.toFixed(3)))),
    reasons,
    unitPricePaise: unitPrice?.perAmountPaise ?? null,
    unitPriceLabel: unitPrice?.label ?? null,
    fromRememberedChoice: false,
  };
}

/**
 * Returns true if the listing is strictly orderable for the requested quantity
 * and satisfies match/flexibility rules (FR-35, AC-07, AC-09).
 */
export function isMatchAcceptableForPlan(
  evaluation: MatchEvaluation,
  item: RequestedItem,
  explicitlySelectedProductId?: string,
): boolean {
  const { listing } = evaluation;

  if (listing.availability !== 'available') {
    return false;
  }

  if (listing.stockLimit !== undefined && listing.stockLimit < item.quantity) {
    return false;
  }

  if (explicitlySelectedProductId) {
    return listing.productId === explicitlySelectedProductId;
  }

  if (evaluation.label === 'exact') {
    return true;
  }

  if (evaluation.label === 'rejected') {
    return false;
  }

  // Evaluation is 'similar': only usable if every mismatch is explicitly permitted (FR-12, AC-09).
  const hasBrandReason = evaluation.reasons.some((r) => r.startsWith('Different brand:'));
  const hasPackReason = evaluation.reasons.some((r) => r.startsWith('Different pack size:'));
  const hasVariantReason = evaluation.reasons.some((r) => r.startsWith('Different variant:'));
  const hasFormatReason = evaluation.reasons.some((r) => r.startsWith('Different format'));

  if (hasBrandReason && !item.allowOtherBrands) return false;
  if (hasPackReason && !item.allowOtherPackSizes) return false;
  if (hasVariantReason) return false;
  if (hasFormatReason) return false;

  return true;
}

export function rankEvaluations(evaluations: readonly MatchEvaluation[]): MatchEvaluation[] {
  const labelRank: Readonly<Record<MatchLabel, number>> = {
    exact: 0,
    similar: 1,
    rejected: 2,
  };
  return [...evaluations].sort((a, b) => {
    if (a.fromRememberedChoice !== b.fromRememberedChoice) {
      return a.fromRememberedChoice ? -1 : 1;
    }
    if (labelRank[a.label] !== labelRank[b.label]) {
      return labelRank[a.label] - labelRank[b.label];
    }
    const availA = a.listing.availability === 'available' ? 0 : 1;
    const availB = b.listing.availability === 'available' ? 0 : 1;
    if (availA !== availB) {
      return availA - availB;
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    const priceA =
      a.listing.isMemberActive && a.listing.membershipPricePaise !== undefined
        ? a.listing.membershipPricePaise
        : a.listing.pricePaise;
    const priceB =
      b.listing.isMemberActive && b.listing.membershipPricePaise !== undefined
        ? b.listing.membershipPricePaise
        : b.listing.pricePaise;
    return priceA - priceB;
  });
}

export interface StoreQuantitySummary {
  requestedPackLabel: string | null;
  requestedTotalLabel: string | null;
  hasExactPack: boolean;
  hasExactPackAvailable: boolean;
  /** Non-rejected available pack sizes sorted smallest → largest. */
  availablePackLabels: string[];
  /** Non-rejected pack sizes seen only as out of stock / unserviceable. */
  unavailablePackLabels: string[];
  /** Number of non-rejected candidate listings evaluated. */
  matchingCount: number;
  /** Active candidate (user override or top non-rejected evaluation). */
  activeEval: MatchEvaluation | null;
  activePackLabel: string | null;
  activeTotalLabel: string | null;
  isDifferentPack: boolean;
  hasShortStock: boolean;
  /** Human-readable status explaining whether requested quantity exists and what is available. */
  statusMessage: string | null;
}

/**
 * Summarizes pack-size & quantity availability for one item on one store across ALL
 * evaluated candidates (not just the top 3 cards displayed in UI).
 */
export function summarizeStoreQuantity(
  item: RequestedItem,
  evaluations: readonly MatchEvaluation[],
  overrideProductId?: string,
): StoreQuantitySummary {
  const requestedPackLabel = formatPackSize(item.packSize, item.unit);
  const requestedTotalLabel =
    item.quantity > 1 ? formatTotalQuantity(item.packSize, item.unit, item.quantity) : null;

  const matching = evaluations.filter((ev) => ev.label !== 'rejected');
  const activeEval =
    (overrideProductId
      ? evaluations.find((ev) => ev.listing.productId === overrideProductId)
      : undefined) ??
    matching[0] ??
    null;

  const availablePacks = new Map<string, { label: string; sortKey: number }>();
  const unavailablePacks = new Map<string, { label: string; sortKey: number }>();
  let hasExactPack = false;
  let hasExactPackAvailable = false;

  for (const ev of matching) {
    const { listing } = ev;
    const isExactPack =
      item.packSize !== undefined &&
      item.unit !== undefined &&
      listing.packSize !== undefined &&
      listing.unit !== undefined &&
      arePackSizesEquivalent(item.packSize, item.unit, listing.packSize, listing.unit);

    if (isExactPack) {
      hasExactPack = true;
      if (listing.availability === 'available') {
        hasExactPackAvailable = true;
      }
    }

    const packLabel = formatPackSize(listing.packSize, listing.unit);
    if (!packLabel) continue;
    const norm = normalizePackQuantity(listing.packSize, listing.unit);
    const key = norm ? `${norm.kind}:${Math.round(norm.amount * 1000)}` : packLabel;
    const sortKey = norm ? norm.amount : Number.MAX_SAFE_INTEGER;
    const targetMap = listing.availability === 'available' ? availablePacks : unavailablePacks;
    if (!targetMap.has(key)) {
      targetMap.set(key, { label: packLabel, sortKey });
    }
  }

  // Only list packs as unavailable if no in-stock copy of the same size exists.
  for (const key of availablePacks.keys()) {
    unavailablePacks.delete(key);
  }

  const sortLabels = (map: Map<string, { label: string; sortKey: number }>) =>
    [...map.values()].sort((a, b) => a.sortKey - b.sortKey).map((v) => v.label);

  const availablePackLabels = sortLabels(availablePacks);
  const unavailablePackLabels = sortLabels(unavailablePacks);

  const activePackLabel = activeEval
    ? formatPackSize(activeEval.listing.packSize, activeEval.listing.unit)
    : null;
  const activeTotalLabel =
    activeEval && item.quantity > 1
      ? formatTotalQuantity(
          activeEval.listing.packSize,
          activeEval.listing.unit,
          item.quantity,
        )
      : null;

  const isDifferentPack = Boolean(
    requestedPackLabel &&
    activeEval &&
    !(
      activeEval.listing.packSize !== undefined &&
      activeEval.listing.unit !== undefined &&
      item.packSize !== undefined &&
      item.unit !== undefined &&
      arePackSizesEquivalent(
        item.packSize,
        item.unit,
        activeEval.listing.packSize,
        activeEval.listing.unit,
      )
    ),
  );

  const hasShortStock = Boolean(
    activeEval?.listing.stockLimit !== undefined &&
    activeEval.listing.stockLimit < item.quantity,
  );

  let statusMessage: string | null = null;
  if (matching.length === 0) {
    statusMessage =
      evaluations.length > 0
        ? `No matching product found (${evaluations.length} unrelated result${evaluations.length === 1 ? '' : 's'} rejected)`
        : 'No matching product found';
  } else if (requestedPackLabel) {
    const availText =
      availablePackLabels.length > 0
        ? `available: ${availablePackLabels.join(', ')}`
        : unavailablePackLabels.length > 0
          ? `only out of stock: ${unavailablePackLabels.join(', ')}`
          : 'pack size unknown';

    if (hasExactPackAvailable) {
      statusMessage =
        hasShortStock && activeEval?.listing.stockLimit !== undefined
          ? `${requestedPackLabel} available, but only ${activeEval.listing.stockLimit} left (requested ${item.quantity})`
          : requestedTotalLabel
            ? `${requestedPackLabel} available (${item.quantity}× = ${requestedTotalLabel})`
            : `${requestedPackLabel} available`;
    } else if (hasExactPack) {
      statusMessage = `${requestedPackLabel} is out of stock — ${availText}`;
    } else {
      statusMessage = `${requestedPackLabel} not available — ${availText}`;
    }
  } else if (availablePackLabels.length > 0) {
    statusMessage = `Available: ${availablePackLabels.join(', ')}`;
  }

  return {
    requestedPackLabel,
    requestedTotalLabel,
    hasExactPack,
    hasExactPackAvailable,
    availablePackLabels,
    unavailablePackLabels,
    matchingCount: matching.length,
    activeEval,
    activePackLabel,
    activeTotalLabel,
    isDifferentPack,
    hasShortStock,
    statusMessage,
  };
}
