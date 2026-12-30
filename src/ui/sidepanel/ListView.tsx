import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Loader2,
  MapPin,
  Minus,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLE_GROCERY_LISTS } from '@/adapters/fake/fixtures';
import {
  STORE_CATALOG,
  applyClarificationOption,
  computeFrequencySuggestion,
  createEmptyItem,
  detectBasketCadence,
  detectItemAmbiguity,
  formatINR,
  formatPackSize,
  formatSuggestionChipMeta,
  getDueAndTypicalSuggestions,
  getSmartItemSuggestions,
  makePatternKey,
  parseGroceryList,
  type Address,
  type AppSettings,
  type ClarificationOption,
  type ItemPurchasePattern,
  type PackOption,
  type RequestedItem,
  type SavedList,
  type SimulationScenario,
  type SmartItemSuggestion,
  type StoreId,
  type Unit,
} from '@/core';
import type { LiveItemOption } from '@/platform/messaging';
import { formatCount } from '../utils/format';

export interface LiveOptionsState {
  loading: boolean;
  storeId?: StoreId;
  options: LiveItemOption[];
  note?: string;
  error?: string;
}

interface ListViewProps {
  addresses: Address[];
  selectedAddressId: string | null;
  onSelectAddress: (id: string) => void;
  onAddAddress: () => void;
  onEditAddress: (address: Address) => void;
  settings: AppSettings;
  onChangeScenario: (scenario: SimulationScenario) => void;
  rawText: string;
  onChangeRawText: (text: string) => void;
  items: RequestedItem[];
  onChangeItems: (items: RequestedItem[]) => void;
  purchasePatterns: ItemPurchasePattern[];
  onSetItemCadence: (item: RequestedItem, intervalDays: number | undefined) => void;
  liveOptionsByItemId?: Record<string, LiveOptionsState>;
  onCheckLiveOptions?: (item: RequestedItem) => void;
  smartLiveSearch?: LiveOptionsState;
  onLiveSearchQuery?: (query: string) => void;
  savedLists: SavedList[];
  onSaveList: (name: string) => void;
  onLoadList: (list: SavedList) => void;
  onCompare: () => void;
  isComparing: boolean;
  isWorkspace?: boolean;
}

const UNITS: readonly Unit[] = ['g', 'kg', 'ml', 'l', 'pc', 'pack', 'dozen'];

const CADENCE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Repeat: off' },
  { value: '1', label: 'Daily' },
  { value: '2', label: 'Every 2 days' },
  { value: '3', label: 'Every 3 days' },
  { value: '7', label: 'Weekly' },
  { value: '14', label: 'Every 2 wks' },
  { value: '30', label: 'Monthly' },
];

const SCENARIO_PILLS: readonly (readonly [SimulationScenario, string])[] = [
  ['default', 'Grocery basket'],
  ['case_a', 'Case A'],
  ['case_b', 'Case B'],
  ['edge_cases', 'Edge cases'],
  ['worst_case', 'Worst case'],
];

