import type {
  CartLine,
  FeeBreakdown,
  FeeRules,
  Listing,
  OrderPlan,
  PricedOrderLine,
  StoreId,
} from './models';
import { type Paise, sumPaise } from './money';

/**
 * Returns the unit selling price respecting membership eligibility (FR-45).
 */
export function getEffectiveUnitPricePaise(listing: Listing): Paise {
  if (listing.isMemberActive && listing.membershipPricePaise !== undefined) {
    return listing.membershipPricePaise;
  }
  return listing.pricePaise;
}

export interface LinePricingResult {
  unitPricePaise: Paise;
  baseSubtotalPaise: Paise;
  discountPaise: Paise;
  lineTotalPaise: Paise;
  appliedOfferLabel?: string;
  notes: string[];
}

/**
 * Prices a single item line applying item-level multi-buy and bundle offers (FR-41, AC-06).
 * Coupon, bank, and wallet offers are strictly kept as informational notes (FR-44).
 */
export function computeLinePrice(listing: Listing, quantity: number): LinePricingResult {
  const safeQty = Math.max(0, Math.floor(quantity));
  const unitPricePaise = getEffectiveUnitPricePaise(listing);
  const baseSubtotalPaise = unitPricePaise * safeQty;

  let bestTotal = baseSubtotalPaise;
  let appliedOfferLabel: string | undefined;
  const notes: string[] = [];

  for (const offer of listing.offers) {
    if (offer.kind === 'multi_buy') {
      const groupSize = offer.buyQty + offer.freeQty;
      if (offer.buyQty > 0 && offer.freeQty > 0 && safeQty >= groupSize) {
        const fullGroups = Math.floor(safeQty / groupSize);
        const remainder = safeQty % groupSize;
        const chargedQty = fullGroups * offer.buyQty + Math.min(remainder, offer.buyQty);
        const candidateTotal = chargedQty * unitPricePaise;
        if (candidateTotal < bestTotal) {
          bestTotal = candidateTotal;
          appliedOfferLabel = offer.label;
        }
      }
    } else if (offer.kind === 'bundle_price') {
      if (offer.bundleQty > 0 && offer.bundlePricePaise >= 0 && safeQty >= offer.bundleQty) {
        const fullBundles = Math.floor(safeQty / offer.bundleQty);
        const remainder = safeQty % offer.bundleQty;
        const candidateTotal =
          fullBundles * offer.bundlePricePaise + remainder * unitPricePaise;
        if (candidateTotal < bestTotal) {
          bestTotal = candidateTotal;
          appliedOfferLabel = offer.label;
        }
      }
    } else if (offer.kind === 'note_only') {
      // Never subtracted from totals (FR-44).
      notes.push(offer.label);
    }
  }

  return {
    unitPricePaise,
    baseSubtotalPaise,
    discountPaise: baseSubtotalPaise - bestTotal,
    lineTotalPaise: bestTotal,
    appliedOfferLabel,
    notes,
  };
}

/**
 * Computes store-level automatic cart discounts and fees on an order's subtotal (FR-42, FR-43).
 */
