import { CheckCircle2, MapPin, Settings, ShieldAlert, Sparkles, Store, X } from 'lucide-react';
import { useState } from 'react';
import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  type Address,
  type AppSettings,
  type StoreId,
} from '@/core';

interface OnboardingGuideProps {
  settings: AppSettings;
  addresses: Address[];
  itemCount: number;
  onAddAddress: () => void;
  onSetSimulationMode: (sim: boolean) => void;
  onToggleStore: (storeId: StoreId, enable: boolean) => Promise<void>;
  onOpenOptions: () => void;
  onDismiss: () => void;
  onCompare: () => void;
}

const STORE_HINTS: Readonly<Record<StoreId, string>> = {
  zepto: 'Verified live',
  blinkit: 'Verified live',
  bigbasket: 'Live (beta)',
  instamart: 'Needs login',
  amazon: 'PIN-dependent',
  flipkart: 'PIN-dependent',
};

export function OnboardingGuide({
  settings,
  addresses,
  itemCount,
  onAddAddress,
  onSetSimulationMode,
  onToggleStore,
  onOpenOptions,
  onDismiss,
  onCompare,
}: OnboardingGuideProps) {
  const [confirmStore, setConfirmStore] = useState<StoreId | null>(null);
  const [busyStore, setBusyStore] = useState<StoreId | null>(null);

  const hasAddress = addresses.length > 0;
  const enabledStores = ALL_STORE_IDS.filter((id) => settings.stores[id].enabled);
  const hasStores = enabledStores.length > 0;
  const hasItems = itemCount > 0;
  const doneCount = Number(hasAddress) + Number(hasStores) + Number(hasItems);

  const handleChipClick = async (storeId: StoreId): Promise<void> => {
    const st = settings.stores[storeId];
    const isCurrentlyActive = settings.simulationMode
      ? st.enabled
      : st.enabled && st.mode === 'live';
    if (isCurrentlyActive) {
      setBusyStore(storeId);
      try {
        await onToggleStore(storeId, false);
      } finally {
        setBusyStore(null);
      }
      return;
    }
    // Always show the SRS §3.1 risk notice before enabling a store in Live mode.
    if (!settings.simulationMode) {
      setConfirmStore(storeId);
      return;
    }
    setBusyStore(storeId);
    try {
      await onToggleStore(storeId, true);
    } finally {
      setBusyStore(null);
    }
  };

  const confirmEnable = async (): Promise<void> => {
    if (!confirmStore) return;
    const target = confirmStore;
    setConfirmStore(null);
    setBusyStore(target);
    try {
      await onToggleStore(target, true);
    } finally {
      setBusyStore(null);
    }
  };

  return (
    <section
      aria-label="Quick setup guide"
      className="ps-view-enter ps-surface-featured mb-4 rounded-2xl p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="ps-heading text-sm font-bold text-slate-900">
              Quick setup guide{' '}
              <span className="ps-tabular ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                {doneCount}/3 ready
              </span>
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Follow these 3 quick steps — no digging through settings needed.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenOptions}
            className="ps-press inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3 w-3" aria-hidden="true" />
            All settings
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide setup guide"
            title="Hide setup guide"
            className="ps-press rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {/* Step 1: Location */}
        <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              {hasAddress ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : (
                <MapPin className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              )}
              1. Delivery area
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-600">
            {hasAddress
              ? `Saved ${addresses.length} location${addresses.length === 1 ? '' : 's'} (latest: ${addresses[0]!.label} · ${addresses[0]!.pinCode}).`
              : 'Pick your area/street & PIN once — PriceScout applies it across stores.'}
          </p>
          <button
            type="button"
            onClick={onAddAddress}
            className="ps-press mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            {hasAddress ? '+ Add another location' : 'Add location'}
          </button>
        </div>

        {/* Step 2: Mode & Stores */}
        <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              {hasStores ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : (
                <Store className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              )}
              2. Pick stores
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[10px] font-semibold">
              <button
                type="button"
                onClick={() => onSetSimulationMode(false)}
                className={`rounded-md px-2 py-0.5 ${
                  !settings.simulationMode
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live
              </button>
              <button
                type="button"
                onClick={() => onSetSimulationMode(true)}
                className={`rounded-md px-2 py-0.5 ${
                  settings.simulationMode
                    ? 'bg-sky-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sample
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {ALL_STORE_IDS.map((storeId) => {
              const st = settings.stores[storeId];
              const isLiveOn = !settings.simulationMode && st.enabled && st.mode === 'live';
              const active = settings.simulationMode ? st.enabled : isLiveOn;
              return (
                <button
                  key={storeId}
                  type="button"
                  disabled={busyStore === storeId}
                  onClick={() => void handleChipClick(storeId)}
                  title={STORE_HINTS[storeId]}
                  className={`ps-press rounded-full border px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap disabled:opacity-50 ${
                    active
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {STORE_CATALOG[storeId].displayName}
                  {!settings.simulationMode && storeId === 'instamart' && (
                    <span className="ml-1 text-[9.5px] text-amber-800">· login</span>
                  )}
                </button>
              );
            })}
          </div>

          {confirmStore && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[10.5px] text-amber-950">
              <p className="flex items-start gap-1.5 font-medium">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Enable {STORE_CATALOG[confirmStore].displayName}? Automated reading may affect
                your account under store ToS. PriceScout never reads passwords/cookies or
                clicks checkout.
              </p>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void confirmEnable()}
                  className="rounded-md bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                >
                  Allow &amp; enable
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmStore(null)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Step 3: Build Smart List & Compare */}
        <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            {hasItems ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            )}
            3. Smart list &amp; compare
          </span>
          <p className="mt-1 text-[11px] text-slate-600">
            Type e.g. <strong>HAT</strong> in the smart box for instant Hatsun suggestions, or
            pick frequent items below. {itemCount} item{itemCount === 1 ? '' : 's'} ready.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onCompare}
              disabled={!hasAddress || !hasStores || !hasItems}
              className="ps-press rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500"
            >
              Compare now
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="ps-press rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
