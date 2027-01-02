import { MapPin, Pencil, ShieldAlert, ShoppingBag, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  STORE_MEMBERSHIPS,
  createDefaultSettings,
  formatINR,
  type Address,
  type AppSettings,
  type RunHistoryEntry,
  type RunLogEntry,
  type SavedList,
  type StoreId,
} from '@/core';
import { sendExtensionMessage } from '@/platform/messaging';
import {
  hasStoreHostPermission,
  removeStoreHostPermission,
  requestMultipleStorePermissions,
  requestStoreHostPermission,
} from '@/platform/permissions';
import {
  clearRunHistory,
  deleteSavedList,
  getAddresses,
  getRunHistory,
  getRunLogs,
  getSavedLists,
  getSettings,
  saveAddresses,
  saveSettings,
} from '@/platform/storage';
import { AddressPickerModal } from '../components/AddressPickerModal';
import { StoreBadge } from '../components/StoreBadge';
import { formatCount } from '../utils/format';

const FRIENDLY_STORE_NOTES: Readonly<Record<StoreId, string>> = {
  zepto: 'Checks prices automatically using your PIN code.',
  blinkit: 'Checks prices automatically using your PIN code.',
  instamart: 'Checks prices automatically. Sign in once on Swiggy if prompted.',
  bigbasket: 'Checks prices automatically using your PIN code.',
  amazon: 'Checks Amazon.in Fresh if it delivers to your PIN code.',
  flipkart: 'Checks Flipkart Grocery for your PIN code.',
};

