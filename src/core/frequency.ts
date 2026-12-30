import { INDIAN_GROCERY_CATALOG, type PackOption } from './catalog';
import { normalizeInputTypos } from './disambiguation';
import { normalizeText } from './matching';
import type { ItemPurchasePattern, RequestedItem, Unit } from './models';
import { parseGroceryLine } from './parser';
import { formatPackSize } from './units';

export const DAY_MS = 24 * 60 * 60 * 1000;
const DEDUPE_WINDOW_MS = 6 * 60 * 60 * 1000;
const MAX_HISTORY_SAMPLES = 12;
const MAX_PATTERNS = 100;

export function makePatternKey(item: {
  brand?: string;
  variant?: string;
  name: string;
  packSize?: number;
  unit?: Unit;
}): string {
  return [
    normalizeText(item.brand ?? ''),
    normalizeText(item.variant ?? ''),
    normalizeText(item.name),
    item.packSize !== undefined && item.unit ? `${item.packSize}${item.unit}` : '',
  ].join('|');
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function modeQuantity(quantities: readonly number[], fallback: number): number {
  if (quantities.length === 0) return fallback;
  const counts = new Map<number, number>();
  for (const q of quantities) {
    counts.set(q, (counts.get(q) ?? 0) + 1);
  }
  let bestQty = fallback;
  let bestCount = -1;
  for (const [qty, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && qty === fallback)) {
      bestQty = qty;
      bestCount = count;
    }
  }
  return Math.max(1, bestQty);
}

export function describeInterval(days: number): string {
  if (days <= 1) return 'Daily';
  if (days === 2) return 'Every 2 days';
  if (days === 7) return 'Weekly';
  if (days === 14) return 'Every 2 weeks';
  if (days >= 27 && days <= 33) return 'Monthly';
  if (days >= 40 && days <= 50) return 'Every ~6 weeks';
  return `Every ${days} days`;
}

/**
 * Records a comparison/purchase event for each item in a smart list so PriceScout
 * learns both cadence (e.g. every 2 days vs monthly) and usual quantity (e.g. 4 packets).
 * Dedupes events within 6 hours so retrying a run never skews frequency.
 */
export function recordPurchasePatterns(
  existing: readonly ItemPurchasePattern[],
  items: readonly RequestedItem[],
  nowMs: number,
): ItemPurchasePattern[] {
  const byKey = new Map<string, ItemPurchasePattern>();
  for (const p of existing) {
    byKey.set(p.key, p);
  }

  for (const item of items) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const key = makePatternKey(item);
    const prev = byKey.get(key);
    const qty = Math.max(1, Math.min(99, Math.round(item.quantity)));

    if (!prev) {
      byKey.set(key, {
        key,
        name: cleanName,
        brand: item.brand,
        variant: item.variant,
        packSize: item.packSize,
        unit: item.unit,
        lastQuantity: qty,
        quantities: [qty],
        timestamps: [nowMs],
      });
      continue;
    }

    const lastTs = prev.timestamps[prev.timestamps.length - 1] ?? 0;
    if (nowMs - lastTs < DEDUPE_WINDOW_MS) {
      // Same shopping session: update quantity without adding a fake interval sample.
      const nextQuantities = [...prev.quantities];
      if (nextQuantities.length > 0) {
        nextQuantities[nextQuantities.length - 1] = qty;
      } else {
        nextQuantities.push(qty);
      }
      byKey.set(key, { ...prev, lastQuantity: qty, quantities: nextQuantities });
      continue;
    }

    byKey.set(key, {
      ...prev,
      name: cleanName,
      brand: item.brand ?? prev.brand,
      variant: item.variant ?? prev.variant,
      packSize: item.packSize ?? prev.packSize,
      unit: item.unit ?? prev.unit,
      lastQuantity: qty,
      quantities: [...prev.quantities, qty].slice(-MAX_HISTORY_SAMPLES),
      timestamps: [...prev.timestamps, nowMs].slice(-MAX_HISTORY_SAMPLES),
    });
  }

  return [...byKey.values()]
    .sort((a, b) => {
      const aLast = a.timestamps[a.timestamps.length - 1] ?? 0;
      const bLast = b.timestamps[b.timestamps.length - 1] ?? 0;
      return bLast - aLast;
    })
    .slice(0, MAX_PATTERNS);
}

/**
 * Explicitly saves a user-pinned cadence (e.g. "Every 2 days" with Qty 4 for milk).
 */
