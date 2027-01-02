import { HelpCircle, Maximize2, Settings, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLE_GROCERY_LISTS } from '@/adapters/fake/fixtures';
import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  STORE_MEMBERSHIPS,
  createDefaultSettings,
  detectBasketCadence,
  evaluateMatch,
  formatINR,
  isMatchAcceptableForPlan,
  makeChoiceKey,
  parseGroceryLine,
  parseGroceryList,
  rankEvaluations,
  recordPurchasePatterns,
  setCustomItemCadence,
  type Address,
  type AppSettings,
  type ItemPurchasePattern,
  type Listing,
  type MatchEvaluation,
  type OptimiserResult,
  type OrderPlan,
  type ProductChoice,
  type RequestedItem,
  type RunState,
  type SavedList,
  type SimulationScenario,
  type StoreId,
} from '@/core';
import { suggestBestProductMatchWithAi } from '@/platform/ai-matcher';
import {
  sendExtensionMessage,
  subscribeRunStateUpdates,
  type CheckItemOptionsResponse,
  type VerifyCartResponse,
} from '@/platform/messaging';
import { getGrantedStoreIds, requestMultipleStorePermissions } from '@/platform/permissions';
import {
  addRunHistoryEntry,
  getAddresses,
  getProductChoices,
  getPurchasePatterns,
  getSavedLists,
  getSettings,
  putProductChoice,
  putSavedList,
  saveAddresses,
  savePurchasePatterns,
  saveSettings,
  subscribeStorageChange,
} from '@/platform/storage';
import { AddressPickerModal } from '../components/AddressPickerModal';
import { OnboardingGuide } from '../components/OnboardingGuide';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { runOptimiserInWorker } from '../workers/optimiserClient';
import { ListView, type LiveOptionsState } from './ListView';
import { MatchesView } from './MatchesView';
import { MatrixView } from './MatrixView';
import { ProgressView } from './ProgressView';
import { ResultsView } from './ResultsView';

type SideTab = 'list' | 'progress' | 'matches' | 'results' | 'matrix';

export interface SidePanelAppProps {
  layout?: 'sidepanel' | 'workspace';
}