export function OptionsApp() {
  const [settings, setSettings] = useState<AppSettings>(createDefaultSettings);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [savedLists, setSavedLists] = useState<SavedList[]>([]);
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);
  const [logs, setLogs] = useState<RunLogEntry[]>([]);
  const [permissionsMap, setPermissionsMap] = useState<Partial<Record<StoreId, boolean>>>({});

  const [editingAddress, setEditingAddress] = useState<Address | null | undefined>(undefined);
  const [pendingEnableStore, setPendingEnableStore] = useState<StoreId | null>(null);
  const [enablingAll, setEnablingAll] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [s, a, l, h, lg] = await Promise.all([
      getSettings(),
      getAddresses(),
      getSavedLists(),
      getRunHistory(),
      getRunLogs(),
    ]);
    setSettings(s);
    setAddresses(a);
    setSavedLists(l);
    setHistory(h);
    setLogs(lg);

    const permEntries = await Promise.all(
      ALL_STORE_IDS.map(async (id) => [id, await hasStoreHostPermission(id)] as const),
    );
    setPermissionsMap(Object.fromEntries(permEntries));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const flash = (msg: string): void => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage((prev) => (prev === msg ? null : prev)), 4000);
  };

  const updateSettings = async (next: AppSettings, msg?: string): Promise<void> => {
    setSettings(next);
    await saveSettings(next);
    if (msg) flash(msg);
  };

  const handleToggleStore = async (storeId: StoreId, enable: boolean): Promise<void> => {
    if (!enable) {
      if (!settings.simulationMode) {
        await removeStoreHostPermission(storeId).catch(() => undefined);
      }
      const next: AppSettings = {
        ...settings,
        stores: {
          ...settings.stores,
          [storeId]: { ...settings.stores[storeId], enabled: false },
        },
      };
      await updateSettings(next, `${STORE_CATALOG[storeId].displayName} disabled.`);
      setPermissionsMap((prev) => ({ ...prev, [storeId]: false }));
      return;
    }

    // Enabling a store always shows the risk notice first (FR-20, SRS §3.1).
    setPendingEnableStore(storeId);
  };

  const confirmEnableStore = async (): Promise<void> => {
    if (!pendingEnableStore) return;
    const storeId = pendingEnableStore;
    setPendingEnableStore(null);

    if (!settings.simulationMode) {
      const granted = await requestStoreHostPermission(storeId);
      if (!granted) {
        flash(
          `Site permission for ${STORE_CATALOG[storeId].displayName} was declined. Store stays off.`,
        );
        return;
      }
      setPermissionsMap((prev) => ({ ...prev, [storeId]: true }));
    }

    const next: AppSettings = {
      ...settings,
      stores: {
        ...settings.stores,
        [storeId]: {
          ...settings.stores[storeId],
          enabled: true,
          riskAcceptedAt: Date.now(),
          mode: settings.simulationMode ? 'simulated' : 'live',
        },
      },
    };
    await updateSettings(next, `${STORE_CATALOG[storeId].displayName} enabled.`);
  };

  const handleEnableAllStores = async (): Promise<void> => {
    setEnablingAll(true);
    try {
      const granted = await requestMultipleStorePermissions(ALL_STORE_IDS);
      if (!granted) {
        flash('Permission was declined. You can try again anytime.');
        return;
      }
      const now = Date.now();
      const nextStores = { ...settings.stores };
      const nextPerms: Partial<Record<StoreId, boolean>> = {};
      for (const id of ALL_STORE_IDS) {
        nextStores[id] = {
          ...nextStores[id],
          enabled: true,
          mode: 'live',
          riskAcceptedAt: now,
        };
        nextPerms[id] = true;
      }
      setPermissionsMap(nextPerms);
      await updateSettings(
        {
          ...settings,
          simulationMode: false,
          onboardingCompleted: true,
          stores: nextStores,
        },
        'All 6 grocery apps enabled in one click.',
      );
    } finally {
      setEnablingAll(false);
    }
  };

  const handleSaveAddress = async (addr: Address): Promise<void> => {
    const next = [addr, ...addresses.filter((a) => a.id !== addr.id)];
    await saveAddresses(next);
    setAddresses(next);
    setEditingAddress(undefined);
    flash(`Saved address "${addr.label}".`);
  };

  const handleDeleteAddress = async (id: string): Promise<void> => {
    const next = addresses.filter((a) => a.id !== id);
    await saveAddresses(next);
    setAddresses(next);
    flash('Address deleted.');
  };

  const handleDeleteList = async (id: string): Promise<void> => {
    await deleteSavedList(id);
    setSavedLists((prev) => prev.filter((l) => l.id !== id));
    flash('Saved list deleted.');
  };

  const handleClearHistory = async (): Promise<void> => {
    await clearRunHistory();
    setHistory([]);
    flash('Comparison history cleared.');
  };

  const handleClearAllData = async (): Promise<void> => {
    await sendExtensionMessage({ type: 'CLEAR_ALL_DATA' });
    setConfirmClearOpen(false);
    await loadAll();
    flash('All local extension data has been deleted.');
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-slate-900">
      <header className="ps-glass-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-xs">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="ps-heading text-lg font-bold text-slate-900">
                PriceScout Options
              </h1>
              <p className="text-xs text-slate-600">
                All data stays locally in your browser. Zero backend, zero analytics, zero
                cookie permissions.
              </p>
            </div>
          </div>
          {statusMessage && (
            <div
              role="status"
              className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-900"
            >
              {statusMessage}
            </div>
          )}
        </div>
      </header>

      <div className="mx-auto flex max-w-4xl flex-col gap-5 px-5 py-6">
        {/* Operating Mode */}
        <section className="ps-surface rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">Mode</h2>
          <label className="mt-3 flex items-start gap-3">
            <input
              type="checkbox"
              checked={settings.simulationMode}
              onChange={(e) =>
                void updateSettings(
                  { ...settings, simulationMode: e.target.checked },
                  e.target.checked
                    ? 'Simulation mode enabled (no live stores contacted).'
                    : 'Simulation mode disabled — live stores remain link-only until Phase 0 completes.',
                )
              }
              className="mt-0.5 h-4 w-4 accent-emerald-700"
            />
            <span className="text-xs text-slate-700">
              <strong className="text-slate-900">Simulation Mode (Phase 1)</strong>
              <br />
              Uses local realistic grocery fixtures and simulated store adapters so you can
              test matching, pricing, SRS Cases A &amp; B, and verification flows without
              touching live store accounts.
            </span>
          </label>
        </section>

        {/* Stores (FR-20, FR-21) */}
        <section className="ps-surface rounded-2xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Grocery Apps</h2>
              <p className="mt-1 text-xs text-slate-600">
                Save time by turning on all apps in one click — your browser asks permission
                once. Your saved setup, addresses, and lists stay saved in this browser;
                refreshing or clearing website cache/cookies will not erase them.
              </p>
            </div>
            <button
              type="button"
              disabled={enablingAll}
              onClick={() => void handleEnableAllStores()}
              className="ps-press shrink-0 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {enablingAll ? 'Enabling…' : 'Enable all apps (1 click)'}
            </button>
          </div>
          <ul className="mt-4 divide-y divide-slate-100">
            {ALL_STORE_IDS.map((storeId) => {
              const meta = STORE_CATALOG[storeId];
              const st = settings.stores[storeId];
              const membership = STORE_MEMBERSHIPS[storeId];
              const hasPerm = Boolean(permissionsMap[storeId]);

              return (
                <li
                  key={storeId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StoreBadge storeId={storeId} />
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        {settings.simulationMode
                          ? 'Sample'
                          : st.mode === 'live'
                            ? 'Auto-check'
                            : 'Open app only'}
                      </span>
                      {!settings.simulationMode && hasPerm && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                          Permission granted
                        </span>
                      )}
                      {membership && st.hasMembership && (
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-800">
                          {membership.label}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {FRIENDLY_STORE_NOTES[storeId]}
                    </p>
                    {membership && (
                      <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(st.hasMembership)}
                          onChange={(e) => {
                            const next: AppSettings = {
                              ...settings,
                              stores: {
                                ...settings.stores,
                                [storeId]: {
                                  ...settings.stores[storeId],
                                  hasMembership: e.target.checked,
                                },
                              },
                            };
                            void updateSettings(
                              next,
                              `${membership.label} ${e.target.checked ? 'enabled' : 'disabled'}.`,
                            );
                          }}
                          className="h-3.5 w-3.5 accent-violet-700"
                        />
                        I have {membership.label} (used only when store shows member pricing)
                      </label>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    {!settings.simulationMode && st.enabled && (
                      <select
                        aria-label={`Mode for ${meta.displayName}`}
                        value={st.mode === 'live' ? 'live' : 'link_only'}
                        onChange={(e) => {
                          const nextMode = e.target.value as 'live' | 'link_only';
                          void updateSettings(
                            {
                              ...settings,
                              stores: {
                                ...settings.stores,
                                [storeId]: { ...settings.stores[storeId], mode: nextMode },
                              },
                            },
                            `${meta.displayName} set to ${nextMode === 'live' ? 'Live' : 'Link only'}.`,
                          );
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800"
                      >
                        <option value="live">Auto-check prices</option>
                        <option value="link_only">Open app only</option>
                      </select>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={st.enabled}
                        onChange={(e) => void handleToggleStore(storeId, e.target.checked)}
                        className="h-4 w-4 accent-emerald-700"
                      />
                      {st.enabled ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Addresses (FR-01, FR-02) */}
        <section className="ps-surface rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Saved Addresses</h2>
            <button
              type="button"
              onClick={() => setEditingAddress(null)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Add address
            </button>
          </div>
          {addresses.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No saved addresses yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {addresses.map((addr) => (
                <li key={addr.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      {addr.label} · {addr.pinCode}
                    </p>
                    <p className="truncate text-[11px] text-slate-600">{addr.text}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingAddress(addr)}
                      aria-label={`Edit ${addr.label}`}
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAddress(addr.id)}
                      aria-label={`Delete ${addr.label}`}
                      className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Comparison Defaults (P4, P5) */}
        <section className="ps-surface rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">Comparison Defaults</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              Maximum stores in a split plan (P4)
              <select
                value={settings.maxStores}
                onChange={(e) =>
                  void updateSettings(
                    {
                      ...settings,
                      maxStores: Number(e.target.value) as 1 | 2 | 3,
                    },
                    'Updated max stores default.',
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value={1}>1 store (no splitting)</option>
                <option value={2}>Up to 2 stores (recommended)</option>
                <option value={3}>Up to 3 stores (max 12 items)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              “Best plan” price tolerance over cheapest (P5)
              <input
                type="number"
                min={0}
                max={200}
                step={5}
                value={Math.round(settings.bestTolerancePaise / 100)}
                onChange={(e) =>
                  void updateSettings(
                    {
                      ...settings,
                      bestTolerancePaise: Math.max(0, Number(e.target.value) || 0) * 100,
                    },
                    'Updated Best plan price tolerance.',
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
            </label>
          </div>
        </section>

        {/* Optional AI Key (F12, NFR-09) */}
        <section className="ps-surface rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Optional AI Matching Key (Could-have · F12)
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            PriceScout works completely without AI. When set, a &ldquo;Suggest (AI)&rdquo;
            button appears on Similar items in Matches. Stored locally only; sends product
            names only — never prices, fees, or addresses (NFR-09).
          </p>
          <input
            type="password"
            value={settings.optionalAiKey ?? ''}
            onChange={(e) =>
              void updateSettings({
                ...settings,
                optionalAiKey: e.target.value.trim() || undefined,
              })
            }
            placeholder="Optional API key (leave blank to keep rule-based matching only)"
            className="mt-3 w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </section>

        {/* Saved Lists & History */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="ps-surface rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-slate-900">Saved Lists</h2>
            {savedLists.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No saved lists yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100">
                {savedLists.map((list) => (
                  <li key={list.id} className="flex items-center justify-between py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{list.name}</p>
                      <p className="ps-tabular text-[11px] text-slate-500">
                        {formatCount(list.items.length, 'item')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteList(list.id)}
                      aria-label={`Delete list ${list.name}`}
                      className="ps-press shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="ps-surface rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Recent Comparisons</h2>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearHistory()}
                  className="ps-press rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-rose-700"
                >
                  Clear
                </button>
              )}
            </div>
            {history.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No local history yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100">
                {history.slice(0, 8).map((entry) => (
                  <li key={entry.runId} className="py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-slate-900">
                        {entry.addressLabel} ({entry.pinCode})
                      </span>
                      <span className="ps-tabular shrink-0 font-semibold text-emerald-800">
                        {entry.cheapestTotalPaise !== null
                          ? formatINR(entry.cheapestTotalPaise)
                          : '—'}
                      </span>
                    </div>
                    <p className="ps-tabular truncate text-[11px] text-slate-500">
                      {entry.bestSummary} · {formatCount(entry.itemCount, 'item')}
                      {entry.simulationMode ? ' · Sim' : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Diagnostics log (NFR-16) */}
        <section className="ps-surface rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Local Diagnostics Log (no personal data)
          </h2>
          {logs.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No diagnostic entries recorded yet.</p>
          ) : (
            <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
              {logs.slice(0, 40).map((entry, idx) => (
                <div key={`${entry.timestamp}-${idx}`} className="py-0.5">
                  <span className="text-slate-400">
                    {new Date(entry.timestamp).toLocaleTimeString('en-IN')}
                  </span>{' '}
                  {entry.storeId ? `[${entry.storeId}]` : '[run]'} ({entry.step}){' '}
                  <span
                    className={
                      entry.level === 'error'
                        ? 'text-rose-700'
                        : entry.level === 'warn'
                          ? 'text-amber-800'
                          : 'text-slate-800'
                    }
                  >
                    {entry.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Delete all extension data (FR-65) */}
        <section className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-5">
          <h2 className="text-sm font-semibold text-rose-900">Delete all data</h2>
          <p className="mt-1 text-xs text-rose-800">
            Removes all saved addresses, lists, remembered product choices, settings,
            comparison history, and diagnostic logs from this browser.
          </p>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="mt-3 rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
          >
            Delete all PriceScout data
          </button>
        </section>
      </div>

      {/* Store risk consent dialog (FR-20, SRS §3.1) */}
      {pendingEnableStore && (
        <div
          className="ps-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="risk-modal-title"
        >
          <div className="ps-modal-panel w-full max-w-md rounded-2xl bg-white p-5">
            <div className="flex items-center gap-2 text-amber-800">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <h3 id="risk-modal-title" className="text-sm font-semibold text-slate-900">
                Enable {STORE_CATALOG[pendingEnableStore].displayName}?
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              Automated reading of store websites is <strong>not authorised</strong> by most
              stores’ terms of service and could affect your account. PriceScout makes one
              polite request at a time, never bypasses CAPTCHAs, never reads
              passwords/OTPs/cookies, and never places orders.
            </p>
            {!settings.simulationMode && (
              <p className="mt-2 text-[11px] text-slate-600">
                Next step: Chrome/Edge will ask permission only for{' '}
                <code>{STORE_CATALOG[pendingEnableStore].hostPatterns.join(', ')}</code>.
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingEnableStore(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmEnableStore()}
                className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                I understand, enable
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm delete all data modal (FR-65) */}
      {confirmClearOpen && (
        <div
          className="ps-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-modal-title"
        >
          <div className="ps-modal-panel w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 id="clear-modal-title" className="text-sm font-semibold text-slate-900">
              Delete all local PriceScout data?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              This action cannot be undone. All addresses, saved lists, remembered product
              matches, history, and logs will be cleared immediately.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleClearAllData()}
                className="rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                Yes, delete everything
              </button>
            </div>
          </div>
        </div>
      )}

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
