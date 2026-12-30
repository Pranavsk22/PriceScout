import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import {
  DEFAULT_STALE_AFTER_MS,
  STORE_CATALOG,
  arePackSizesEquivalent,
  formatINR,
  formatPackSize,
  formatTotalQuantity,
  type AppSettings,
  type BasketPlan,
  type OptimiserResult,
  type OrderPlan,
  type RunState,
  type StoreId,
} from '@/core';
import { StoreBadge } from '../components/StoreBadge';
import { formatAgeLabel, formatCount } from '../utils/format';

interface ResultsViewProps {
  run: RunState | null;
  settings: AppSettings;
  result: OptimiserResult | null;
  optimising: boolean;
  wide?: boolean;
  excludedStores: StoreId[];
  onToggleExcludeStore: (storeId: StoreId) => void;
  onChangeMaxStores: (max: 1 | 2 | 3) => void;
  onChangeToleranceRupees: (rupees: number) => void;
  onVerifyStoreCart: (order: OrderPlan, allowExistingCart: boolean) => Promise<void>;
  existingCartPrompt: { order: OrderPlan; count: number } | null;
  onDismissCartPrompt: () => void;
  onOpenStoreUrl: (url: string) => void;
  verifiedWinnerChangedMessage: string | null;
}

type PlanTab = 'best' | 'cheapest' | 'fastest';

function summarizePlan(plan: BasketPlan): string {
  return plan.orders
    .map(
      (order) =>
        `${formatCount(order.lines.length, 'item')} from ${STORE_CATALOG[order.storeId].displayName}`,
    )
    .join(' and ');
}

