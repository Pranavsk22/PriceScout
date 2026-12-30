import { CheckCircle2, MapPin, ShieldCheck, Sparkles, Store, X } from 'lucide-react';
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
  onAddAddress: () => void;
  onBatchSetupStores: (storeIds: StoreId[], useSampleMode: boolean) => Promise<boolean>;
  onDismiss: () => void;
  isFirstTime?: boolean;
}

const STORE_FRIENDLY_NOTES: Readonly<Record<StoreId, string>> = {
  zepto: 'Works automatically',
  blinkit: 'Works automatically',
  bigbasket: 'Works automatically',
  instamart: 'Sign in on Swiggy once to see prices',
  amazon: 'Delivery depends on your PIN code',
  flipkart: 'Delivery depends on your PIN code',
};

export function OnboardingGuide({
  settings,
  addresses,
  onAddAddress,
  onBatchSetupStores,
  onDismiss,
  isFirstTime = false,
}: OnboardingGuideProps) {
  // All 6 grocery apps start pre-checked so a non-tech-savvy user only clicks once.
  const [selectedStores, setSelectedStores] = useState<StoreId[]>(() => {
    if (!isFirstTime) {
      const existing = ALL_STORE_IDS.filter((id) => settings.stores[id].enabled);
      if (existing.length > 0) return existing;
    }
    return [...ALL_STORE_IDS];
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const hasAddress = addresses.length > 0;
  const primaryAddress = addresses[0] ?? null;

  const toggleStore = (storeId: StoreId): void => {
    setSelectedStores((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId],
    );
  };

  const handleEnableSelected = async (): Promise<void> => {
    if (selectedStores.length === 0) {
      setNotice('Please tick at least one grocery app to continue.');
      return;
    }
    setNotice(null);
    setBusy(true);
    try {
      const ok = await onBatchSetupStores(selectedStores, false);
      if (!ok) {
        setNotice(
          'No problem — permission was not granted yet. Tap the green button again when ready, or try sample prices first.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUseSample = async (): Promise<void> => {
    setNotice(null);
    setBusy(true);
    try {
      await onBatchSetupStores(
        selectedStores.length > 0 ? selectedStores : ['zepto', 'blinkit', 'instamart'],
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Welcome setup"
      className="ps-view-enter ps-surface-featured mb-4 rounded-2xl p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-xs">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="ps-heading text-base font-bold text-slate-900">
              Welcome to PriceScout — one-time setup
            </h2>
            <p className="mt-0.5 text-[13px] leading-snug text-slate-600">
              Finish these two quick steps once. Your choices stay saved even if you refresh or
              clear website cache.
            </p>
          </div>
        </div>

        {!isFirstTime && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close setup guide"
            title="Close setup guide"
            className="ps-press rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {/* Step 1: Delivery location */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              {hasAddress ? (
                <CheckCircle2
                  className="h-5 w-5 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
              ) : (
                <MapPin className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              )}
              Step 1: Where should groceries arrive?
            </div>

            {primaryAddress ? (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <p className="text-[13px] font-semibold text-emerald-950">
                  {primaryAddress.label} · PIN {primaryAddress.pinCode}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-emerald-900/80">
                  {primaryAddress.text}
                </p>
              </div>
            ) : (
              <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
                Enter your area, street, or 6-digit PIN code once. PriceScout automatically
                uses it when checking prices everywhere.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onAddAddress}
            className={`ps-press mt-4 w-full rounded-xl px-4 py-2.5 text-[13px] font-semibold ${
              hasAddress
                ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                : 'bg-emerald-700 text-white shadow-xs hover:bg-emerald-800'
            }`}
          >
            {hasAddress ? 'Change or add another area' : 'Choose my area & PIN code'}
          </button>
        </div>

        {/* Step 2: One-click grocery apps */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Store className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              Step 2: Which grocery apps should we check?
            </div>
            <p className="mt-1 text-xs text-slate-600">
              All apps are already ticked to save you time. Untick any you don’t use.
            </p>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ALL_STORE_IDS.map((storeId) => {
                const checked = selectedStores.includes(storeId);
                return (
                  <label
                    key={storeId}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors ${
                      checked
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleStore(storeId)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded accent-emerald-700"
                    />
                    <span className="min-w-0 leading-tight">
                      <span className="block text-[13px] font-semibold text-slate-900">
                        {STORE_CATALOG[storeId].displayName}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-600">
                        {STORE_FRIENDLY_NOTES[storeId]}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="mt-4">
            <p className="mb-2.5 flex items-start gap-1.5 text-[11.5px] leading-snug text-slate-600">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              Your browser will ask permission <strong>once</strong> for the ticked apps.
              PriceScout only reads prices — it never reads passwords or pays for anything.
            </p>

            {notice && (
              <p
                role="status"
                className="mb-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              >
                {notice}
              </p>
            )}

            <button
              type="button"
              disabled={busy || selectedStores.length === 0}
              onClick={() => void handleEnableSelected()}
              className="ps-press w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm shadow-emerald-900/15 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              {busy
                ? 'Saving your setup…'
                : `Save & Enable Selected Apps (${selectedStores.length})`}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUseSample()}
              className="mt-2 w-full rounded-lg py-1.5 text-center text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
            >
              Try with sample prices first (no store access needed)
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
