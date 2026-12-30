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
  type BaseUnitKind,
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
  chocolates: 'chocolate',
  rochers: 'rocher',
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
  piece: 'pc',
  pieces: 'pc',
};

const STOP_WORDS = new Set([
  'fresh',
  'pack',
  'packs',
  'pkt',
  'pkts',
  'of',
  'the',
  'and',
  'with',
  'in',
  'a',
  'an',
  'new',
  'pc',
  'pcs',
  'piece',
  'pieces',
  'bar',
  'bars',
  'unit',
  'units',
  'multipack',
  'combo',
  'box',
  'jar',
  'tin',
  'tub',
  'pouch',
  'bottle',
  'sachet',
  'carton',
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
    if (STOP_WORDS.has(mapped)) continue;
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

const UNREQUESTED_FLAVOR_MODIFIERS = new Set([
  'silk',
  'bubbly',
  'crackle',
  'oreo',
  'minis',
  'shots',
  'lickables',
]);

function countUnrequestedFlavorModifiers(item: RequestedItem, title: string): number {
  const reqText = `${item.brand ?? ''} ${item.variant ?? ''} ${item.name}`.toLowerCase();
  const titleLower = title.toLowerCase();
  let extra = 0;
  for (const mod of UNREQUESTED_FLAVOR_MODIFIERS) {
    if (titleLower.includes(mod) && !reqText.includes(mod)) {
      extra += 1;
    }
  }
  return extra;
}

function getEffectiveListingPrice(listing: Listing): number {
  return listing.isMemberActive && listing.membershipPricePaise !== undefined
    ? listing.membershipPricePaise
    : listing.pricePaise;
}

function formatNormAmount(kind: BaseUnitKind, amount: number): string {
  if (kind === 'weight_g') {
    if (amount >= 1000) {
      const kg = amount / 1000;
      return `${Number.isInteger(kg) ? kg : Number(kg.toFixed(2))} kg`;
    }
    return `${Math.round(amount)} g`;
  }
  if (kind === 'volume_ml') {
    if (amount >= 1000) {
      const l = amount / 1000;
      return `${Number.isInteger(l) ? l : Number(l.toFixed(2))} L`;
    }
    return `${Math.round(amount)} ml`;
  }
  if (kind === 'pack') {
    const rounded = Math.round(amount);
    return `${rounded} pack${rounded === 1 ? '' : 's'}`;
  }
  const rounded = Math.round(amount);
  return `${rounded} pc${rounded === 1 ? '' : 's'}`;
}

export function rankEvaluations(
  evaluations: readonly MatchEvaluation[],
  item?: RequestedItem,
): MatchEvaluation[] {
  const labelRank: Readonly<Record<MatchLabel, number>> = {
    exact: 0,
    similar: 1,
    rejected: 2,
  };
  const reqNorm = item ? normalizePackQuantity(item.packSize, item.unit) : null;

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
    // When comparing non-rejected 'similar' packs for a requested weight/volume, prefer the
    // right sub-brand (avoid "Silk" when not requested) and the NEAREST pack size (e.g. 30 g
    // beats 258 g for a 36 g request; 1 kg beats 2 kg for a 1.2 kg request).
    if (item && reqNorm && a.label === 'similar' && b.label === 'similar') {
      const extraModA = countUnrequestedFlavorModifiers(item, a.listing.title);
      const extraModB = countUnrequestedFlavorModifiers(item, b.listing.title);
      if (extraModA !== extraModB) {
        return extraModA - extraModB;
      }
      const normA = normalizePackQuantity(a.listing.packSize, a.listing.unit);
      const normB = normalizePackQuantity(b.listing.packSize, b.listing.unit);
      const sameA = normA && normA.kind === reqNorm.kind;
      const sameB = normB && normB.kind === reqNorm.kind;
      if (sameA && !sameB) return -1;
      if (!sameA && sameB) return 1;
      if (sameA && sameB) {
        const distA = Math.abs(normA.amount - reqNorm.amount);
        const distB = Math.abs(normB.amount - reqNorm.amount);
        if (Math.abs(distA - distB) > 0.001) {
          return distA - distB;
        }
        // Tie-break toward the pack <= requested (e.g. 1 kg over 1.4 kg for 1.2 kg).
        const underA = normA.amount <= reqNorm.amount ? 0 : 1;
        const underB = normB.amount <= reqNorm.amount ? 0 : 1;
        if (underA !== underB) return underA - underB;
      }
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return getEffectiveListingPrice(a.listing) - getEffectiveListingPrice(b.listing);
  });
}

export interface NearestPackPart {
  evaluation: MatchEvaluation;
  quantity: number;
  packLabel: string;
  subtotalPaise: number;
}

export interface NearestPackComparison {
  requestedTotalLabel: string;
  basePart: NearestPackPart;
  remainderPart: NearestPackPart | null;
  missingRemainderLabel: string | null;
  totalPaise: number;
  deliveredTotalLabel: string;
  message: string;
}

/**
 * When the requested weight/volume is missing at a store (e.g. 1.2 kg Atta when only
 * 1 kg and 2 kg exist, or 36 g chocolate when only 30 g and 258 g exist), picks the
 * nearest available weight (preferring the largest pack <= target, like 1 kg for 1.2 kg),
 * checks whether the exact remainder pack (e.g. 200 g) is also available, and computes the
 * honest total cost for cost comparison.
 */
export function computeNearestPackComparison(
  item: RequestedItem,
  evaluations: readonly MatchEvaluation[],
): NearestPackComparison | null {
  const reqNorm = normalizePackQuantity(item.packSize, item.unit);
  if (!reqNorm) return null;

  const targetAmount = reqNorm.amount * Math.max(1, item.quantity);
  const candidates = evaluations.filter(
    (ev) => ev.label !== 'rejected' && ev.listing.availability === 'available',
  );
  if (candidates.length === 0) return null;

  // Check if an exact single pack match is already available.
  const hasExactSingle = candidates.some((ev) => {
    const n = normalizePackQuantity(ev.listing.packSize, ev.listing.unit);
    return n && n.kind === reqNorm.kind && Math.abs(n.amount - reqNorm.amount) < 0.01;
  });
  if (hasExactSingle) return null;

  const sized = candidates
    .map((ev) => {
      const n = normalizePackQuantity(ev.listing.packSize, ev.listing.unit);
      if (!n || n.kind !== reqNorm.kind || n.amount <= 0) return null;
      return {
        ev,
        amount: n.amount,
        extraMod: countUnrequestedFlavorModifiers(item, ev.listing.title),
        price: getEffectiveListingPrice(ev.listing),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (sized.length === 0) return null;

  const reqTotalLabel = formatNormAmount(reqNorm.kind, targetAmount);

  // Prefer packs without unrequested flavor modifiers (e.g. avoid Silk for plain Dairy Milk).
  const minMod = Math.min(...sized.map((s) => s.extraMod));
  const pool = sized.filter((s) => s.extraMod === minMod);

  const underOrEqual = pool
    .filter((s) => s.amount <= targetAmount + 0.01)
    .sort((a, b) => {
      if (Math.abs(b.amount - a.amount) > 0.01) return b.amount - a.amount;
      return a.price - b.price;
    });

  const bestBase =
    underOrEqual[0] ??
    [...pool].sort((a, b) => {
      const distA = Math.abs(a.amount - targetAmount);
      const distB = Math.abs(b.amount - targetAmount);
      if (Math.abs(distA - distB) > 0.01) return distA - distB;
      return a.price - b.price;
    })[0]!;

  const baseQty =
    bestBase.amount <= targetAmount + 0.01
      ? Math.max(1, Math.floor((targetAmount + 0.01) / bestBase.amount))
      : 1;
  const baseDelivered = bestBase.amount * baseQty;
  const basePackLabel =
    formatPackSize(bestBase.ev.listing.packSize, bestBase.ev.listing.unit) ??
    formatNormAmount(reqNorm.kind, bestBase.amount);
  const basePart: NearestPackPart = {
    evaluation: bestBase.ev,
    quantity: baseQty,
    packLabel: basePackLabel,
    subtotalPaise: bestBase.price * baseQty,
  };

  const remainder = targetAmount - baseDelivered;
  let remainderPart: NearestPackPart | null = null;
  let missingRemainderLabel: string | null = null;

  if (remainder > Math.max(1, targetAmount * 0.03)) {
    const tolerance = Math.max(5, remainder * 0.05);
    const remMatch = pool
      .filter((s) => Math.abs(s.amount - remainder) <= tolerance)
      .sort((a, b) => a.price - b.price)[0];

    if (remMatch) {
      const remLabel =
        formatPackSize(remMatch.ev.listing.packSize, remMatch.ev.listing.unit) ??
        formatNormAmount(reqNorm.kind, remMatch.amount);
      remainderPart = {
        evaluation: remMatch.ev,
        quantity: 1,
        packLabel: remLabel,
        subtotalPaise: remMatch.price,
      };
    } else {
      missingRemainderLabel = formatNormAmount(reqNorm.kind, remainder);
    }
  }

  const totalPaise = basePart.subtotalPaise + (remainderPart?.subtotalPaise ?? 0);
  const deliveredAmount =
    baseDelivered +
    (remainderPart
      ? (normalizePackQuantity(
          remainderPart.evaluation.listing.packSize,
          remainderPart.evaluation.listing.unit,
        )?.amount ?? 0)
      : 0);
  const deliveredTotalLabel = formatNormAmount(reqNorm.kind, deliveredAmount);
  const baseDesc = baseQty > 1 ? `${baseQty}× ${basePackLabel}` : basePackLabel;

  let message: string;
  if (remainderPart) {
    message = `${reqTotalLabel} not available — using ${baseDesc} + ${remainderPart.packLabel}`;
  } else if (missingRemainderLabel) {
    message = `${reqTotalLabel} not available — using ${baseDesc} (${missingRemainderLabel} not available)`;
  } else {
    message = `${reqTotalLabel} not available — using nearest: ${baseDesc}`;
  }

  return {
    requestedTotalLabel: reqTotalLabel,
    basePart,
    remainderPart,
    missingRemainderLabel,
    totalPaise,
    deliveredTotalLabel,
    message,
  };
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
  /** Nearest available pack combination when exact requested weight/volume is missing. */
  nearestPack: NearestPackComparison | null;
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

  const nearestPack =
    hasExactPackAvailable || overrideProductId
      ? null
      : computeNearestPackComparison(item, evaluations);

  let statusMessage: string | null = null;
  if (matching.length === 0) {
    statusMessage =
      evaluations.length > 0
        ? `No matching product found (${evaluations.length} unrelated result${evaluations.length === 1 ? '' : 's'} rejected)`
        : 'No matching product found';
  } else if (nearestPack) {
    statusMessage = hasExactPack
      ? `${requestedPackLabel ?? nearestPack.requestedTotalLabel} is out of stock — ${nearestPack.message.replace(/^[^—]+—\s*/, '')}`
      : nearestPack.message;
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
    nearestPack,
    statusMessage,
  };
}