export function ListView({
  addresses,
  selectedAddressId,
  onSelectAddress,
  onAddAddress,
  onEditAddress,
  settings,
  onChangeScenario,
  rawText,
  onChangeRawText,
  items,
  onChangeItems,
  purchasePatterns,
  onSetItemCadence,
  liveOptionsByItemId = {},
  onCheckLiveOptions,
  smartLiveSearch,
  onLiveSearchQuery,
  savedLists,
  onSaveList,
  onLoadList,
  onCompare,
  isComparing,
  isWorkspace = false,
}: ListViewProps) {
  const [smartQuery, setSmartQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [smartOpen, setSmartOpen] = useState(false);
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [saveListName, setSaveListName] = useState('');
  const [showSaveRow, setShowSaveRow] = useState(false);
  const [pendingClarifyConfirm, setPendingClarifyConfirm] = useState(false);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) ?? null;
  const enabledStoreCount = Object.values(settings.stores).filter((s) =>
    settings.simulationMode ? s.enabled : s.enabled && s.mode === 'live',
  ).length;

  const smartSuggestions = useMemo(
    () => getSmartItemSuggestions(smartQuery, purchasePatterns, Date.now(), 6),
    [smartQuery, purchasePatterns],
  );
  const hasLocalCatalogMatch = useMemo(
    () => smartSuggestions.some((s) => s.source !== 'custom_parse'),
    [smartSuggestions],
  );
  const visibleSmartSuggestions = useMemo(
    () =>
      hasLocalCatalogMatch
        ? smartSuggestions.filter((s) => s.source !== 'custom_parse')
        : smartSuggestions,
    [smartSuggestions, hasLocalCatalogMatch],
  );

  // Auto-fetch live store variants ONLY for items not already in our instant catalog
  // (e.g. "Cadbury Dairy Milk", "Lays"). Instant staples like "Tata Salt" stay 0 ms
  // with a calm "Search live" link instead of an unsolicited spinner.
  useEffect(() => {
    if (!onLiveSearchQuery) return;
    const trimmed = smartQuery.trim();
    if (trimmed.length < 3) {
      onLiveSearchQuery('');
      return;
    }
    if (!smartOpen || !selectedAddress || enabledStoreCount === 0 || hasLocalCatalogMatch) {
      return;
    }
    const timer = window.setTimeout(() => {
      onLiveSearchQuery(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    smartQuery,
    smartOpen,
    selectedAddress,
    enabledStoreCount,
    hasLocalCatalogMatch,
    onLiveSearchQuery,
  ]);

  // Close autocomplete dropdown when clicking outside.
  useEffect(() => {
    if (!smartOpen) return;
    const onDocDown = (event: MouseEvent): void => {
      if (
        searchBoxRef.current &&
        event.target instanceof Node &&
        !searchBoxRef.current.contains(event.target)
      ) {
        setSmartOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [smartOpen]);

  const ambiguityByItemId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof detectItemAmbiguity>>();
    for (const item of items) {
      map.set(item.id, detectItemAmbiguity(item));
    }
    return map;
  }, [items]);

  const ambiguousItems = useMemo(
    () => items.filter((item) => Boolean(ambiguityByItemId.get(item.id))),
    [items, ambiguityByItemId],
  );

  const proactiveSuggestions = useMemo(
    () => getDueAndTypicalSuggestions(purchasePatterns, Date.now(), 4),
    [purchasePatterns],
  );

  const basketCadence = useMemo(
    () => detectBasketCadence(items, purchasePatterns, Date.now()),
    [items, purchasePatterns],
  );

  const patternByKey = useMemo(() => {
    const map = new Map<string, ItemPurchasePattern>();
    for (const p of purchasePatterns) map.set(p.key, p);
    return map;
  }, [purchasePatterns]);

  const addSmartSuggestion = (
    suggestion: SmartItemSuggestion,
    packOverride?: PackOption,
  ): void => {
    const chosenPackSize = packOverride?.packSize ?? suggestion.packSize;
    const chosenUnit = packOverride?.unit ?? suggestion.unit;
    const targetKey = makePatternKey({
      brand: suggestion.brand,
      variant: suggestion.variant,
      name: suggestion.name,
      packSize: chosenPackSize,
      unit: chosenUnit,
    });

    const existing = items.find((i) => makePatternKey(i) === targetKey);
    if (existing) {
      const nextQty = Math.min(99, existing.quantity + suggestion.suggestedQuantity);
      onChangeItems(
        items.map((i) => (i.id === existing.id ? { ...i, quantity: nextQty } : i)),
      );
      setParseNotice(`Increased ${suggestion.displayLabel} quantity to ${nextQty}.`);
    } else if (items.length < 20) {
      const packText = formatPackSize(chosenPackSize, chosenUnit);
      const rawLine = [
        suggestion.brand,
        suggestion.variant,
        suggestion.name,
        packText,
        suggestion.suggestedQuantity > 1 ? `x ${suggestion.suggestedQuantity}` : undefined,
      ]
        .filter(Boolean)
        .join(' ');
      const newItem: RequestedItem = {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawText: rawLine,
        name: suggestion.name,
        brand: suggestion.brand,
        variant: suggestion.variant,
        packSize: chosenPackSize,
        unit: chosenUnit,
        quantity: suggestion.suggestedQuantity,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      };
      onChangeItems([newItem, ...items]);
      setParseNotice(
        `Added ${suggestion.displayLabel}${packText ? ` (${packText})` : ''} × ${suggestion.suggestedQuantity}.`,
      );
    } else {
      setParseNotice('Smart list limit reached (20 items max).');
    }

    setSmartQuery('');
    setHighlightIdx(0);
    setSmartOpen(false);
    onLiveSearchQuery?.('');
  };

  const addLiveSearchOption = (opt: LiveItemOption): void => {
    const packText = formatPackSize(opt.packSize, opt.unit);
    const targetKey = makePatternKey({
      brand: opt.brand,
      variant: opt.variant,
      name: opt.title,
      packSize: opt.packSize,
      unit: opt.unit,
    });
    const existing = items.find((i) => makePatternKey(i) === targetKey);
    if (existing) {
      const nextQty = Math.min(99, existing.quantity + 1);
      onChangeItems(
        items.map((i) => (i.id === existing.id ? { ...i, quantity: nextQty } : i)),
      );
      setParseNotice(`Increased ${opt.title} quantity to ${nextQty}.`);
    } else if (items.length < 20) {
      const newItem: RequestedItem = {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawText: [opt.title, packText].filter(Boolean).join(' '),
        name: opt.title,
        brand: opt.brand,
        variant: opt.variant,
        packSize: opt.packSize,
        unit: opt.unit,
        packFormat: opt.packFormat,
        clarified: true,
        quantity: 1,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      };
      onChangeItems([newItem, ...items]);
      setParseNotice(`Added exact item: ${opt.title}${packText ? ` (${packText})` : ''}.`);
    } else {
      setParseNotice('Smart list limit reached (20 items max).');
    }
    setSmartQuery('');
    setHighlightIdx(0);
    setSmartOpen(false);
  };

  const handleSmartKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSmartOpen(true);
      setHighlightIdx((prev) =>
        visibleSmartSuggestions.length > 0 ? (prev + 1) % visibleSmartSuggestions.length : 0,
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightIdx((prev) =>
        visibleSmartSuggestions.length > 0
          ? (prev - 1 + visibleSmartSuggestions.length) % visibleSmartSuggestions.length
          : 0,
      );
    } else if (event.key === 'Escape') {
      setSmartOpen(false);
    } else if (event.key === 'Enter' && visibleSmartSuggestions.length > 0) {
      event.preventDefault();
      const chosen = visibleSmartSuggestions[highlightIdx] ?? visibleSmartSuggestions[0]!;
      addSmartSuggestion(chosen);
    }
  };

  const handleParse = (): void => {
    const { items: parsed, truncatedCount } = parseGroceryList(rawText, 20);
    onChangeItems(parsed);
    if (truncatedCount > 0) {
      setParseNotice(
        `Parsed first 20 items (${formatCount(truncatedCount, 'extra item')} skipped — v1 limit is 20).`,
      );
    } else if (parsed.length === 0) {
      setParseNotice('Enter at least one grocery item to parse.');
    } else {
      setParseNotice(
        `Understood ${formatCount(parsed.length, 'item')}. Review or edit below.`,
      );
    }
  };

  const handleScenarioSample = (scenario: SimulationScenario): void => {
    onChangeScenario(scenario);
    const text = SAMPLE_GROCERY_LISTS[scenario];
    onChangeRawText(text);
    const { items: parsed } = parseGroceryList(text, 20);
    onChangeItems(parsed);
    setParseNotice(
      `Loaded ${formatCount(parsed.length, 'item')} for "${scenario.replace('_', ' ')}".`,
    );
  };

  const updateItem = (id: string, patch: Partial<RequestedItem>): void => {
    onChangeItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const applyClarification = (item: RequestedItem, option: ClarificationOption): void => {
    const next = applyClarificationOption(item, option);
    onChangeItems(items.map((i) => (i.id === item.id ? next : i)));
    setPendingClarifyConfirm(false);
    setParseNotice(
      `Locked exact item: ${[option.brand, option.name, option.label].filter(Boolean).slice(0, 2).join(' · ')} (${option.label}).`,
    );
  };

  const applyLiveOption = (item: RequestedItem, opt: LiveItemOption): void => {
    const packText = formatPackSize(opt.packSize, opt.unit);
    const next: RequestedItem = {
      ...item,
      rawText: [opt.title, packText, item.quantity > 1 ? `x ${item.quantity}` : undefined]
        .filter(Boolean)
        .join(' '),
      name: opt.title,
      brand: opt.brand ?? item.brand,
      variant: opt.variant ?? item.variant,
      packSize: opt.packSize ?? item.packSize,
      unit: opt.unit ?? item.unit,
      packFormat: opt.packFormat ?? item.packFormat,
      clarified: true,
    };
    onChangeItems(items.map((i) => (i.id === item.id ? next : i)));
    setPendingClarifyConfirm(false);
    setParseNotice(`Locked live item: ${opt.title}.`);
  };

  const handleCompareClick = (): void => {
    if (ambiguousItems.length > 0) {
      setPendingClarifyConfirm(true);
      return;
    }
    setPendingClarifyConfirm(false);
    onCompare();
  };

  const scrollToFirstAmbiguous = (): void => {
    const first = ambiguousItems[0];
    if (!first) return;
    document.getElementById(`list-item-${first.id}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  };

  const removeItem = (id: string): void => {
    onChangeItems(items.filter((item) => item.id !== id));
  };

  const addBlankRow = (): void => {
    if (items.length >= 20) return;
    const newId = `item-${Date.now()}`;
    onChangeItems([createEmptyItem(newId), ...items]);
    setExpandedItemId(newId);
  };

  const validItemsCount = items.filter((i) => i.name.trim().length > 0).length;
  const canCompare =
    Boolean(selectedAddress) && validItemsCount > 0 && enabledStoreCount > 0 && !isComparing;

  return (
    <div className="ps-view-enter flex flex-col gap-3">
      {/* Saved delivery locations */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-slate-900">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="truncate">Delivery location</span>
          </span>
          <button
            type="button"
            onClick={onAddAddress}
            className="ps-press shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-700 hover:bg-emerald-50 hover:text-emerald-900"
          >
            + Add location
          </button>
        </div>

        {addresses.length === 0 ? (
          <button
            type="button"
            onClick={onAddAddress}
            className="ps-press flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-3 py-2.5 text-xs font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            Search area, street, or PIN code
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-1.5">
              {addresses.map((addr) => {
                const active = addr.id === selectedAddressId;
                return (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => onSelectAddress(addr.id)}
                    className={`ps-press ps-tabular rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                      active
                        ? 'border-emerald-700 bg-emerald-700 text-white shadow-2xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {addr.label} · {addr.pinCode}
                  </button>
                );
              })}
            </div>
            {selectedAddress && (
              <div className="flex items-start justify-between gap-2 rounded-xl bg-slate-50/80 px-2.5 py-1.5">
                <p
                  className="line-clamp-2 min-w-0 text-[11px] leading-snug text-slate-600"
                  title={selectedAddress.text}
                >
                  {selectedAddress.text}
                </p>
                <button
                  type="button"
                  onClick={() => onEditAddress(selectedAddress)}
                  aria-label={`Edit ${selectedAddress.label}`}
                  className="ps-press shrink-0 rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Simulation scenario switcher */}
      {settings.simulationMode && (
        <section className="rounded-2xl border border-sky-200/80 bg-sky-50/75 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="ps-micro-label text-[10px] font-bold uppercase text-sky-900">
              Sample Mode
            </span>
            <span className="shrink-0 text-[10px] font-medium whitespace-nowrap text-sky-800">
              No live stores hit
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIO_PILLS.map(([scenario, label]) => {
              const active = settings.simulationScenario === scenario;
              return (
                <button
                  key={scenario}
                  type="button"
                  onClick={() => handleScenarioSample(scenario)}
                  className={`ps-press rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    active
                      ? 'border-sky-800 bg-sky-800 text-white shadow-xs'
                      : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100/70'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Smart Grocery List Add Box */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            htmlFor="smart-item-search"
            className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-900"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Smart grocery list
          </label>
          {savedLists.length > 0 && (
            <select
              aria-label="Load saved list"
              defaultValue=""
              onChange={(e) => {
                const chosen = savedLists.find((l) => l.id === e.target.value);
                if (chosen) onLoadList(chosen);
                e.target.value = '';
              }}
              className="max-w-[140px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
            >
              <option value="" disabled>
                Load saved…
              </option>
              {savedLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* As-you-type autocomplete search (local + live Zepto catalog) */}
        <div ref={searchBoxRef} className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="smart-item-search"
            type="text"
            value={smartQuery}
            onFocus={() => setSmartOpen(true)}
            onChange={(e) => {
              setSmartQuery(e.target.value);
              setHighlightIdx(0);
              setSmartOpen(true);
            }}
            onKeyDown={handleSmartKeyDown}
            placeholder="Search any item on Zepto (e.g. Cadbury Dairy Milk, Lays)…"
            role="combobox"
            aria-expanded={
              smartOpen &&
              (smartSuggestions.length > 0 ||
                Boolean(smartLiveSearch?.loading) ||
                Boolean(smartLiveSearch?.options.length))
            }
            aria-controls="smart-item-suggestions"
            aria-autocomplete="list"
            className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
          />

          {smartOpen && smartQuery.trim().length >= 2 && (
            <ul
              id="smart-item-suggestions"
              role="listbox"
              aria-label="Grocery item suggestions"
              className="absolute right-0 left-0 z-20 mt-1 max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
            >
              {/* Instant local catalog + history matches */}
              {visibleSmartSuggestions.map((s, idx) => {
                const isHighlighted = idx === highlightIdx;
                const defaultMeta = formatSuggestionChipMeta(s);
                return (
                  <li
                    key={s.key}
                    role="option"
                    aria-selected={isHighlighted}
                    className={`px-3 py-2 text-xs ${
                      isHighlighted ? 'bg-emerald-50/75' : 'hover:bg-slate-50'
                    }`}
                    onMouseEnter={() => setHighlightIdx(idx)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => addSmartSuggestion(s)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {s.displayLabel}
                          </span>
                          {s.source === 'history' && (
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-900">
                              Frequent
                            </span>
                          )}
                          {s.source === 'custom_parse' && (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-600">
                              Add as typed
                            </span>
                          )}
                        </div>
                        <p className="ps-tabular mt-0.5 text-[10.5px] text-slate-500">
                          {[defaultMeta || 'Size flexible', s.frequencyLabel, s.dueLabel]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => addSmartSuggestion(s)}
                        className="ps-press shrink-0 rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                      >
                        + Add
                      </button>
                    </div>
                    {s.commonPacks.length > 1 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {s.commonPacks.map((opt) => {
                          const pLabel = formatPackSize(opt.packSize, opt.unit);
                          if (!pLabel) return null;
                          return (
                            <button
                              key={pLabel}
                              type="button"
                              onClick={() => addSmartSuggestion(s, opt)}
                              className="ps-tabular rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                            >
                              + {pLabel}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}

              {/* Universal Live Zepto / Store Catalog Section */}
              {smartQuery.trim().length >= 3 && (
                <li className="bg-slate-50/90 px-3 py-2">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wide text-emerald-900">
                      {smartLiveSearch?.loading && (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      )}
                      {smartLiveSearch?.storeId
                        ? `Live from ${STORE_CATALOG[smartLiveSearch.storeId].displayName}`
                        : 'Live store catalog'}
                      {smartLiveSearch && smartLiveSearch.options.length > 0 && (
                        <span className="font-semibold text-slate-500 normal-case">
                          ({smartLiveSearch.options.length})
                        </span>
                      )}
                    </span>
                    {onLiveSearchQuery &&
                      selectedAddress &&
                      enabledStoreCount > 0 &&
                      !smartLiveSearch?.loading && (
                        <button
                          type="button"
                          onClick={() => onLiveSearchQuery(smartQuery.trim())}
                          className="text-[10.5px] font-semibold text-emerald-700 hover:text-emerald-900"
                        >
                          {smartLiveSearch?.options.length ? 'Search again' : 'Search live'}
                        </button>
                      )}
                  </div>

                  {!selectedAddress || enabledStoreCount === 0 ? (
                    <p className="text-[11px] text-slate-600">
                      Set your delivery area and enable Blinkit or Zepto in Setup to see every
                      live item.
                    </p>
                  ) : smartLiveSearch?.loading ? (
                    <p className="text-[11px] text-slate-600">
                      Checking live store for “{smartQuery.trim()}”…
                    </p>
                  ) : smartLiveSearch?.error ? (
                    <p className="text-[11px] text-rose-700">{smartLiveSearch.error}</p>
                  ) : smartLiveSearch?.options && smartLiveSearch.options.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {smartLiveSearch.options.map((opt, idx) => {
                        const packLabel = formatPackSize(opt.packSize, opt.unit);
                        const oos = opt.availability === 'out_of_stock';
                        return (
                          <button
                            key={`${opt.productUrl}-${idx}`}
                            type="button"
                            onClick={() => addLiveSearchOption(opt)}
                            className="ps-press flex items-center gap-2.5 rounded-xl border border-slate-200/90 bg-white px-2.5 py-2 text-left text-xs hover:border-emerald-500 hover:bg-emerald-50/40"
                          >
                            {opt.imageUrl ? (
                              <img
                                src={opt.imageUrl}
                                alt=""
                                loading="lazy"
                                className="h-9 w-9 shrink-0 rounded-lg border border-slate-100 bg-white object-contain"
                              />
                            ) : (
                              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-500">
                                {smartLiveSearch.storeId
                                  ? STORE_CATALOG[smartLiveSearch.storeId].shortName
                                  : 'LIVE'}
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 block text-[11.5px] font-semibold leading-snug text-slate-900">
                                {opt.title}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                {packLabel && <span>{packLabel}</span>}
                                {opt.packFormat && (
                                  <span className="rounded bg-slate-100 px-1 py-0.5 font-medium text-slate-700">
                                    {opt.packFormat}
                                  </span>
                                )}
                                {oos && (
                                  <span className="rounded bg-rose-50 px-1 py-0.5 font-semibold text-rose-700">
                                    Out of stock
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="ps-tabular shrink-0 text-right">
                              <span className="block text-[11.5px] font-bold text-emerald-900">
                                {formatINR(opt.pricePaise)}
                              </span>
                              {opt.mrpPaise !== undefined && opt.mrpPaise > opt.pricePaise && (
                                <span className="block text-[9.5px] text-slate-400 line-through">
                                  {formatINR(opt.mrpPaise)}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : smartLiveSearch?.note ? (
                    <p className="text-[11px] text-slate-500">{smartLiveSearch.note}</p>
                  ) : hasLocalCatalogMatch ? (
                    <p className="text-[11px] text-slate-500">
                      Instant match ready above. Tap <strong>Search live</strong> to check more
                      variants.
                    </p>
                  ) : null}
                </li>
              )}
            </ul>
          )}
        </div>

        {/* Frequency-based "Suggested for you" shelf */}
        {proactiveSuggestions.length > 0 && (
          <div className="mt-2.5">
            <div className="mb-1 flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
              <Clock className="h-3 w-3 text-emerald-700" aria-hidden="true" />
              Suggested based on frequency
            </div>
            <div className="flex flex-wrap gap-1.5">
              {proactiveSuggestions.map((s) => {
                const meta = formatSuggestionChipMeta(s);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => addSmartSuggestion(s)}
                    title={
                      [s.frequencyLabel, s.dueLabel].filter(Boolean).join(' · ') ||
                      'Tap to add'
                    }
                    className={`ps-press ps-tabular rounded-full border px-2 py-1 text-[10.5px] font-medium whitespace-nowrap ${
                      s.isDue
                        ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                        : s.source === 'history'
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    + {s.displayLabel}
                    {meta ? ` · ${meta}` : ''}
                    {s.frequencyLabel ? (
                      <span className="ml-1 text-[9.5px] opacity-75">
                        ({s.isDue && s.dueLabel ? s.dueLabel : s.frequencyLabel})
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Collapsible bulk paste drawer */}
        <div className="mt-2.5 border-t border-slate-100 pt-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowBulkPaste((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
            >
              {showBulkPaste ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Paste bulk list
            </button>
            <button
              type="button"
              onClick={() => setShowSaveRow((prev) => !prev)}
              disabled={validItemsCount === 0}
              className="ps-press inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
            >
              <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Save list
            </button>
          </div>

          {showBulkPaste && (
            <div className="mt-2">
              <textarea
                id="grocery-list-input"
                rows={4}
                value={rawText}
                onChange={(e) => onChangeRawText(e.target.value)}
                placeholder={
                  'Amul Taaza Toned Milk 1L\nAashirvaad Atta 5 kg\nMaggi Noodles 280g x 3'
                }
                className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={handleParse}
                className="ps-press mt-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-50"
              >
                Parse &amp; replace items
              </button>
            </div>
          )}

          {showSaveRow && (
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={saveListName}
                onChange={(e) => setSaveListName(e.target.value)}
                placeholder="Weekly essentials"
                aria-label="List name"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const name = saveListName.trim();
                  if (!name) return;
                  onSaveList(name);
                  setSaveListName('');
                  setShowSaveRow(false);
                }}
                className="ps-press shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Save
              </button>
            </div>
          )}
        </div>

        {parseNotice && (
          <p className="mt-2 text-[11px] leading-snug text-emerald-800">{parseNotice}</p>
        )}

        {isWorkspace && (
          <div className="mt-3">
            {pendingClarifyConfirm && ambiguousItems.length > 0 && (
              <div
                role="status"
                className="mb-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
              >
                <p className="font-semibold">
                  {formatCount(ambiguousItems.length, 'item')} still could mean more than one
                  pack or size.
                </p>
                <p className="mt-0.5 text-[11px] text-amber-900/90">
                  Pick the exact one below for cleaner price matching, or search anyway.
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={scrollToFirstAmbiguous}
                    className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Review items
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingClarifyConfirm(false);
                      onCompare();
                    }}
                    className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100"
                  >
                    Compare anyway
                  </button>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={handleCompareClick}
              disabled={!canCompare}
              className="ps-press flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm shadow-emerald-900/15 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
            >
              <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
              <span className="truncate">
                {isComparing
                  ? 'Comparing stores…'
                  : `Compare across ${formatCount(enabledStoreCount, 'store')}`}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Structured smart list cards (calm summary by default; tap Edit for full details) */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h2 className="ps-tabular text-[12px] font-semibold text-slate-900">
              Items <span className="font-normal text-slate-500">({items.length}/20)</span>
            </h2>
            {basketCadence && (
              <span
                title={basketCadence.summary}
                className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-900"
              >
                {basketCadence.label}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={addBlankRow}
            disabled={items.length >= 20}
            className="ps-press inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Add item
          </button>
        </div>

        {items.length === 0 ? (
          <p className="rounded-xl bg-slate-50 py-4 text-center text-xs text-slate-500">
            Search any item above or tap a suggested staple to build your list.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => {
              const pat = patternByKey.get(makePatternKey(item));
              const freq = pat ? computeFrequencySuggestion(pat, Date.now()) : null;
              const prompt = ambiguityByItemId.get(item.id) ?? null;
              const liveState = liveOptionsByItemId[item.id];
              const isExpanded = expandedItemId === item.id;
              const titleText = [item.brand, item.name].filter(Boolean).join(' ').trim();
              const metaParts = [
                item.variant,
                formatPackSize(item.packSize, item.unit) ||
                  (item.name.trim() ? 'Size flexible' : ''),
                item.packFormat,
                item.allowOtherBrands ? 'Any brand' : '',
                item.allowOtherPackSizes ? 'Any size' : '',
                pat?.customIntervalDays ? freq?.intervalLabel : '',
              ].filter(Boolean);
              return (
                <li
                  key={item.id}
                  id={`list-item-${item.id}`}
                  className={`rounded-xl border p-2.5 ${
                    prompt
                      ? 'border-amber-300/90 bg-amber-50/35'
                      : 'border-slate-200/80 bg-[#F8F9FB]'
                  }`}
                >
                  {/* Calm 1-row summary: Title + Qty stepper + Edit + Remove */}
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-semibold text-slate-900">
                          {titleText || 'New item'}
                        </span>
                        {item.clarified && !prompt && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-900">
                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Exact
                          </span>
                        )}
                      </div>
                      {metaParts.length > 0 && (
                        <p className="ps-tabular truncate text-[11px] text-slate-500">
                          {metaParts.join(' · ')}
                        </p>
                      )}
                    </div>

                    {/* Compact quantity stepper */}
                    <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-label={`Decrease quantity for ${item.name || 'item'}`}
                        onClick={() =>
                          updateItem(item.id, { quantity: Math.max(1, item.quantity - 1) })
                        }
                        className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span
                        className="ps-tabular min-w-5 text-center text-xs font-semibold text-slate-900"
                        title="Quantity"
                      >
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity for ${item.name || 'item'}`}
                        onClick={() =>
                          updateItem(item.id, { quantity: Math.min(99, item.quantity + 1) })
                        }
                        className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedItemId((prev) => (prev === item.id ? null : item.id))
                      }
                      aria-label={`${isExpanded ? 'Done editing' : 'Edit'} ${item.name || 'item'}`}
                      aria-expanded={isExpanded}
                      className={`ps-press shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                        isExpanded
                          ? 'bg-emerald-700 text-white'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isExpanded ? 'Done' : 'Edit'}
                    </button>

                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label={`Remove ${item.name || 'item'}`}
                      className="ps-press shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Expanded controls — shown only when clicking Edit */}
                  {isExpanded && (
                    <div className="mt-2.5 border-t border-slate-200/70 pt-2.5">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) =>
                          updateItem(item.id, { name: e.target.value, clarified: undefined })
                        }
                        placeholder="Item name"
                        aria-label="Item name"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                      />

                      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                        <input
                          type="text"
                          value={item.brand ?? ''}
                          onChange={(e) =>
                            updateItem(item.id, {
                              brand: e.target.value || undefined,
                              clarified: undefined,
                            })
                          }
                          placeholder="Brand"
                          aria-label="Brand"
                          className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                        />
                        <input
                          type="text"
                          value={item.variant ?? ''}
                          onChange={(e) =>
                            updateItem(item.id, {
                              variant: e.target.value || undefined,
                              clarified: undefined,
                            })
                          }
                          placeholder="Variant"
                          aria-label="Variant"
                          className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={item.packSize ?? ''}
                          onChange={(e) =>
                            updateItem(item.id, {
                              packSize: e.target.value
                                ? Number.parseFloat(e.target.value)
                                : undefined,
                              clarified: undefined,
                            })
                          }
                          placeholder="Size"
                          aria-label="Pack size"
                          className="ps-tabular min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                        />
                        <select
                          value={item.unit ?? ''}
                          onChange={(e) =>
                            updateItem(item.id, {
                              unit: (e.target.value || undefined) as Unit | undefined,
                              clarified: undefined,
                            })
                          }
                          aria-label="Unit"
                          className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="">Unit</option>
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <div className="flex flex-wrap gap-3">
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={item.allowOtherBrands}
                              onChange={(e) =>
                                updateItem(item.id, { allowOtherBrands: e.target.checked })
                              }
                              className="h-3.5 w-3.5 rounded accent-emerald-700"
                            />
                            Other brands OK
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={item.allowOtherPackSizes}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  allowOtherPackSizes: e.target.checked,
                                })
                              }
                              className="h-3.5 w-3.5 rounded accent-emerald-700"
                            />
                            Other sizes OK
                          </label>
                        </div>
                        <select
                          aria-label={`Buying frequency for ${item.name || 'item'}`}
                          value={pat?.customIntervalDays ? String(pat.customIntervalDays) : ''}
                          onChange={(e) =>
                            onSetItemCadence(
                              item,
                              e.target.value ? Number.parseInt(e.target.value, 10) : undefined,
                            )
                          }
                          title={
                            freq
                              ? `Current cadence: ${freq.intervalLabel} (${freq.source})`
                              : 'Set how often you buy this item'
                          }
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                        >
                          {CADENCE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {!prompt &&
                        onCheckLiveOptions &&
                        selectedAddress &&
                        enabledStoreCount > 0 &&
                        item.name.trim().length >= 2 && (
                          <div className="mt-2">
                            <button
                              type="button"
                              disabled={liveState?.loading}
                              onClick={() => onCheckLiveOptions(item)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-60"
                            >
                              {liveState?.loading ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Search className="h-3 w-3" aria-hidden="true" />
                              )}
                              {liveState?.loading
                                ? 'Checking live options…'
                                : 'See live store variants'}
                            </button>
                            {liveState?.error && (
                              <p className="mt-1 text-[10.5px] text-rose-700">
                                {liveState.error}
                              </p>
                            )}
                            {liveState?.note && (
                              <p className="mt-1 text-[10.5px] text-slate-500">
                                {liveState.note}
                              </p>
                            )}
                            {liveState && liveState.options.length > 0 && (
                              <div className="mt-1.5 flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5">
                                {liveState.options.map((opt, idx) => (
                                  <button
                                    key={`${opt.title}-${idx}`}
                                    type="button"
                                    onClick={() => applyLiveOption(item, opt)}
                                    className="ps-press flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/70 px-2 py-1.5 text-left text-[11px] hover:border-emerald-400 hover:bg-emerald-50/60"
                                  >
                                    <span className="min-w-0 flex-1 truncate font-medium text-slate-900">
                                      {opt.title}
                                      {opt.packSize && opt.unit
                                        ? ` · ${formatPackSize(opt.packSize, opt.unit)}`
                                        : ''}
                                    </span>
                                    <span className="ps-tabular shrink-0 font-semibold text-emerald-900">
                                      {formatINR(opt.pricePaise)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Inline intelligent disambiguation card */}
                  {prompt && (
                    <div
                      role="region"
                      aria-label={prompt.headline}
                      className="mt-2 rounded-xl border border-amber-200 bg-white p-2.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1 text-[12px] font-semibold text-slate-900">
                            <HelpCircle
                              className="h-3.5 w-3.5 shrink-0 text-amber-700"
                              aria-hidden="true"
                            />
                            {prompt.headline}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                            {prompt.typoCorrection
                              ? `Showing options for “${prompt.typoCorrection}”. `
                              : ''}
                            {prompt.reason}
                          </p>
                        </div>
                      </div>

                      {prompt.options.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {prompt.options.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => applyClarification(item, opt)}
                              title={opt.detail}
                              className="ps-press rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-800 hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-950"
                            >
                              {opt.label}
                              {opt.detail ? (
                                <span className="block text-[9.5px] font-normal text-slate-500">
                                  {opt.detail}
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}

                      {onCheckLiveOptions && selectedAddress && enabledStoreCount > 0 && (
                        <div className="mt-2">
                          <button
                            type="button"
                            disabled={liveState?.loading}
                            onClick={() => onCheckLiveOptions(item)}
                            className="ps-press inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                          >
                            {liveState?.loading ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Search className="h-3 w-3" aria-hidden="true" />
                            )}
                            {liveState?.loading
                              ? 'Checking live options…'
                              : 'Check options live'}
                          </button>

                          {liveState?.error && (
                            <p className="mt-1 text-[10.5px] text-rose-700">
                              {liveState.error}
                            </p>
                          )}
                          {liveState?.note && (
                            <p className="mt-1 text-[10.5px] text-slate-500">
                              {liveState.note}
                            </p>
                          )}
                          {liveState && liveState.options.length > 0 && (
                            <div className="mt-1.5">
                              <p className="mb-1 text-[10px] font-medium text-slate-500">
                                Live options from{' '}
                                {liveState.storeId
                                  ? STORE_CATALOG[liveState.storeId].displayName
                                  : 'store'}
                                :
                              </p>
                              <div className="flex flex-col gap-1">
                                {liveState.options.map((opt, idx) => (
                                  <button
                                    key={`${opt.title}-${idx}`}
                                    type="button"
                                    onClick={() => applyLiveOption(item, opt)}
                                    className="ps-press flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/40 px-2 py-1.5 text-left text-[11px] hover:bg-emerald-100/70"
                                  >
                                    <span className="min-w-0 flex-1 truncate font-medium text-slate-900">
                                      {opt.title}
                                      {opt.packSize && opt.unit
                                        ? ` · ${formatPackSize(opt.packSize, opt.unit)}`
                                        : ''}
                                    </span>
                                    <span className="ps-tabular shrink-0 font-semibold text-emerald-900">
                                      {formatINR(opt.pricePaise)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Primary Compare CTA (sticky only in compact side panel) */}
      {!isWorkspace && (
        <div className="sticky bottom-3 z-10 flex flex-col gap-2">
          {pendingClarifyConfirm && ambiguousItems.length > 0 && (
            <div
              role="status"
              className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 shadow-md"
            >
              <p className="font-semibold">
                {formatCount(ambiguousItems.length, 'item')} could mean more than one pack or
                size.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={scrollToFirstAmbiguous}
                  className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Review items
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingClarifyConfirm(false);
                    onCompare();
                  }}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100"
                >
                  Compare anyway
                </button>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleCompareClick}
            disabled={!canCompare}
            className="ps-press flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-[13px] font-semibold text-white shadow-lg shadow-emerald-900/15 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
          >
            <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
            <span className="truncate">
              {isComparing
                ? 'Comparing stores…'
                : `Compare across ${formatCount(enabledStoreCount, 'store')}`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