export function computeFeeBreakdown(
  itemSubtotalAfterItemOffersPaise: Paise,
  rules: FeeRules,
): FeeBreakdown {
  if (itemSubtotalAfterItemOffersPaise <= 0) {
    return {
      deliveryFeePaise: 0,
      handlingFeePaise: 0,
      platformFeePaise: 0,
      smallCartFeePaise: 0,
      surgeFeePaise: 0,
      totalFeesPaise: 0,
      appliedDiscounts: [],
      totalAutoDiscountPaise: 0,
    };
  }

  // Automatic cart discounts: pick best single non-stackable rule plus any eligible stackable rules.
  let bestSingle: { label: string; amountPaise: Paise } | null = null;
  const stackableApplied: Array<{ label: string; amountPaise: Paise }> = [];

  for (const rule of rules.cartDiscounts) {
    if (rule.discountPaise <= 0 || itemSubtotalAfterItemOffersPaise < rule.minSubtotalPaise) {
      continue;
    }
    if (rule.stackable) {
      stackableApplied.push({ label: rule.label, amountPaise: rule.discountPaise });
    } else if (!bestSingle || rule.discountPaise > bestSingle.amountPaise) {
      bestSingle = { label: rule.label, amountPaise: rule.discountPaise };
    }
  }

  const rawDiscounts = bestSingle ? [bestSingle, ...stackableApplied] : stackableApplied;
  let remainingSubtotal = itemSubtotalAfterItemOffersPaise;
  const appliedDiscounts: Array<{ label: string; amountPaise: Paise }> = [];
  for (const disc of rawDiscounts) {
    const capped = Math.min(disc.amountPaise, remainingSubtotal);
    if (capped > 0) {
      appliedDiscounts.push({ label: disc.label, amountPaise: capped });
      remainingSubtotal -= capped;
    }
  }
  const totalAutoDiscountPaise = sumPaise(appliedDiscounts.map((d) => d.amountPaise));

  // Threshold checks run on the item subtotal after item offers (before cart discounts).
  const deliveryFeePaise =
    rules.freeDeliveryThresholdPaise !== null &&
    itemSubtotalAfterItemOffersPaise >= rules.freeDeliveryThresholdPaise
      ? 0
      : rules.deliveryFeePaise;

  const smallCartFeePaise =
    rules.smallCartThresholdPaise !== null &&
    itemSubtotalAfterItemOffersPaise < rules.smallCartThresholdPaise
      ? rules.smallCartFeePaise
      : 0;

  const handlingFeePaise = rules.handlingFeePaise;
  const platformFeePaise = rules.platformFeePaise;
  const surgeFeePaise = rules.surgeFeePaise;

  const totalFeesPaise =
    deliveryFeePaise + handlingFeePaise + platformFeePaise + smallCartFeePaise + surgeFeePaise;

  return {
    deliveryFeePaise,
    handlingFeePaise,
    platformFeePaise,
    smallCartFeePaise,
    surgeFeePaise,
    totalFeesPaise,
    appliedDiscounts,
    totalAutoDiscountPaise,
  };
}

/**
 * Computes the net store adjustment (fees minus automatic cart discounts) for a subtotal.
 * Used as a hot-path helper inside the optimiser.
 */
export function computeNetStoreFeeAdjustment(
  itemSubtotalPaise: Paise,
  rules: FeeRules,
): Paise {
  const breakdown = computeFeeBreakdown(itemSubtotalPaise, rules);
  return breakdown.totalFeesPaise - breakdown.totalAutoDiscountPaise;
}

export function priceStoreOrder(
  storeId: StoreId,
  lines: readonly (CartLine & { itemName: string })[],
  rules: FeeRules,
  isVerified = false,
): OrderPlan {
  const pricedLines: PricedOrderLine[] = lines.map((line) => {
    const pricing = computeLinePrice(line.listing, line.quantity);
    return {
      itemId: line.itemId,
      itemName: line.itemName,
      listing: line.listing,
      quantity: line.quantity,
      unitPricePaise: pricing.unitPricePaise,
      baseSubtotalPaise: pricing.baseSubtotalPaise,
      discountPaise: pricing.discountPaise,
      lineTotalPaise: pricing.lineTotalPaise,
      appliedOfferLabel: pricing.appliedOfferLabel,
      notes: pricing.notes,
    };
  });

  const itemSubtotalPaise = sumPaise(pricedLines.map((l) => l.lineTotalPaise));
  const fees = computeFeeBreakdown(itemSubtotalPaise, rules);
  const orderTotalPaise =
    itemSubtotalPaise - fees.totalAutoDiscountPaise + fees.totalFeesPaise;

  const notes: string[] = [];
  if (rules.surgeFeePaise > 0) {
    notes.push(rules.surgeLabel ?? 'Surge fee included');
  }
  for (const line of pricedLines) {
    for (const note of line.notes) {
      if (!notes.includes(note)) {
        notes.push(note);
      }
    }
  }

  return {
    storeId,
    lines: pricedLines,
    itemSubtotalPaise,
    fees,
    orderTotalPaise,
    etaMinutes: rules.etaMinutes,
    etaLabel: rules.etaLabel,
    isVerified,
    notes,
  };
}