export function setCustomItemCadence(
  existing: readonly ItemPurchasePattern[],
  item: RequestedItem,
  customIntervalDays: number | undefined,
  nowMs: number,
): ItemPurchasePattern[] {
  const cleanName = item.name.trim();
  if (!cleanName) return [...existing];
  const key = makePatternKey(item);
  const byKey = new Map<string, ItemPurchasePattern>();
  for (const p of existing) byKey.set(p.key, p);

  const prev = byKey.get(key);
  const qty = Math.max(1, Math.min(99, Math.round(item.quantity)));
  if (!prev) {
    byKey.set(key, {
      key,
      name: cleanName,
      brand: item.brand,
      variant: item.variant,
      packSize: item.packSize,
      unit: item.unit,
      lastQuantity: qty,
      quantities: [qty],
      timestamps: [nowMs],
      customIntervalDays,
    });
  } else {
    byKey.set(key, {
      ...prev,
      lastQuantity: qty,
      quantities: [...prev.quantities.slice(-(MAX_HISTORY_SAMPLES - 1)), qty],
      customIntervalDays,
    });
  }

  return [...byKey.values()].slice(0, MAX_PATTERNS);
}

export interface FrequencySummary {
  intervalDays: number;
  intervalLabel: string;
  suggestedQuantity: number;
  daysSinceLast: number;
  daysUntilDue: number;
  isDue: boolean;
  dueLabel: string;
  source: 'custom' | 'learned' | 'typical';
}

export function computeFrequencySuggestion(
  pattern: ItemPurchasePattern,
  nowMs: number,
  catalogTypicalDays?: number,
): FrequencySummary | null {
  let intervalDays: number | undefined;
  let source: FrequencySummary['source'] = 'typical';

  if (pattern.customIntervalDays && pattern.customIntervalDays > 0) {
    intervalDays = pattern.customIntervalDays;
    source = 'custom';
  } else if (pattern.timestamps.length >= 2) {
    const sorted = [...pattern.timestamps].sort((a, b) => a - b);
    const gapsDays: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = (sorted[i]! - sorted[i - 1]!) / DAY_MS;
      if (gap >= 0.25) gapsDays.push(gap);
    }
    if (gapsDays.length > 0) {
      intervalDays = Math.max(1, Math.min(180, Math.round(median(gapsDays))));
      source = 'learned';
    }
  }

  if (intervalDays === undefined && catalogTypicalDays && catalogTypicalDays > 0) {
    intervalDays = catalogTypicalDays;
    source = 'typical';
  }

  if (intervalDays === undefined) return null;

  const lastTs = pattern.timestamps[pattern.timestamps.length - 1] ?? nowMs;
  const daysSinceLast = Math.max(0, (nowMs - lastTs) / DAY_MS);
  const daysUntilDue = Math.round(intervalDays - daysSinceLast);
  const isDue = daysSinceLast >= intervalDays * 0.85;
  const suggestedQuantity = modeQuantity(pattern.quantities, pattern.lastQuantity);

  let dueLabel: string;
  if (daysUntilDue < 0) {
    dueLabel = `Overdue by ${Math.abs(daysUntilDue)}d`;
  } else if (daysUntilDue === 0) {
    dueLabel = 'Due today';
  } else if (isDue) {
    dueLabel = 'Due soon';
  } else {
    dueLabel = `In ${daysUntilDue}d`;
  }

  return {
    intervalDays,
    intervalLabel: describeInterval(intervalDays),
    suggestedQuantity,
    daysSinceLast: Math.round(daysSinceLast * 10) / 10,
    daysUntilDue,
    isDue,
    dueLabel,
    source,
  };
}

export interface SmartItemSuggestion {
  key: string;
  displayLabel: string;
  name: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  suggestedQuantity: number;
  commonPacks: readonly PackOption[];
  frequencyLabel?: string;
  dueLabel?: string;
  isDue?: boolean;
  source: 'history' | 'catalog' | 'custom_parse';
}

function catalogTypicalDaysFor(item: { brand?: string; name: string }): number | undefined {
  const normName = normalizeText(item.name);
  const normBrand = normalizeText(item.brand ?? '');
  const exact = INDIAN_GROCERY_CATALOG.find(
    (c) =>
      normalizeText(c.name) === normName &&
      (!normBrand || normalizeText(c.brand ?? '') === normBrand),
  );
  if (exact) return exact.typicalIntervalDays;
  const byName = INDIAN_GROCERY_CATALOG.find((c) => {
    const cNorm = normalizeText(c.name);
    return normName.includes(cNorm) || cNorm.includes(normName);
  });
  return byName?.typicalIntervalDays;
}