export function SidePanelApp({ layout = 'sidepanel' }: SidePanelAppProps) {
  const isWorkspace = layout === 'workspace';
  const [tab, setTab] = useState<SideTab>(isWorkspace ? 'results' : 'list');
  const [settings, setSettings] = useState<AppSettings>(createDefaultSettings);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  // undefined = closed, null = new address, Address = editing existing address
  const [editingAddress, setEditingAddress] = useState<Address | null | undefined>(undefined);
  const [guideOpenOverride, setGuideOpenOverride] = useState(false);

  const [rawText, setRawText] = useState<string>(SAMPLE_GROCERY_LISTS.default);
  const [items, setItems] = useState<RequestedItem[]>(
    () => parseGroceryList(SAMPLE_GROCERY_LISTS.default).items,
  );
  const [purchasePatterns, setPurchasePatterns] = useState<ItemPurchasePattern[]>([]);
  const [savedLists, setSavedLists] = useState<SavedList[]>([]);
  const [choices, setChoices] = useState<ProductChoice[]>([]);

  const [run, setRun] = useState<RunState | null>(null);
  const [selectedOverrides, setSelectedOverrides] = useState<Record<string, string>>({});
  const [excludedStores, setExcludedStores] = useState<StoreId[]>([]);
  const [optimiserResult, setOptimiserResult] = useState<OptimiserResult | null>(null);
  const [optimising, setOptimising] = useState(false);
  const [existingCartPrompt, setExistingCartPrompt] = useState<{
    order: OrderPlan;
    count: number;
  } | null>(null);
  const [verifiedWinnerChangedMessage, setVerifiedWinnerChangedMessage] = useState<
    string | null
  >(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [missingPermStores, setMissingPermStores] = useState<StoreId[]>([]);
  const [liveOptionsByItemId, setLiveOptionsByItemId] = useState<
    Record<string, LiveOptionsState>
  >({});
  const [smartLiveSearch, setSmartLiveSearch] = useState<LiveOptionsState>({
    loading: false,
    options: [],
  });
  const latestSmartQueryRef = useRef('');
  const lastRecordedHistoryRunId = useRef<string | null>(null);

  const reloadLocalData = useCallback(async () => {
    const [loadedSettings, loadedAddresses, loadedLists, loadedChoices, loadedPatterns] =
      await Promise.all([
        getSettings(),
        getAddresses(),
        getSavedLists(),
        getProductChoices(),
        getPurchasePatterns(),
      ]);
    setSettings(loadedSettings);
    setAddresses(loadedAddresses);
    setSavedLists(loadedLists);
    setChoices(loadedChoices);
    setPurchasePatterns(loadedPatterns);
    setSelectedAddressId((prev) =>
      prev && loadedAddresses.some((a) => a.id === prev)
        ? prev
        : (loadedAddresses[0]?.id ?? null),
    );
    // Auto-mark onboarding complete for returning users who already saved an address and enabled apps.
    let effectiveSettings = loadedSettings;
    if (!loadedSettings.onboardingCompleted && loadedAddresses.length > 0) {
      const granted = await getGrantedStoreIds().catch(() => []);
      const grantedSet = new Set(granted);
      const hasReadyStore = ALL_STORE_IDS.some(
        (id) => loadedSettings.stores[id].enabled && grantedSet.has(id),
      );
      if (hasReadyStore) {
        effectiveSettings = { ...loadedSettings, onboardingCompleted: true };
        setSettings(effectiveSettings);
        void saveSettings(effectiveSettings);
      }
    }
    // Reconcile actual Chrome permissions gently without ever erasing saved preferences.
    if (effectiveSettings.onboardingCompleted && !effectiveSettings.simulationMode) {
      const granted = await getGrantedStoreIds().catch(() => [...ALL_STORE_IDS]);
      const grantedSet = new Set(granted);
      const missing = ALL_STORE_IDS.filter(
        (id) =>
          effectiveSettings.stores[id].enabled &&
          effectiveSettings.stores[id].mode === 'live' &&
          !grantedSet.has(id),
      );
      setMissingPermStores(missing);
    } else {
      setMissingPermStores([]);
    }
  }, []);

  useEffect(() => {
    void reloadLocalData();
    void sendExtensionMessage<RunState | null>({ type: 'GET_RUN_STATE' }).then((res) => {
      if (res.ok && res.data) {
        setRun(res.data);
      }
    });

    const unsubRun = subscribeRunStateUpdates((nextRun) => {
      setRun(nextRun);
    });
    const unsubSettings = subscribeStorageChange('settings', () => void reloadLocalData());
    const unsubAddresses = subscribeStorageChange('addresses', () => void reloadLocalData());

    return () => {
      unsubRun();
      unsubSettings();
      unsubAddresses();
    };
  }, [reloadLocalData]);

  // Move to results automatically when a run finishes (if currently watching Progress).
  const prevRunStatus = useRef<RunState['status'] | undefined>(undefined);
  useEffect(() => {
    const prev = prevRunStatus.current;
    prevRunStatus.current = run?.status;
    if (prev === 'running' && run?.status === 'completed' && tab === 'progress') {
      setTab('results');
    }
  }, [run?.status, tab]);

  const choiceByStoreAndKey = useMemo(() => {
    const map = new Map<string, ProductChoice>();
    for (const c of choices) {
      map.set(`${c.storeId}::${c.key}`, c);
    }
    return map;
  }, [choices]);

  const evaluationsByItemAndStore = useMemo(() => {
    const out: Record<string, Partial<Record<StoreId, MatchEvaluation[]>>> = {};
    if (!run) return out;

    for (const item of run.items) {
      const storeMap: Partial<Record<StoreId, MatchEvaluation[]>> = {};
      const key = makeChoiceKey(item);
      for (const storeId of ALL_STORE_IDS) {
        const res = run.results.find((r) => r.itemId === item.id && r.storeId === storeId);
        if (!res || res.listings.length === 0) continue;
        const remembered = choiceByStoreAndKey.get(`${storeId}::${key}`);
        const evaluated = res.listings.map((listing) =>
          evaluateMatch(item, listing, remembered),
        );
        storeMap[storeId] = rankEvaluations(evaluated, item);
      }
      out[item.id] = storeMap;
    }

    return out;
  }, [run, choiceByStoreAndKey]);

  const unclearMatchCount = useMemo(() => {
    if (!run) return 0;
    let count = 0;
    for (const item of run.items) {
      for (const storeId of ALL_STORE_IDS) {
        if (run.stores[storeId].status !== 'done') continue;
        const evals = evaluationsByItemAndStore[item.id]?.[storeId];
        if (!evals || evals.length === 0) continue;
        const top = evals[0]!;
        const overridden = Boolean(selectedOverrides[`${item.id}::${storeId}`]);
        if (!overridden && top.label === 'similar') {
          count += 1;
        }
      }
    }
    return count;
  }, [run, evaluationsByItemAndStore, selectedOverrides]);

  // Run the split-basket optimiser in a Web Worker whenever inputs change (FR-56).
  useEffect(() => {
    if (!run || run.status === 'running') {
      setOptimiserResult(null);
      return;
    }

    const listingsByItem: Record<string, Partial<Record<StoreId, Listing>>> = {};
    for (const item of run.items) {
      const storeChoices: Partial<Record<StoreId, Listing>> = {};
      for (const storeId of ALL_STORE_IDS) {
        if (run.stores[storeId].status !== 'done') continue;
        const evals = evaluationsByItemAndStore[item.id]?.[storeId] ?? [];
        const overrideProductId = selectedOverrides[`${item.id}::${storeId}`];

        // If user explicitly picked a product, apply it even if labelled Similar.
        const acceptable = evals.filter((ev) =>
          isMatchAcceptableForPlan(ev, item, overrideProductId),
        );
        if (acceptable[0]) {
          // If a verified quote exists for this store, reflect its updated unit price!
          const verifiedLine = run.verifiedQuotes[storeId]?.lines.find(
            (l) => l.itemId === item.id && l.productId === acceptable[0]!.listing.productId,
          );
          storeChoices[storeId] = verifiedLine
            ? {
                ...acceptable[0].listing,
                pricePaise: verifiedLine.unitPricePaise,
                availability: verifiedLine.available ? 'available' : 'out_of_stock',
              }
            : acceptable[0].listing;
        }
      }
      listingsByItem[item.id] = storeChoices;
    }

    const feeRulesByStore: Partial<
      Record<StoreId, NonNullable<RunState['stores'][StoreId]['feeRules']>>
    > = {};
    for (const storeId of ALL_STORE_IDS) {
      const rules = run.stores[storeId].feeRules;
      if (run.stores[storeId].status === 'done' && rules) {
        feeRulesByStore[storeId] = rules;
      }
    }

    const maxStores =
      settings.maxStores >= 3 && run.items.length > 12 ? 2 : settings.maxStores;

    let cancelled = false;
    setOptimising(true);
    void runOptimiserInWorker({
      items: run.items,
      listingsByItem,
      feeRulesByStore,
      maxStores,
      bestTolerancePaise: settings.bestTolerancePaise,
      excludedStores,
      verifiedQuotes: run.verifiedQuotes,
    })
      .then((res) => {
        if (cancelled) return;
        setOptimiserResult(res);
        setOptimising(false);

        if (run.status === 'completed' && lastRecordedHistoryRunId.current !== run.runId) {
          lastRecordedHistoryRunId.current = run.runId;
          const summaryPlan = res.best ?? res.cheapest;
          const summary = summaryPlan
            ? summaryPlan.orders
                .map((o) => `${o.lines.length} from ${STORE_CATALOG[o.storeId].displayName}`)
                .join(' + ')
            : 'No full match';
          void addRunHistoryEntry({
            runId: run.runId,
            timestamp: run.finishedAt ?? Date.now(),
            addressLabel: run.address.label,
            pinCode: run.address.pinCode,
            itemCount: run.items.length,
            cheapestTotalPaise: res.cheapest?.totalPaise ?? null,
            bestSummary: summary,
            simulationMode: run.simulationMode,
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorBanner(err instanceof Error ? err.message : 'Optimiser failed.');
        setOptimising(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    run,
    evaluationsByItemAndStore,
    selectedOverrides,
    settings.maxStores,
    settings.bestTolerancePaise,
    excludedStores,
  ]);

  const handleSaveAddress = async (addr: Address): Promise<void> => {
    const next = [addr, ...addresses.filter((a) => a.id !== addr.id)];
    await saveAddresses(next);
    setAddresses(next);
    setSelectedAddressId(addr.id);
    setEditingAddress(undefined);
  };

  const handleBatchSetupStores = async (
    storeIds: StoreId[],
    useSampleMode: boolean,
  ): Promise<boolean> => {
    setErrorBanner(null);
    if (!useSampleMode) {
      const granted = await requestMultipleStorePermissions(storeIds);
      if (!granted) {
        return false;
      }
    }

    const now = Date.now();
    const chosenSet = new Set(storeIds);
    const nextStores = { ...settings.stores };
    for (const id of ALL_STORE_IDS) {
      const enabled = chosenSet.has(id);
      nextStores[id] = {
        ...nextStores[id],
        enabled,
        mode: useSampleMode ? 'simulated' : enabled ? 'live' : 'link_only',
        riskAcceptedAt: enabled && !useSampleMode ? now : nextStores[id].riskAcceptedAt,
      };
    }

    const next: AppSettings = {
      ...settings,
      simulationMode: useSampleMode,
      onboardingCompleted: true,
      stores: nextStores,
    };
    setSettings(next);
    setMissingPermStores([]);
    setGuideOpenOverride(false);
    await saveSettings(next);
    return true;
  };

  const handleCheckLiveOptions = async (item: RequestedItem): Promise<void> => {
    const address = addresses.find((a) => a.id === selectedAddressId);
    if (!address) {
      setEditingAddress(null);
      return;
    }
    setLiveOptionsByItemId((prev) => ({
      ...prev,
      [item.id]: { loading: true, options: [] },
    }));
    const res = await sendExtensionMessage<CheckItemOptionsResponse>({
      type: 'CHECK_ITEM_OPTIONS',
      item,
      address,
    });
    if (!res.ok || !res.data) {
      setLiveOptionsByItemId((prev) => ({
        ...prev,
        [item.id]: {
          loading: false,
          options: [],
          error: res.error ?? 'Could not check live options right now.',
        },
      }));
      return;
    }
    setLiveOptionsByItemId((prev) => ({
      ...prev,
      [item.id]: {
        loading: false,
        storeId: res.data!.storeId,
        options: res.data!.options,
        note: res.data!.note,
      },
    }));
  };

  const handleLiveSearchQuery = useCallback(
    async (rawQuery: string): Promise<void> => {
      const trimmed = rawQuery.trim();
      latestSmartQueryRef.current = trimmed;
      if (trimmed.length < 3) {
        setSmartLiveSearch({ loading: false, options: [] });
        return;
      }
      const address = addresses.find((a) => a.id === selectedAddressId);
      if (!address) {
        setSmartLiveSearch({ loading: false, options: [] });
        return;
      }
      const parsedItem = parseGroceryLine(trimmed, 0) ?? {
        id: 'smart-search-query',
        rawText: trimmed,
        name: trimmed,
        quantity: 1,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      };
      setSmartLiveSearch((prev) => ({
        ...prev,
        loading: true,
        error: undefined,
        note: undefined,
      }));
      const res = await sendExtensionMessage<CheckItemOptionsResponse>({
        type: 'CHECK_ITEM_OPTIONS',
        item: parsedItem,
        address,
      });
      if (latestSmartQueryRef.current !== trimmed) return;
      if (!res.ok || !res.data) {
        setSmartLiveSearch({
          loading: false,
          options: [],
          error: res.error ?? 'Could not fetch live store options right now.',
        });
        return;
      }
      setSmartLiveSearch({
        loading: false,
        storeId: res.data.storeId,
        options: res.data.options,
        note: res.data.note,
      });
    },
    [addresses, selectedAddressId],
  );

  const handleDismissGuide = async (): Promise<void> => {
    setGuideOpenOverride(false);
    const next: AppSettings = { ...settings, onboardingCompleted: true };
    setSettings(next);
    await saveSettings(next);
  };

  const handleSetItemCadence = async (
    item: RequestedItem,
    intervalDays: number | undefined,
  ): Promise<void> => {
    const nextPatterns = setCustomItemCadence(
      purchasePatterns,
      item,
      intervalDays,
      Date.now(),
    );
    setPurchasePatterns(nextPatterns);
    await savePurchasePatterns(nextPatterns);
  };

  const handleChangeScenario = async (scenario: SimulationScenario): Promise<void> => {
    const next: AppSettings = { ...settings, simulationScenario: scenario };
    setSettings(next);
    await saveSettings(next);
  };

  const handleSaveList = async (name: string): Promise<void> => {
    const cleanItems = items.filter((i) => i.name.trim().length > 0);
    if (cleanItems.length === 0) return;
    const entry: SavedList = {
      id: `list-${Date.now()}`,
      name,
      rawText,
      items: cleanItems,
      updatedAt: Date.now(),
    };
    await putSavedList(entry);
    setSavedLists((prev) => [entry, ...prev.filter((l) => l.id !== entry.id)]);
  };

  const handleLoadList = (list: SavedList): void => {
    setRawText(list.rawText);
    setItems(list.items);
  };

  const handleCompare = async (): Promise<void> => {
    setErrorBanner(null);
    setVerifiedWinnerChangedMessage(null);
    setSelectedOverrides({});
    setExcludedStores([]);

    const address = addresses.find((a) => a.id === selectedAddressId);
    if (!address) {
      setEditingAddress(null);
      return;
    }

    const cleanItems = items.filter((i) => i.name.trim().length > 0);
    if (cleanItems.length === 0) {
      setErrorBanner('Add at least one grocery item before comparing.');
      return;
    }

    // Record local buying-frequency patterns for proactive smart suggestions (zero backend/PII).
    const nextPatterns = recordPurchasePatterns(purchasePatterns, cleanItems, Date.now());
    setPurchasePatterns(nextPatterns);
    void savePurchasePatterns(nextPatterns);

    setTab('progress');
    const res = await sendExtensionMessage({
      type: 'START_RUN',
      address,
      items: cleanItems,
      simulationMode: settings.simulationMode,
      simulationScenario: settings.simulationScenario,
    });
    if (!res.ok) {
      setErrorBanner(res.error ?? 'Could not start comparison.');
    }
  };

  const handleCancelRun = async (): Promise<void> => {
    await sendExtensionMessage({ type: 'CANCEL_RUN' });
  };

  const handleRetryStore = async (
    storeId: StoreId,
    confirmLocationMatches = false,
  ): Promise<void> => {
    await sendExtensionMessage({
      type: 'RETRY_STORE',
      storeId,
      confirmLocationMatches,
    });
  };

  const handleOpenStoreUrl = async (url: string): Promise<void> => {
    await sendExtensionMessage({ type: 'OPEN_STORE_URL', url });
  };

  const handleSelectProduct = async (
    item: RequestedItem,
    storeId: StoreId,
    ev: MatchEvaluation,
    remember: boolean,
  ): Promise<void> => {
    setSelectedOverrides((prev) => ({
      ...prev,
      [`${item.id}::${storeId}`]: ev.listing.productId,
    }));
    if (remember) {
      const choice: ProductChoice = {
        key: makeChoiceKey(item),
        storeId,
        productId: ev.listing.productId,
        title: ev.listing.title,
        packSize: ev.listing.packSize,
        unit: ev.listing.unit,
        confirmedAt: Date.now(),
      };
      await putProductChoice(choice);
      setChoices((prev) => [
        choice,
        ...prev.filter((c) => !(c.storeId === storeId && c.key === choice.key)),
      ]);
    }
  };

  const handleVerifyStoreCart = async (
    order: OrderPlan,
    allowExistingCart: boolean,
  ): Promise<void> => {
    setErrorBanner(null);
    const previousCheapestId = optimiserResult?.cheapest?.id ?? null;

    const res = await sendExtensionMessage<VerifyCartResponse>({
      type: 'VERIFY_STORE_CART',
      storeId: order.storeId,
      lines: order.lines.map((l) => ({
        itemId: l.itemId,
        listing: l.listing,
        quantity: l.quantity,
      })),
      allowExistingCart,
    });

    if (!res.ok || !res.data) {
      setErrorBanner(res.error ?? 'Cart verification failed.');
      return;
    }

    if (res.data.kind === 'confirm_existing_cart') {
      setExistingCartPrompt({
        order,
        count: res.data.existingCartItemCount,
      });
      return;
    }

    const updatedDiff = res.data.quote.totalPaise - order.orderTotalPaise;
    if (updatedDiff !== 0) {
      const dir = updatedDiff > 0 ? 'higher' : 'lower';
      setVerifiedWinnerChangedMessage(
        `${STORE_CATALOG[order.storeId].displayName} cart total is ${formatINR(Math.abs(updatedDiff))} ${dir} (${formatINR(res.data.quote.totalPaise)} vs ${formatINR(order.orderTotalPaise)} estimated). Plans have been recalculated${previousCheapestId ? ' with the verified price' : ''}.`,
      );
    }
  };

  const handleChangeMaxStores = async (maxStores: 1 | 2 | 3): Promise<void> => {
    const next = { ...settings, maxStores };
    setSettings(next);
    await saveSettings(next);
  };

  const handleChangeTolerance = async (rupees: number): Promise<void> => {
    const next = { ...settings, bestTolerancePaise: Math.round(rupees * 100) };
    setSettings(next);
    await saveSettings(next);
  };

  const openOptions = (): void => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      void chrome.runtime.openOptionsPage();
    }
  };

  const openFullWorkspace = (): void => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL && chrome.tabs?.create) {
      void chrome.tabs.create({ url: chrome.runtime.getURL('workspace.html') });
    }
  };

  const activeMemberships = ALL_STORE_IDS.filter(
    (id) => settings.stores[id].hasMembership && STORE_MEMBERSHIPS[id],
  ).map((id) => STORE_MEMBERSHIPS[id]!.label);

  const showGuide = !settings.onboardingCompleted || guideOpenOverride;

  const basketCadence = useMemo(
    () =>
      detectBasketCadence(
        run && run.items.length > 0 ? run.items : items,
        purchasePatterns,
        Date.now(),
      ),
    [run, items, purchasePatterns],
  );

  const listNode = (
    <ListView
      addresses={addresses}
      selectedAddressId={selectedAddressId}
      onSelectAddress={setSelectedAddressId}
      onAddAddress={() => setEditingAddress(null)}
      onEditAddress={(addr) => setEditingAddress(addr)}
      settings={settings}
      onChangeScenario={(s) => void handleChangeScenario(s)}
      rawText={rawText}
      onChangeRawText={setRawText}
      items={items}
      onChangeItems={setItems}
      purchasePatterns={purchasePatterns}
      onSetItemCadence={(item, days) => void handleSetItemCadence(item, days)}
      liveOptionsByItemId={liveOptionsByItemId}
      onCheckLiveOptions={(item) => void handleCheckLiveOptions(item)}
      smartLiveSearch={smartLiveSearch}
      onLiveSearchQuery={(q) => void handleLiveSearchQuery(q)}
      savedLists={savedLists}
      onSaveList={(name) => void handleSaveList(name)}
      onLoadList={handleLoadList}
      onCompare={() => void handleCompare()}
      isComparing={run?.status === 'running'}
      isWorkspace={isWorkspace}
    />
  );

  const detailTabs = isWorkspace
    ? ([
        { id: 'progress', label: 'Status' },
        { id: 'matches', label: 'Matches', badge: unclearMatchCount },
        { id: 'results', label: 'Plans' },
        { id: 'matrix', label: 'Item Matrix' },
      ] as const)
    : ([
        { id: 'list', label: 'List' },
        { id: 'progress', label: 'Status' },
        { id: 'matches', label: 'Match', badge: unclearMatchCount },
        { id: 'results', label: 'Plans' },
        { id: 'matrix', label: 'Matrix' },
      ] as const);

  return (
    <div
      className={`mx-auto flex min-h-screen flex-col bg-[#F5F5F7] text-slate-900 ${
        isWorkspace ? 'max-w-[1440px]' : 'max-w-[460px]'
      }`}
    >
      {/* Translucent Floating Header (Apple Materials) */}
      <header className="ps-glass-header sticky top-0 z-30 px-3 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="ps-heading truncate text-[15px] font-bold text-slate-900">
                  PriceScout{isWorkspace ? ' Workspace' : ''}
                </h1>
                {settings.simulationMode && (
                  <span className="ps-micro-label shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[9px] font-bold whitespace-nowrap uppercase text-sky-900">
                    Sim
                  </span>
                )}
                {isWorkspace &&
                  activeMemberships.map((label) => (
                    <span
                      key={label}
                      className="shrink-0 rounded-full border border-violet-200/80 bg-violet-50 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-violet-800"
                    >
                      {label}
                    </span>
                  ))}
              </div>
              <p className="truncate text-[10px] text-slate-500">
                India grocery comparison · INR · Local-only
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!showGuide && (
              <button
                type="button"
                onClick={() => setGuideOpenOverride(true)}
                title="Open quick setup guide"
                aria-label="Open quick setup guide"
                className="ps-press inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-slate-200/80 bg-white/90 px-2.5 text-[11px] font-semibold whitespace-nowrap text-slate-700 shadow-2xs hover:bg-white hover:text-slate-900"
              >
                <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Guide
              </button>
            )}
            {!isWorkspace && (
              <button
                type="button"
                onClick={openFullWorkspace}
                title="Open spacious full-tab workspace"
                aria-label="Open full-tab workspace"
                className="ps-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/90 px-2.5 text-[11px] font-semibold whitespace-nowrap text-slate-700 shadow-2xs hover:bg-white hover:text-slate-900"
              >
                <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Expand
              </button>
            )}
            <button
              type="button"
              onClick={openOptions}
              aria-label="Open PriceScout options"
              className="ps-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white/90 text-slate-600 shadow-2xs hover:bg-white hover:text-slate-900"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Sliding segmented navigation */}
        <div className="mt-2.5">
          <SegmentedTabs
            ariaLabel="Comparison views"
            items={detailTabs}
            value={tab}
            onChange={setTab}
            className={isWorkspace ? 'max-w-lg' : 'w-full'}
          />
        </div>
      </header>

      <main className="flex-1 p-3 sm:p-5">
        {errorBanner && (
          <div
            role="alert"
            className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {errorBanner}
          </div>
        )}

        {!showGuide && missingPermStores.length > 0 && (
          <div
            role="status"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
          >
            <span>
              Your browser needs one quick permission refresh for{' '}
              <strong>
                {missingPermStores.map((id) => STORE_CATALOG[id].displayName).join(', ')}
              </strong>
              . Your list and saved areas are safe.
            </span>
            <button
              type="button"
              onClick={() => void handleBatchSetupStores(missingPermStores, false)}
              className="ps-press shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
            >
              Re-enable in 1 click
            </button>
          </div>
        )}

        {showGuide && (
          <OnboardingGuide
            settings={settings}
            addresses={addresses}
            onAddAddress={() => setEditingAddress(null)}
            onBatchSetupStores={handleBatchSetupStores}
            onDismiss={() => void handleDismissGuide()}
            isFirstTime={!settings.onboardingCompleted}
          />
        )}

        <div
          className={
            isWorkspace
              ? 'grid grid-cols-1 items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]'
              : 'flex flex-col'
          }
        >
          {isWorkspace && <aside>{listNode}</aside>}

          <div className="min-w-0">
            {!isWorkspace && tab === 'list' && listNode}

            {tab === 'progress' && (
              <ProgressView
                run={run}
                basketCadence={basketCadence}
                wide={isWorkspace}
                onCancel={() => void handleCancelRun()}
                onRetryStore={(id, confirmLoc) => void handleRetryStore(id, confirmLoc)}
                onOpenStoreUrl={(url) => void handleOpenStoreUrl(url)}
                onGoToMatches={() => setTab('matches')}
                onGoToResults={() => setTab('results')}
              />
            )}

            {tab === 'matches' && (
              <MatchesView
                run={run}
                evaluationsByItemAndStore={evaluationsByItemAndStore}
                selectedOverrides={selectedOverrides}
                aiEnabled={Boolean(settings.optionalAiKey)}
                onAskAiSuggestion={async (item, _storeId, evals) => {
                  if (!settings.optionalAiKey) return null;
                  try {
                    return await suggestBestProductMatchWithAi({
                      apiKey: settings.optionalAiKey,
                      requestedName: item.name,
                      requestedBrand: item.brand,
                      requestedVariant: item.variant,
                      candidateTitles: evals.map((e) => e.listing.title),
                    });
                  } catch (err) {
                    setErrorBanner(
                      err instanceof Error
                        ? `AI suggestion failed: ${err.message}`
                        : 'AI suggestion failed.',
                    );
                    return null;
                  }
                }}
                onSelectProduct={(item, storeId, ev, remember) =>
                  void handleSelectProduct(item, storeId, ev, remember)
                }
                onGoToResults={() => setTab('results')}
              />
            )}

            {tab === 'results' && (
              <ResultsView
                run={run}
                settings={settings}
                result={optimiserResult}
                optimising={optimising}
                wide={isWorkspace}
                excludedStores={excludedStores}
                onToggleExcludeStore={(id) =>
                  setExcludedStores((prev) =>
                    prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
                  )
                }
                onChangeMaxStores={(n) => void handleChangeMaxStores(n)}
                onChangeToleranceRupees={(r) => void handleChangeTolerance(r)}
                onVerifyStoreCart={handleVerifyStoreCart}
                existingCartPrompt={existingCartPrompt}
                onDismissCartPrompt={() => setExistingCartPrompt(null)}
                onOpenStoreUrl={(url) => void handleOpenStoreUrl(url)}
                verifiedWinnerChangedMessage={verifiedWinnerChangedMessage}
              />
            )}

            {tab === 'matrix' && (
              <MatrixView
                run={run}
                evaluationsByItemAndStore={evaluationsByItemAndStore}
                selectedOverrides={selectedOverrides}
              />
            )}
          </div>
        </div>
      </main>

      {editingAddress !== undefined && (
        <AddressPickerModal
          initial={editingAddress}
          onSave={(addr) => void handleSaveAddress(addr)}
          onClose={() => setEditingAddress(undefined)}
        />
      )}
    </div>
  );
}
