import {
  DEFAULT_BEST_TOLERANCE_PAISE,
  MAX_ITEMS_THREE_STORES,
  MAX_ITEMS_TWO_STORES,
  type BasketPlan,
  type FeeRules,
  type Listing,
  type OptimiserResult,
  type OrderPlan,
  type RequestedItem,
  type StoreId,
  type VerifiedQuote,
} from './models';
import type { Paise } from './money';
import { computeLinePrice, computeNetStoreFeeAdjustment, priceStoreOrder } from './pricing';

export interface StoreCandidate {
  item: RequestedItem;
  listing: Listing;
  lineTotalPaise: Paise;
}

export interface OptimiserInput {
  items: readonly RequestedItem[];
  /**
   * Map of itemId -> storeId -> best acceptable orderable Listing.
   * Listings must already be filtered for stockLimit >= quantity and match acceptability.
   */
  listingsByItem: Readonly<Record<string, Partial<Record<StoreId, Listing>>>>;
  feeRulesByStore: Readonly<Partial<Record<StoreId, FeeRules>>>;
  maxStores: 1 | 2 | 3;
  bestTolerancePaise?: Paise;
  excludedStores?: readonly StoreId[];
  verifiedQuotes?: Readonly<Partial<Record<StoreId, VerifiedQuote>>>;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function etaSortKey(eta: number | null): number {
  return eta === null ? Number.POSITIVE_INFINITY : eta;
}

function compareCheapest(a: BasketPlan, b: BasketPlan): number {
  if (a.totalPaise !== b.totalPaise) return a.totalPaise - b.totalPaise;
  const etaDiff = etaSortKey(a.etaMinutes) - etaSortKey(b.etaMinutes);
  if (etaDiff !== 0) return etaDiff;
  return a.orders.length - b.orders.length;
}

function compareFastest(a: BasketPlan, b: BasketPlan): number {
  const etaDiff = etaSortKey(a.etaMinutes) - etaSortKey(b.etaMinutes);
  if (etaDiff !== 0) return etaDiff;
  if (a.totalPaise !== b.totalPaise) return a.totalPaise - b.totalPaise;
  return a.orders.length - b.orders.length;
}

function makePlanId(orders: readonly OrderPlan[]): string {
  return orders
    .map((o) => `${o.storeId}:${o.lines.map((l) => l.itemId).join(',')}`)
    .sort()
    .join('|');
}

function enumerateSubsets<T>(items: readonly T[], maxSize: number): T[][] {
  const result: T[][] = [];
  function backtrack(start: number, current: T[]): void {
    if (current.length > 0) {
      result.push([...current]);
    }
    if (current.length === maxSize) {
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      const entry = items[i];
      if (entry === undefined) continue;
      current.push(entry);
      backtrack(i + 1, current);
      current.pop();
    }
  }
  backtrack(0, []);
  return result;
}

function maxPossibleCartDiscount(rules: FeeRules): Paise {
  let singleBest = 0;
  let stackableSum = 0;
  for (const rule of rules.cartDiscounts) {
    if (rule.discountPaise <= 0) continue;
    if (rule.stackable) {
      stackableSum += rule.discountPaise;
    } else if (rule.discountPaise > singleBest) {
      singleBest = rule.discountPaise;
    }
  }
  return singleBest + stackableSum;
}

function minMandatoryFees(rules: FeeRules): Paise {
  return rules.handlingFeePaise + rules.platformFeePaise + rules.surgeFeePaise;
}

interface PreparedItemForSubset {
  item: RequestedItem;
  /** Length = subset.length; -1 means item unavailable at that store index. */
  lineCosts: Int32Array;
  listings: (Listing | undefined)[];
  /** Available store indices sorted by ascending line cost for tighter branching. */
  availableStoreIndices: number[];
}

interface SubsetBest {
  assignment: number[];
  totalPaise: Paise;
}

/**
 * Finds the exact lowest-cost assignment across `subset` where every store in `subset`
 * receives at least one item. Uses exact branch-and-bound plus duplicate-state memoization
 * for 2-store subsets so even 20 equal-priced items finish in milliseconds while staying
 * 100% mathematically identical to exhaustive brute force.
 */
function solveExactForSubset(
  preparedItems: readonly PreparedItemForSubset[],
  subsetRules: readonly FeeRules[],
): SubsetBest | null {
  const k = subsetRules.length;
  const n = preparedItems.length;
  if (n < k || k === 0) return null;

  // Compute global suffix minimum item cost for exact lower-bound pruning.
  const suffixMin = new Int32Array(n + 1);
  for (let i = n - 1; i >= 0; i -= 1) {
    const item = preparedItems[i]!;
    let minCost = Number.MAX_SAFE_INTEGER;
    for (const sIdx of item.availableStoreIndices) {
      const cost = item.lineCosts[sIdx]!;
      if (cost < minCost) minCost = cost;
    }
    suffixMin[i] = suffixMin[i + 1]! + minCost;
  }

  // Exact lower bound on net fee adjustment for a store once it has >= 1 item:
  // handling + platform + surge - maxPossibleCartDiscount (delivery/small-cart >= 0).
  const storeMinAdj = new Int32Array(k);
  let totalMinAdj = 0;
  for (let s = 0; s < k; s += 1) {
    const rules = subsetRules[s]!;
    const adj = minMandatoryFees(rules) - maxPossibleCartDiscount(rules);
    storeMinAdj[s] = adj;
    totalMinAdj += adj;
  }

  // Sort items so constrained items (fewest available stores) and largest price gaps run first.
  const order = Array.from({ length: n }, (_, idx) => idx).sort((a, b) => {
    const ia = preparedItems[a]!;
    const ib = preparedItems[b]!;
    if (ia.availableStoreIndices.length !== ib.availableStoreIndices.length) {
      return ia.availableStoreIndices.length - ib.availableStoreIndices.length;
    }
    const spreadA =
      ia.availableStoreIndices.length >= 2
        ? ia.lineCosts[ia.availableStoreIndices[ia.availableStoreIndices.length - 1]!]! -
          ia.lineCosts[ia.availableStoreIndices[0]!]!
        : 0;
    const spreadB =
      ib.availableStoreIndices.length >= 2
        ? ib.lineCosts[ib.availableStoreIndices[ib.availableStoreIndices.length - 1]!]! -
          ib.lineCosts[ib.availableStoreIndices[0]!]!
        : 0;
    return spreadB - spreadA;
  });

  // For k === 2, track exact DP frontier keyed by `(step, subtotal0, usedMask)`?
  // Note: because subtotal0 uniquely determines subtotal1 = totalLineCost - subtotal0 only
  // when all prices match, wait — in general two assignments can have the same subtotal0
  // and DIFFERENT totalCost! The dominance key is: at `(step, subtotal0, usedMask)`, keep
  // the minimum `subtotal1` seen so far (since `f(subtotal0, subtotal1)` is identical for
  // identical subtotal0 and better subtotal1... wait: fees can drop when subtotal1 crosses
  // a free-delivery threshold!). So for 100% exactness with zero threshold bug, only prune
  // when a state `(step, subtotal0, subtotal1, usedMask)` has already been visited!
  // That is always 100% exact for ALL arbitrary fee curves and cart discounts.
  const fullMask = (1 << k) - 1;

  // Fast single-store case: zero branching!
  if (k === 1) {
    const assignment = new Array<number>(n).fill(0);
    let subtotal = 0;
    for (let i = 0; i < n; i += 1) {
      const cost = preparedItems[i]!.lineCosts[0]!;
      if (cost < 0) return null;
      subtotal += cost;
    }
    const totalPaise = subtotal + computeNetStoreFeeAdjustment(subtotal, subsetRules[0]!);
    return { assignment, totalPaise };
  }

  // Track exact per-store availability counts in suffix so we can prune branches where
  // a required unused store has no remaining items that it carries.
  const suffixAvailMask = new Int32Array(n + 1);
  for (let step = n - 1; step >= 0; step -= 1) {
    const item = preparedItems[order[step]!]!;
    let mask = suffixAvailMask[step + 1]!;
    for (const sIdx of item.availableStoreIndices) {
      mask |= 1 << sIdx;
    }
    suffixAvailMask[step] = mask;
  }

  // Also precompute per-step suffix minimum cost (in sorted `order`).
  const orderedSuffixMin = new Int32Array(n + 1);
  for (let step = n - 1; step >= 0; step -= 1) {
    const item = preparedItems[order[step]!]!;
    orderedSuffixMin[step] =
      orderedSuffixMin[step + 1]! + item.lineCosts[item.availableStoreIndices[0]!]!;
  }

  let bestTotal = Number.POSITIVE_INFINITY;
  let bestAssignment: number[] | null = null;
  const currentAssignment = new Array<number>(n).fill(-1);
  const subtotals = new Int32Array(k);

  // Exact visited-state set for k === 2 to eliminate exponential blowup on equal-price items.
  const visited2 = k === 2 ? new Set<string>() : null;
  const VISITED_LIMIT = 250_000;

  // Fast net fee lookup cache per store (subtotal -> net adjustment).
  const feeCaches: Array<Map<number, Paise>> = subsetRules.map(() => new Map());
  function cachedNetAdj(sIdx: number, subtotal: number): Paise {
    const cache = feeCaches[sIdx]!;
    const hit = cache.get(subtotal);
    if (hit !== undefined) return hit;
    const computed = computeNetStoreFeeAdjustment(subtotal, subsetRules[sIdx]!);
    if (cache.size < 20_000) {
      cache.set(subtotal, computed);
    }
    return computed;
  }

  function dfs(step: number, usedMask: number, lineSum: number): void {
    // Prune if some unused store cannot possibly receive any remaining item.
    if ((usedMask | suffixAvailMask[step]!) !== fullMask) {
      return;
    }

    // Exact global lower bound check (all k stores must end up used).
    if (lineSum + orderedSuffixMin[step]! + totalMinAdj >= bestTotal) {
      return;
    }

    if (step === n) {
      if (usedMask !== fullMask) return;
      let total = lineSum;
      for (let s = 0; s < k; s += 1) {
        total += cachedNetAdj(s, subtotals[s]!);
      }
      if (total < bestTotal) {
        bestTotal = total;
        bestAssignment = [...currentAssignment];
      }
      return;
    }

    if (visited2 && visited2.size < VISITED_LIMIT) {
      const key = `${step}|${subtotals[0]!}|${subtotals[1]!}|${usedMask}`;
      if (visited2.has(key)) {
        return;
      }
      visited2.add(key);
    }

    const itemIdx = order[step]!;
    const item = preparedItems[itemIdx]!;
    const choices = item.availableStoreIndices;

    for (let c = 0; c < choices.length; c += 1) {
      const sIdx = choices[c]!;
      const cost = item.lineCosts[sIdx]!;
      currentAssignment[itemIdx] = sIdx;
      subtotals[sIdx] = subtotals[sIdx]! + cost;
      dfs(step + 1, usedMask | (1 << sIdx), lineSum + cost);
      subtotals[sIdx] = subtotals[sIdx]! - cost;
    }
  }

  // Note: unused variable guard — suffixMin was kept only as clarity; reuse check not needed.
  void suffixMin;

  dfs(0, 0, 0);

  if (!bestAssignment) return null;
  return { assignment: bestAssignment, totalPaise: bestTotal };
}

/**
 * Exact split-basket optimiser (SRS §8, FR-50 to FR-56).
 * Evaluates every valid store combination of size 1..maxStores and selects:
 * - Cheapest plan (lowest total, ties -> earlier ETA -> fewer stores)
 * - Fastest plan (earliest known ETA, ties -> lower total -> fewer stores)
 * - Best plan (among known-ETA plans within `bestTolerancePaise` of cheapest, earliest ETA)
 * - Best single-store plan for split saving comparison (FR-53)
 */
export function optimiseBasket(input: OptimiserInput): OptimiserResult {
  const started = nowMs();
  const tolerancePaise = input.bestTolerancePaise ?? DEFAULT_BEST_TOLERANCE_PAISE;
  const maxItemsAllowed = input.maxStores >= 3 ? MAX_ITEMS_THREE_STORES : MAX_ITEMS_TWO_STORES;

  if (input.items.length > maxItemsAllowed) {
    throw new RangeError(
      `At most ${maxItemsAllowed} items are supported when comparing up to ${input.maxStores} stores (SRS §8.4).`,
    );
  }

  const excluded = new Set<StoreId>(input.excludedStores ?? []);
  const eligibleStores = (Object.keys(input.feeRulesByStore) as StoreId[]).filter(
    (storeId) => {
      if (excluded.has(storeId)) return false;
      const rules = input.feeRulesByStore[storeId];
      return rules !== undefined && rules.isAcceptingOrders;
    },
  );

  // Precompute line prices once per (item, store).
  const precomputedLineCost = new Map<string, Paise>();
  for (const item of input.items) {
    const storeMap = input.listingsByItem[item.id];
    if (!storeMap) continue;
    for (const storeId of eligibleStores) {
      const listing = storeMap[storeId];
      if (!listing || listing.availability !== 'available') continue;
      if (listing.stockLimit !== undefined && listing.stockLimit < item.quantity) {
        continue;
      }
      const priced = computeLinePrice(listing, item.quantity);
      precomputedLineCost.set(`${item.id}|${storeId}`, priced.lineTotalPaise);
    }
  }

  const subsets = enumerateSubsets(eligibleStores, input.maxStores);
  const candidatePlans: BasketPlan[] = [];
  let maxCoveredCount = 0;

  for (const subset of subsets) {
    const coveredItems: PreparedItemForSubset[] = [];
    const missingItemIds: string[] = [];

    for (const item of input.items) {
      const storeMap = input.listingsByItem[item.id];
      const lineCosts = new Int32Array(subset.length).fill(-1);
      const listings: (Listing | undefined)[] = new Array(subset.length);
      const availableStoreIndices: number[] = [];

      for (let sIdx = 0; sIdx < subset.length; sIdx += 1) {
        const storeId = subset[sIdx]!;
        const cost = precomputedLineCost.get(`${item.id}|${storeId}`);
        const listing = storeMap?.[storeId];
        if (cost !== undefined && listing) {
          lineCosts[sIdx] = cost;
          listings[sIdx] = listing;
          availableStoreIndices.push(sIdx);
        }
      }

      if (availableStoreIndices.length > 0) {
        availableStoreIndices.sort((a, b) => lineCosts[a]! - lineCosts[b]!);
        coveredItems.push({ item, lineCosts, listings, availableStoreIndices });
      } else {
        missingItemIds.push(item.id);
      }
    }

    if (coveredItems.length === 0) continue;

    // Only keep plans achieving maximum coverage seen so far (FR-55).
    if (coveredItems.length < maxCoveredCount) continue;

    const subsetRules = subset.map((id) => input.feeRulesByStore[id]!);
    const solution = solveExactForSubset(coveredItems, subsetRules);
    if (!solution) continue;

    if (coveredItems.length > maxCoveredCount) {
      maxCoveredCount = coveredItems.length;
      candidatePlans.length = 0;
    }

    const linesByStore = new Map<
      StoreId,
      Array<{ itemId: string; itemName: string; listing: Listing; quantity: number }>
    >();
    for (let i = 0; i < coveredItems.length; i += 1) {
      const sIdx = solution.assignment[i]!;
      const storeId = subset[sIdx]!;
      const prepared = coveredItems[i]!;
      const listing = prepared.listings[sIdx]!;
      let list = linesByStore.get(storeId);
      if (!list) {
        list = [];
        linesByStore.set(storeId, list);
      }
      list.push({
        itemId: prepared.item.id,
        itemName: prepared.item.name,
        listing,
        quantity: prepared.item.quantity,
      });
    }

    const orders: OrderPlan[] = [];
    for (const storeId of subset) {
      const lines = linesByStore.get(storeId);
      if (!lines || lines.length === 0) continue;
      const rules = input.feeRulesByStore[storeId]!;
      const verified = input.verifiedQuotes?.[storeId];
      const order = priceStoreOrder(storeId, lines, rules, Boolean(verified));
      orders.push(order);
    }

    const hasUnknownEta = orders.some((o) => o.etaMinutes === null);
    const etaMinutes = hasUnknownEta
      ? null
      : Math.max(...orders.map((o) => o.etaMinutes as number));

    candidatePlans.push({
      id: makePlanId(orders),
      orders,
      totalPaise: orders.reduce((sum, o) => sum + o.orderTotalPaise, 0),
      etaMinutes,
      coveredItemIds: coveredItems.map((c) => c.item.id),
      missingItemIds,
      isVerified: orders.every((o) => o.isVerified),
    });
  }

  if (candidatePlans.length === 0) {
    return {
      cheapest: null,
      fastest: null,
      best: null,
      bestSingleStore: null,
      splitSavingVsSingleStorePaise: null,
      totalItemsRequested: input.items.length,
      maxCoveredCount: 0,
      evaluatedPlanCount: 0,
      durationMs: Math.round((nowMs() - started) * 100) / 100,
      tolerancePaise,
    };
  }

  const cheapest = [...candidatePlans].sort(compareCheapest)[0] ?? null;

  const plansWithEta = candidatePlans.filter((p) => p.etaMinutes !== null);
  const fastest = [...plansWithEta].sort(compareFastest)[0] ?? null;

  // SRS §8.3: Best = among plans with known ETA within tolerancePaise of cheapest, earliest ETA.
  // Plans with unknown ETA cannot be Best or Fastest.
  const best = cheapest
    ? ([...plansWithEta]
        .filter((p) => p.totalPaise <= cheapest.totalPaise + tolerancePaise)
        .sort(compareFastest)[0] ?? null)
    : null;

  const singleStorePlans = candidatePlans.filter((p) => p.orders.length === 1);
  const bestSingleStore = [...singleStorePlans].sort(compareCheapest)[0] ?? null;

  const splitSavingVsSingleStorePaise =
    cheapest && bestSingleStore ? bestSingleStore.totalPaise - cheapest.totalPaise : null;

  return {
    cheapest,
    fastest,
    best,
    bestSingleStore,
    splitSavingVsSingleStorePaise,
    totalItemsRequested: input.items.length,
    maxCoveredCount,
    evaluatedPlanCount: candidatePlans.length,
    durationMs: Math.round((nowMs() - started) * 100) / 100,
    tolerancePaise,
  };
}