export function ResultsView({
  run,
  settings,
  result,
  optimising,
  wide = false,
  excludedStores,
  onToggleExcludeStore,
  onChangeMaxStores,
  onChangeToleranceRupees,
  onVerifyStoreCart,
  existingCartPrompt,
  onDismissCartPrompt,
  onOpenStoreUrl,
  verifiedWinnerChangedMessage,
}: ResultsViewProps) {
  const [selectedTab, setSelectedTab] = useState<PlanTab>('best');
  const [verifyingStore, setVerifyingStore] = useState<StoreId | null>(null);

  if (!run) {
    return (
      <div className="ps-view-enter ps-surface rounded-2xl border-dashed p-12 text-center">
        <span className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="ps-heading text-base font-bold text-slate-900">
          Find your lowest landed grocery total
        </p>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
          Add your delivery PIN or drop a map pin on the left, review your grocery items, and
          click Compare. PriceScout prices entire carts — offers and fees included — across up
          to 3 stores.
        </p>
      </div>
    );
  }

  if (run.status === 'running') {
    const inFlight = (Object.keys(run.stores) as StoreId[]).filter((id) => {
      const s = run.stores[id].status;
      return (
        s === 'pending' ||
        s === 'checking_session' ||
        s === 'checking_address' ||
        s === 'searching'
      );
    });
    return (
      <div className="ps-view-enter ps-surface-featured rounded-2xl p-8 text-center">
        <p className="ps-heading text-sm font-bold text-slate-900">Comparing live stores…</p>
        <p className="ps-tabular mt-1.5 text-xs text-slate-600">
          Still checking{' '}
          {inFlight
            .map(
              (id) =>
                `${STORE_CATALOG[id].displayName} (${run.stores[id].completedItems}/${run.stores[id].totalItems})`,
            )
            .join(', ') || 'stores'}
          . Plans will appear here automatically once finished so you never compare half a
          basket.
        </p>
      </div>
    );
  }

  const age = formatAgeLabel(run.finishedAt ?? run.updatedAt, DEFAULT_STALE_AFTER_MS);
  const doneStores = (Object.keys(run.stores) as StoreId[]).filter(
    (id) => run.stores[id].status === 'done',
  );

  const activePlan: BasketPlan | null =
    selectedTab === 'best'
      ? (result?.best ?? result?.cheapest ?? null)
      : selectedTab === 'cheapest'
        ? (result?.cheapest ?? null)
        : (result?.fastest ?? null);

  const handleVerifyClick = async (order: OrderPlan): Promise<void> => {
    setVerifyingStore(order.storeId);
    try {
      await onVerifyStoreCart(order, false);
    } finally {
      setVerifyingStore(null);
    }
  };

  return (
    <div className="ps-view-enter flex flex-col gap-3">
      {run.simulationMode && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-snug text-sky-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
          <p>
            <strong>Simulation Mode — sample prices only.</strong> These numbers are fake
            practice fixtures, not your live Zepto/Blinkit cart. To compare real prices, open{' '}
            <strong>Options</strong>, uncheck <strong>Simulation Mode</strong>, and enable live
            stores.
          </p>
        </div>
      )}

      {/* Freshness + Controls bar */}
      <section className="ps-surface flex flex-col gap-3 rounded-2xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="ps-tabular inline-flex items-center gap-1.5 text-slate-600">
            <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            {age.label} · {run.simulationMode ? 'Simulated website prices' : 'Website prices'}
          </span>
          {age.isStale && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold whitespace-nowrap text-amber-900">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              Stale (&gt;10m)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:items-end">
          <div className="flex flex-col gap-1">
            <span className="ps-micro-label text-[10px] font-semibold uppercase text-slate-500">
              Max stores
            </span>
            <div className="grid w-full grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-flex sm:w-auto">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChangeMaxStores(n)}
                  className={`ps-press ps-tabular min-w-8 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    settings.maxStores === n
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="ps-micro-label text-[10px] font-semibold uppercase text-slate-500">
              Best tolerance
            </span>
            <select
              value={Math.round(settings.bestTolerancePaise / 100)}
              onChange={(e) => onChangeToleranceRupees(Number(e.target.value))}
              className="ps-tabular rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900"
            >
              {[0, 10, 20, 30, 50].map((r) => (
                <option key={r} value={r}>
                  Within ₹{r}
                </option>
              ))}
            </select>
          </label>

          {doneStores.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              {doneStores.map((storeId) => {
                const excluded = excludedStores.includes(storeId);
                return (
                  <button
                    key={storeId}
                    type="button"
                    onClick={() => onToggleExcludeStore(storeId)}
                    className={`ps-press shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                      excluded
                        ? 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    {STORE_CATALOG[storeId].displayName}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {verifiedWinnerChangedMessage && (
        <div
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs leading-relaxed text-amber-950"
        >
          <strong>Verified total updated:</strong> {verifiedWinnerChangedMessage}
        </div>
      )}

      {optimising ? (
        <div className="ps-surface rounded-2xl p-10 text-center text-xs font-medium text-slate-600">
          Optimising split baskets…
        </div>
      ) : !result || !result.cheapest ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs leading-relaxed text-amber-950">
          No orderable offers matched the enabled stores. Check <strong>Matches</strong> or{' '}
          <strong>Item Matrix</strong> to see stock, pack-size, or store status reasons.
        </div>
      ) : (
        <>
          {/* Plan selector cards: Best / Cheapest / Fastest */}
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                {
                  key: 'best' as const,
                  label: 'Best',
                  icon: Sparkles,
                  plan: result.best,
                  fallback: 'ETA unknown',
                },
                {
                  key: 'cheapest' as const,
                  label: 'Cheapest',
                  icon: Wallet,
                  plan: result.cheapest,
                  fallback: 'None',
                },
                {
                  key: 'fastest' as const,
                  label: 'Fastest',
                  icon: Zap,
                  plan: result.fastest,
                  fallback: 'ETA unknown',
                },
              ] as const
            ).map(({ key, label, icon: Icon, plan, fallback }) => {
              const isActive = selectedTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedTab(key)}
                  disabled={!plan}
                  className={`ps-press ps-hover-card flex min-w-0 flex-col items-start rounded-2xl p-3 text-left disabled:opacity-50 ${
                    isActive ? 'ps-surface-featured' : 'ps-surface'
                  }`}
                >
                  <span className="ps-micro-label inline-flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                    <Icon className="h-3 w-3 shrink-0 text-emerald-700" aria-hidden="true" />
                    {label}
                  </span>
                  <span className="ps-display-price mt-1.5 text-lg font-bold text-slate-900 sm:text-xl">
                    {plan ? formatINR(plan.totalPaise) : '—'}
                  </span>
                  <span className="ps-tabular mt-0.5 truncate text-[11px] text-slate-500">
                    {plan
                      ? plan.etaMinutes !== null
                        ? `${plan.etaMinutes} min · ${formatCount(plan.orders.length, 'app')}`
                        : 'ETA unknown'
                      : fallback}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Hero winning recommendation */}
          {activePlan && (
            <section className="ps-surface-featured rounded-2xl p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="ps-micro-label text-[10px] font-bold uppercase text-emerald-800">
                      Recommended {selectedTab} plan
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                        run.simulationMode
                          ? 'bg-sky-100 text-sky-900'
                          : activePlan.isVerified
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-900/6 text-slate-700'
                      }`}
                    >
                      {run.simulationMode
                        ? activePlan.isVerified
                          ? 'Simulated · Verified'
                          : 'Simulated · Estimated'
                        : activePlan.isVerified
                          ? 'Verified'
                          : 'Estimated'}
                    </span>
                    {result.bestSingleStore &&
                      activePlan.orders.length > 1 &&
                      result.bestSingleStore.totalPaise > activePlan.totalPaise && (
                        <span className="ps-tabular shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-emerald-900">
                          Save{' '}
                          {formatINR(
                            result.bestSingleStore.totalPaise - activePlan.totalPaise,
                          )}
                        </span>
                      )}
                  </div>

                  <p className="ps-heading mt-1.5 text-sm font-semibold text-slate-900 sm:text-[15px]">
                    Order {summarizePlan(activePlan)}
                    {result.bestSingleStore && activePlan.orders.length === 1 && (
                      <span className="font-normal text-slate-600"> — single store wins</span>
                    )}
                  </p>
                  {result.bestSingleStore && activePlan.orders.length > 1 && (
                    <p className="ps-tabular mt-1 text-xs text-slate-600">
                      Beats{' '}
                      {STORE_CATALOG[result.bestSingleStore.orders[0]!.storeId].displayName}{' '}
                      alone at {formatINR(result.bestSingleStore.totalPaise)}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-left sm:text-right">
                  <p className="ps-display-price text-[32px] font-bold text-slate-900 sm:text-[36px]">
                    {formatINR(activePlan.totalPaise)}
                  </p>
                  <p className="ps-tabular mt-1 text-[11px] font-medium text-slate-600">
                    {activePlan.etaMinutes !== null
                      ? `All delivered in ~${activePlan.etaMinutes} min`
                      : 'Delivery ETA unknown'}
                  </p>
                </div>
              </div>

              {activePlan.missingItemIds.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <strong>
                    Covers {activePlan.coveredItemIds.length}/{result.totalItemsRequested}{' '}
                    items.
                  </strong>{' '}
                  Missing:{' '}
                  {activePlan.missingItemIds
                    .map((id) => run.items.find((i) => i.id === id)?.name ?? id)
                    .join(', ')}
                </div>
              )}

              <p className="ps-tabular mt-3 text-[11px] text-slate-500">
                Checked {formatCount(result.evaluatedPlanCount, 'combination')} in{' '}
                {result.durationMs} ms · Best-plan tolerance {formatINR(result.tolerancePaise)}
              </p>
            </section>
          )}

          {/* Detailed order breakdown per store */}
          <div
            className={wide ? 'grid grid-cols-1 gap-3 xl:grid-cols-2' : 'flex flex-col gap-3'}
          >
            {activePlan?.orders.map((order) => {
              const verifiedQuote = run.verifiedQuotes[order.storeId];
              return (
                <section
                  key={order.storeId}
                  className="ps-stagger-item ps-surface ps-hover-card flex flex-col rounded-2xl p-4"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <StoreBadge storeId={order.storeId} />
                    <div className="shrink-0 text-right">
                      <p className="ps-tabular text-base font-bold text-slate-900">
                        {formatINR(verifiedQuote?.totalPaise ?? order.orderTotalPaise)}
                      </p>
                      <p className="ps-tabular text-[11px] text-slate-500">
                        {order.etaLabel ? `ETA ${order.etaLabel}` : 'ETA unknown'} ·{' '}
                        {run.simulationMode
                          ? verifiedQuote
                            ? 'Simulated (verified)'
                            : 'Simulated'
                          : verifiedQuote
                            ? 'Verified'
                            : 'Estimated'}
                      </p>
                    </div>
                  </div>

                  <ul className="mt-3 flex flex-col gap-2">
                    {order.lines.map((line) => {
                      const reqItem = run.items.find((i) => i.id === line.itemId);
                      const packLabel = formatPackSize(
                        line.listing.packSize,
                        line.listing.unit,
                      );
                      const totalLabel =
                        line.quantity > 1
                          ? formatTotalQuantity(
                              line.listing.packSize,
                              line.listing.unit,
                              line.quantity,
                            )
                          : null;
                      const reqPackLabel = reqItem
                        ? formatPackSize(reqItem.packSize, reqItem.unit)
                        : null;
                      const reqTotalLabel =
                        reqItem && reqItem.quantity > 1
                          ? formatTotalQuantity(
                              reqItem.packSize,
                              reqItem.unit,
                              reqItem.quantity,
                            )
                          : null;
                      const packDiffers = Boolean(
                        reqItem?.packSize !== undefined &&
                        reqItem.unit !== undefined &&
                        !(
                          line.listing.packSize !== undefined &&
                          line.listing.unit !== undefined &&
                          arePackSizesEquivalent(
                            reqItem.packSize,
                            reqItem.unit,
                            line.listing.packSize,
                            line.listing.unit,
                          )
                        ),
                      );
                      return (
                        <li
                          key={line.itemId}
                          className="flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start gap-1.5">
                              <span
                                className="ps-wrap-anywhere line-clamp-2 font-medium text-slate-900"
                                title={line.listing.title}
                              >
                                <span className="ps-tabular text-slate-500">
                                  {line.quantity}×{' '}
                                </span>
                                {line.listing.title}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenStoreUrl(line.listing.productUrl)}
                                aria-label={`Open ${line.listing.title} on ${STORE_CATALOG[order.storeId].displayName}`}
                                className="ps-press mt-0.5 shrink-0 text-slate-400 hover:text-emerald-700"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            {(packLabel || totalLabel) && (
                              <span className="ps-tabular mt-0.5 block text-[11px] text-slate-500">
                                {packLabel ?? 'Size unknown'}
                                {totalLabel ? ` each · ${totalLabel} total` : ''}
                              </span>
                            )}
                            {packDiffers && reqPackLabel && (
                              <span className="ps-tabular mt-0.5 block text-[10.5px] font-medium text-amber-800">
                                {totalLabel && reqTotalLabel
                                  ? `Getting ${totalLabel} total (requested ${reqTotalLabel})`
                                  : `Pack ${packLabel ?? 'unknown'} (requested ${reqPackLabel})`}
                              </span>
                            )}
                            {line.appliedOfferLabel && (
                              <span className="ps-tabular mt-0.5 block text-[11px] font-medium text-emerald-700">
                                {line.appliedOfferLabel} (−{formatINR(line.discountPaise)})
                              </span>
                            )}
                          </div>
                          <span className="ps-tabular shrink-0 font-semibold text-slate-900">
                            {formatINR(line.lineTotalPaise)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>

                  {/* Fee breakdown (FR-42, FR-43, FR-54) */}
                  <dl className="ps-tabular mt-3 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-600">
                    <div className="flex justify-between gap-2">
                      <dt>Item subtotal</dt>
                      <dd>{formatINR(order.itemSubtotalPaise)}</dd>
                    </div>
                    {order.fees.appliedDiscounts.map((d) => (
                      <div
                        key={d.label}
                        className="flex justify-between gap-2 font-medium text-emerald-700"
                      >
                        <dt className="min-w-0 truncate">{d.label}</dt>
                        <dd className="shrink-0">−{formatINR(d.amountPaise)}</dd>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2">
                      <dt>Delivery fee</dt>
                      <dd>
                        {order.fees.deliveryFeePaise === 0
                          ? 'Free'
                          : formatINR(order.fees.deliveryFeePaise)}
                      </dd>
                    </div>
                    {order.fees.handlingFeePaise > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt>Handling fee</dt>
                        <dd>{formatINR(order.fees.handlingFeePaise)}</dd>
                      </div>
                    )}
                    {order.fees.platformFeePaise > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt>Platform fee</dt>
                        <dd>{formatINR(order.fees.platformFeePaise)}</dd>
                      </div>
                    )}
                    {order.fees.smallCartFeePaise > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt>Small-cart fee</dt>
                        <dd>{formatINR(order.fees.smallCartFeePaise)}</dd>
                      </div>
                    )}
                    {order.fees.surgeFeePaise > 0 && (
                      <div className="flex justify-between gap-2 text-amber-800">
                        <dt>Surge fee</dt>
                        <dd>{formatINR(order.fees.surgeFeePaise)}</dd>
                      </div>
                    )}
                  </dl>

                  {(order.notes.length > 0 || (verifiedQuote?.notes.length ?? 0) > 0) && (
                    <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                      {order.notes.map((n) => (
                        <li key={n} className="ps-wrap-anywhere">
                          {n}
                        </li>
                      ))}
                      {verifiedQuote?.notes.map((n) => (
                        <li key={n} className="ps-wrap-anywhere font-medium text-amber-900">
                          {n}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-auto flex items-center gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleVerifyClick(order)}
                      disabled={verifyingStore === order.storeId}
                      className="ps-press inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-3 py-2 text-xs font-semibold whitespace-nowrap text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      {verifiedQuote ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {verifyingStore === order.storeId
                        ? 'Verifying…'
                        : verifiedQuote
                          ? 'Re-verify total'
                          : 'Verify total'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenStoreUrl(STORE_CATALOG[order.storeId].baseUrl)}
                      className="ps-press inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold whitespace-nowrap text-slate-700 hover:bg-slate-50"
                    >
                      Open store
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}

      {/* Existing-cart warning modal (FR-62) */}
      {existingCartPrompt && (
        <div
          className="ps-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="existing-cart-title"
        >
          <div className="ps-modal-panel w-full max-w-sm rounded-2xl bg-white p-5">
            <h3
              id="existing-cart-title"
              className="ps-heading text-sm font-bold text-slate-900"
            >
              Existing items in {STORE_CATALOG[existingCartPrompt.order.storeId].displayName}{' '}
              cart
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Your cart already has{' '}
              <strong>{formatCount(existingCartPrompt.count, 'item')}</strong>. Existing items
              affect delivery fees, small-cart charges, and automatic discounts. Continue
              verifying anyway?
            </p>
            <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-800">
              PriceScout will never click checkout or pay.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onDismissCartPrompt}
                className="ps-press rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetOrder = existingCartPrompt.order;
                  onDismissCartPrompt();
                  void onVerifyStoreCart(targetOrder, true);
                }}
                className="ps-press rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Continue &amp; verify
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