function formatSuggestionDisplay(item: {
  brand?: string;
  variant?: string;
  name: string;
}): string {
  const parts: string[] = [];
  if (item.brand && !item.name.toLowerCase().includes(item.brand.toLowerCase())) {
    parts.push(item.brand);
  }
  if (item.variant && !item.name.toLowerCase().includes(item.variant.toLowerCase())) {
    parts.push(item.variant.charAt(0).toUpperCase() + item.variant.slice(1));
  }
  parts.push(item.name);
  return parts.join(' ');
}

function matchScore(haystack: string, query: string, aliases: readonly string[] = []): number {
  const q = normalizeText(normalizeInputTypos(query));
  if (!q) return 0;
  const h = normalizeText(haystack);
  if (h === q) return 1000;
  if (h.startsWith(q)) return 800;
  const words = h.split(' ');
  if (words.some((w) => w.startsWith(q))) return 650;
  const qTokens = q.split(' ').filter(Boolean);
  if (qTokens.length > 1 && qTokens.every((t) => h.includes(t))) return 550;
  if (h.includes(q)) return 400;
  for (const alias of aliases) {
    const na = normalizeText(alias);
    if (na.startsWith(q)) return 350;
    if (na.includes(q)) return 250;
  }
  return 0;
}

/**
 * Returns instant smart-list autocomplete suggestions blending:
 * 1. Learned/custom user buying patterns (highest priority, with usual Qty)
 * 2. Built-in Indian grocery catalog (e.g. "HAT" -> Hatsun Curd, Hatsun Cow Milk)
 * 3. Live parsed custom entry so users can add anything not in the catalog.
 */
export function getSmartItemSuggestions(
  query: string,
  patterns: readonly ItemPurchasePattern[],
  nowMs: number,
  limit = 8,
): SmartItemSuggestion[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const parsedInput = parseGroceryLine(trimmed, 0);
  const scored: Array<{ score: number; suggestion: SmartItemSuggestion }> = [];
  const seenKeys = new Set<string>();

  for (const pat of patterns) {
    const label = formatSuggestionDisplay(pat);
    const sc = matchScore(label, trimmed);
    if (sc <= 0) continue;
    const freq = computeFrequencySuggestion(pat, nowMs, catalogTypicalDaysFor(pat));
    const packOpt: PackOption[] =
      pat.packSize !== undefined && pat.unit
        ? [{ packSize: pat.packSize, unit: pat.unit }]
        : [];
    seenKeys.add(pat.key);
    scored.push({
      score: sc + 200 + (freq?.isDue ? 50 : 0),
      suggestion: {
        key: pat.key,
        displayLabel: label,
        name: pat.name,
        brand: pat.brand,
        variant: pat.variant,
        packSize: pat.packSize,
        unit: pat.unit,
        suggestedQuantity: freq?.suggestedQuantity ?? pat.lastQuantity,
        commonPacks: packOpt,
        frequencyLabel: freq?.intervalLabel,
        dueLabel: freq?.dueLabel,
        isDue: freq?.isDue,
        source: 'history',
      },
    });
  }

  for (const cat of INDIAN_GROCERY_CATALOG) {
    const label = formatSuggestionDisplay(cat);
    const sc = matchScore(
      `${cat.brand ?? ''} ${cat.variant ?? ''} ${cat.name}`,
      trimmed,
      cat.aliases,
    );
    if (sc <= 0) continue;
    const key = makePatternKey({
      brand: cat.brand,
      variant: cat.variant,
      name: cat.name,
      packSize: cat.defaultPackSize,
      unit: cat.defaultUnit,
    });
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    scored.push({
      score: sc,
      suggestion: {
        key,
        displayLabel: label,
        name: cat.name,
        brand: cat.brand,
        variant: cat.variant,
        packSize: cat.defaultPackSize,
        unit: cat.defaultUnit,
        suggestedQuantity: 1,
        commonPacks: cat.commonPacks,
        frequencyLabel: describeInterval(cat.typicalIntervalDays),
        source: 'catalog',
      },
    });
  }

  const results = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.suggestion);

  // Always offer the parsed free-text entry if it doesn't match the top hit exactly.
  if (parsedInput && results.length < limit) {
    const customKey = makePatternKey(parsedInput);
    const topMatchesExactly =
      results[0] &&
      normalizeText(results[0].displayLabel) ===
        normalizeText(formatSuggestionDisplay(parsedInput));
    if (!seenKeys.has(customKey) && !topMatchesExactly) {
      results.push({
        key: customKey,
        displayLabel: formatSuggestionDisplay(parsedInput),
        name: parsedInput.name,
        brand: parsedInput.brand,
        variant: parsedInput.variant,
        packSize: parsedInput.packSize,
        unit: parsedInput.unit,
        suggestedQuantity: parsedInput.quantity,
        commonPacks:
          parsedInput.packSize !== undefined && parsedInput.unit
            ? [{ packSize: parsedInput.packSize, unit: parsedInput.unit }]
            : [],
        source: 'custom_parse',
      });
    }
  }

  return results;
}

const STARTER_SUGGESTION_IDS = [
  'hatsun-cow-milk',
  'britannia-bread',
  'brown-eggs',
  'fortune-sunlite-oil',
  'aashirvaad-atta',
  'tata-salt',
] as const;

/**
 * Returns proactive frequency suggestions for the "Suggested for you" shelf:
 * due learned/custom items first, then upcoming history items, then typical Indian staples.
 */
export function getDueAndTypicalSuggestions(
  patterns: readonly ItemPurchasePattern[],
  nowMs: number,
  limit = 6,
): SmartItemSuggestion[] {
  const out: SmartItemSuggestion[] = [];
  const seenKeys = new Set<string>();

  const patternItems = patterns
    .map((pat) => ({
      pat,
      freq: computeFrequencySuggestion(pat, nowMs, catalogTypicalDaysFor(pat)),
    }))
    .filter((entry) => entry.freq !== null)
    .sort((a, b) => {
      if (a.freq!.isDue !== b.freq!.isDue) return a.freq!.isDue ? -1 : 1;
      return a.freq!.daysUntilDue - b.freq!.daysUntilDue;
    });

  for (const { pat, freq } of patternItems) {
    if (out.length >= limit) break;
    seenKeys.add(pat.key);
    out.push({
      key: pat.key,
      displayLabel: formatSuggestionDisplay(pat),
      name: pat.name,
      brand: pat.brand,
      variant: pat.variant,
      packSize: pat.packSize,
      unit: pat.unit,
      suggestedQuantity: freq!.suggestedQuantity,
      commonPacks:
        pat.packSize !== undefined && pat.unit
          ? [{ packSize: pat.packSize, unit: pat.unit }]
          : [],
      frequencyLabel: freq!.intervalLabel,
      dueLabel: freq!.dueLabel,
      isDue: freq!.isDue,
      source: 'history',
    });
  }

  // Fill remaining slots with typical household replenishment staples.
  for (const id of STARTER_SUGGESTION_IDS) {
    if (out.length >= limit) break;
    const cat = INDIAN_GROCERY_CATALOG.find((c) => c.id === id);
    if (!cat) continue;
    const key = makePatternKey({
      brand: cat.brand,
      variant: cat.variant,
      name: cat.name,
      packSize: cat.defaultPackSize,
      unit: cat.defaultUnit,
    });
    if (seenKeys.has(key)) continue;
    const nameKey = normalizeText(cat.name);
    if (out.some((o) => normalizeText(o.name) === nameKey)) continue;
    seenKeys.add(key);
    out.push({
      key,
      displayLabel: formatSuggestionDisplay(cat),
      name: cat.name,
      brand: cat.brand,
      variant: cat.variant,
      packSize: cat.defaultPackSize,
      unit: cat.defaultUnit,
      suggestedQuantity: 1,
      commonPacks: cat.commonPacks,
      frequencyLabel: describeInterval(cat.typicalIntervalDays),
      source: 'catalog',
    });
  }

  return out;
}

export function formatSuggestionChipMeta(s: SmartItemSuggestion): string {
  const pack = formatPackSize(s.packSize, s.unit);
  const parts: string[] = [];
  if (pack) parts.push(pack);
  if (s.suggestedQuantity > 1) parts.push(`×${s.suggestedQuantity}`);
  return parts.join(' ');
}

export type BasketCadenceType = 'alternate_days' | 'weekly' | 'biweekly' | 'monthly' | 'mixed';

export interface BasketCadenceInsight {
  kind: BasketCadenceType;
  /** Short, calm pill label for headers and status bars. */
  label: string;
  /** Friendly plain-English sentence explaining what kind of shop this looks like. */
  summary: string;
  /** Typical days until the next similar shop (used for gentle reminders). */
  suggestedIntervalDays: number;
  counts: {
    alternateDays: number;
    weekly: number;
    biweekly: number;
    monthly: number;
  };
}

/**
 * Classifies a drafted grocery list or comparison run as an alternate-day, weekly,
 * fortnightly, monthly, or mixed shop using learned/custom patterns first and built-in
 * household replenishment defaults second.
 */
export function detectBasketCadence(
  items: readonly RequestedItem[],
  patterns: readonly ItemPurchasePattern[],
  nowMs: number,
): BasketCadenceInsight | null {
  const validItems = items.filter((i) => i.name.trim().length > 0);
  if (validItems.length === 0) return null;

  const patternByKey = new Map<string, ItemPurchasePattern>();
  for (const p of patterns) patternByKey.set(p.key, p);

  const counts = { alternateDays: 0, weekly: 0, biweekly: 0, monthly: 0 };
  const sampleDays: number[] = [];

  for (const item of validItems) {
    const pat = patternByKey.get(makePatternKey(item));
    const typical = catalogTypicalDaysFor(item);
    const freq = pat ? computeFrequencySuggestion(pat, nowMs, typical) : null;
    const interval = freq?.intervalDays ?? typical;
    if (interval === undefined) continue;

    sampleDays.push(interval);
    if (interval <= 3) counts.alternateDays += 1;
    else if (interval <= 10) counts.weekly += 1;
    else if (interval <= 20) counts.biweekly += 1;
    else counts.monthly += 1;
  }

  const classified = counts.alternateDays + counts.weekly + counts.biweekly + counts.monthly;
  if (classified === 0) return null;

  const entries: Array<{ kind: Exclude<BasketCadenceType, 'mixed'>; count: number }> = [
    { kind: 'alternate_days', count: counts.alternateDays },
    { kind: 'weekly', count: counts.weekly },
    { kind: 'biweekly', count: counts.biweekly },
    { kind: 'monthly', count: counts.monthly },
  ];
  entries.sort((a, b) => b.count - a.count);
  const top = entries[0]!;
  const share = top.count / classified;

  if (share >= 0.6) {
    switch (top.kind) {
      case 'alternate_days':
        return {
          kind: 'alternate_days',
          label: 'Alternate-day shop',
          summary: 'Mostly fresh essentials you usually top up every 2–3 days.',
          suggestedIntervalDays: 2,
          counts,
        };
      case 'weekly':
        return {
          kind: 'weekly',
          label: 'Weekly shop',
          summary: 'Mostly weekly items like eggs, bread, or produce.',
          suggestedIntervalDays: 7,
          counts,
        };
      case 'biweekly':
        return {
          kind: 'biweekly',
          label: 'Every 2 weeks',
          summary: 'Mostly fortnightly pantry refills and snacks.',
          suggestedIntervalDays: 14,
          counts,
        };
      case 'monthly':
        return {
          kind: 'monthly',
          label: 'Monthly restock',
          summary: 'Mostly monthly staples like atta, oil, dal, or home care.',
          suggestedIntervalDays: 30,
          counts,
        };
    }
  }

  const parts: string[] = [];
  if (counts.monthly > 0) parts.push(`${counts.monthly} monthly`);
  if (counts.biweekly > 0) parts.push(`${counts.biweekly} fortnightly`);
  if (counts.weekly > 0) parts.push(`${counts.weekly} weekly`);
  if (counts.alternateDays > 0) parts.push(`${counts.alternateDays} alternate-day`);

  const shortTop =
    top.kind === 'alternate_days'
      ? 'Alternate-day & mixed'
      : top.kind === 'weekly'
        ? 'Weekly & mixed'
        : top.kind === 'biweekly'
          ? 'Fortnightly & mixed'
          : 'Monthly & daily mix';

  const shortestDays = Math.min(...sampleDays);
  return {
    kind: 'mixed',
    label: shortTop,
    summary: `Mix of ${parts.join(', ')} items.`,
    suggestedIntervalDays: shortestDays <= 3 ? 2 : shortestDays <= 10 ? 7 : 30,
    counts,
  };
}
