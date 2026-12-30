import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  formatINR,
  formatPackSize,
  formatTotalQuantity,
  getEffectiveUnitPricePaise,
  summarizeStoreQuantity,
  type MatchEvaluation,
  type RunState,
  type StoreId,
} from '@/core';

interface MatrixViewProps {
  run: RunState | null;
  evaluationsByItemAndStore: Record<string, Partial<Record<StoreId, MatchEvaluation[]>>>;
  selectedOverrides?: Record<string, string>;
}

const SHORT_STORE_LABELS: Readonly<Record<StoreId, string>> = {
  zepto: 'Zepto',
  blinkit: 'Blinkit',
  instamart: 'Instamart',
  bigbasket: 'BigBasket',
  amazon: 'Amazon',
  flipkart: 'Flipkart',
};

function formatMatrixStatus(status: string): string {
  if (status === 'not_serviceable') return 'No delivery';
  if (status === 'link_only') return 'Link only';
  return status.replace(/_/g, ' ');
}

export function MatrixView({
  run,
  evaluationsByItemAndStore,
  selectedOverrides = {},
}: MatrixViewProps) {
  if (!run) {
    return (
      <div className="ps-view-enter ps-surface rounded-2xl border-dashed p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">No matrix data yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Run a comparison to see every item side by side across stores.
        </p>
      </div>
    );
  }

  const activeStores = ALL_STORE_IDS.filter((id) => run.stores[id].status !== 'cancelled');

  return (
    <section className="ps-view-enter ps-surface overflow-hidden rounded-2xl">
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead>
            <tr className="bg-slate-50/90 text-slate-700">
              <th className="sticky left-0 z-10 min-w-[125px] border-b border-r border-slate-200/80 bg-slate-50/95 px-2.5 py-2 text-[11px] font-semibold">
                Item
              </th>
              {activeStores.map((storeId) => (
                <th
                  key={storeId}
                  title={STORE_CATALOG[storeId].displayName}
                  className="border-b border-slate-200/80 px-2 py-2 text-center text-[11px] font-semibold whitespace-nowrap"
                >
                  {SHORT_STORE_LABELS[storeId]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {run.items.map((item) => {
              const reqPack = formatPackSize(item.packSize, item.unit);
              const reqTotal =
                item.quantity > 1
                  ? formatTotalQuantity(item.packSize, item.unit, item.quantity)
                  : null;
              return (
                <tr key={item.id}>
                  <td className="sticky left-0 z-10 border-r border-slate-200/80 bg-white px-2.5 py-2 align-top font-medium text-slate-900">
                    <div
                      className="ps-wrap-anywhere line-clamp-2 max-w-[180px]"
                      title={item.name}
                    >
                      {item.name}
                    </div>
                    <div className="ps-tabular mt-0.5 text-[10px] font-normal text-slate-500">
                      {reqPack
                        ? item.quantity > 1 && reqTotal
                          ? `${reqPack} × ${item.quantity} (${reqTotal})`
                          : `${reqPack} · Qty ${item.quantity}`
                        : `Qty ${item.quantity}`}
                    </div>
                  </td>
                  {activeStores.map((storeId) => {
                    const storeStatus = run.stores[storeId].status;
                    if (storeStatus !== 'done') {
                      return (
                        <td
                          key={storeId}
                          className={`px-2 py-2 text-center align-top text-[11px] ${
                            storeStatus === 'not_serviceable'
                              ? 'font-medium text-slate-500'
                              : 'text-slate-400'
                          }`}
                          title={run.stores[storeId].errorMessage}
                        >
                          <span className="whitespace-nowrap">
                            {formatMatrixStatus(storeStatus)}
                          </span>
                        </td>
                      );
                    }

                    const result = run.results.find(
                      (r) => r.itemId === item.id && r.storeId === storeId,
                    );
                    const evals = evaluationsByItemAndStore[item.id]?.[storeId] ?? [];
                    const qtySummary = summarizeStoreQuantity(
                      item,
                      evals,
                      selectedOverrides[`${item.id}::${storeId}`],
                    );

                    if (!result || result.availability === 'not_found') {
                      return (
                        <td
                          key={storeId}
                          className="px-2 py-2 text-center align-top text-[11px] text-slate-400"
                        >
                          Not found
                        </td>
                      );
                    }

                    if (result.availability !== 'available') {
                      return (
                        <td
                          key={storeId}
                          className={`px-2 py-2 text-center align-top text-[11px] font-medium ${
                            result.availability === 'not_serviceable'
                              ? 'text-slate-500'
                              : 'text-amber-800'
                          }`}
                          title={result.reason}
                        >
                          <span className="whitespace-nowrap">
                            {formatMatrixStatus(result.availability)}
                          </span>
                        </td>
                      );
                    }

                    if (qtySummary.matchingCount === 0 || !qtySummary.activeEval) {
                      return (
                        <td
                          key={storeId}
                          className="px-2 py-2 text-center align-top text-[11px] text-slate-400"
                          title={qtySummary.statusMessage ?? undefined}
                        >
                          <span className="whitespace-nowrap">No match</span>
                        </td>
                      );
                    }

                    const nearest = qtySummary.nearestPack;
                    const activeEval = nearest?.basePart.evaluation ?? qtySummary.activeEval;
                    const pricePaise = nearest
                      ? nearest.totalPaise
                      : getEffectiveUnitPricePaise(activeEval.listing);
                    const isExact = activeEval.label === 'exact' && !nearest;
                    const packLabel = nearest
                      ? nearest.remainderPart
                        ? `${nearest.basePart.packLabel} + ${nearest.remainderPart.packLabel}`
                        : nearest.basePart.quantity > 1
                          ? `${nearest.basePart.quantity}× ${nearest.basePart.packLabel}`
                          : nearest.basePart.packLabel
                      : (qtySummary.activePackLabel ?? 'Size ?');
                    const missingReqPack = Boolean(
                      qtySummary.requestedPackLabel && !qtySummary.hasExactPackAvailable,
                    );
                    const availSummary = nearest
                      ? nearest.missingRemainderLabel
                        ? `No ${nearest.missingRemainderLabel} extra`
                        : nearest.remainderPart
                          ? 'Matched via 2 packs'
                          : 'Nearest available'
                      : qtySummary.availablePackLabels.length > 0
                        ? `Avail: ${qtySummary.availablePackLabels.slice(0, 3).join(', ')}${qtySummary.availablePackLabels.length > 3 ? '…' : ''}`
                        : qtySummary.unavailablePackLabels.length > 0
                          ? `OOS: ${qtySummary.unavailablePackLabels.slice(0, 2).join(', ')}`
                          : '';
                    const tooltip = [
                      activeEval.listing.title,
                      qtySummary.statusMessage,
                      ...activeEval.reasons,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <td
                        key={storeId}
                        className={`px-2 py-2 text-center align-top ${
                          isExact && !qtySummary.hasShortStock
                            ? 'bg-emerald-50/45'
                            : 'bg-amber-50/45'
                        }`}
                        title={tooltip}
                      >
                        <div className="ps-tabular font-bold whitespace-nowrap text-slate-900">
                          {formatINR(pricePaise)}
                        </div>
                        <div className="ps-tabular mt-0.5 text-[10px] whitespace-nowrap text-slate-600">
                          {nearest
                            ? `${packLabel} (${nearest.deliveredTotalLabel})`
                            : item.quantity > 1 && qtySummary.activeTotalLabel
                              ? `${packLabel} (${qtySummary.activeTotalLabel})`
                              : `${packLabel} · ${isExact ? 'Exact' : activeEval.label}`}
                        </div>
                        {missingReqPack && (
                          <div className="mt-0.5 text-[9.5px] leading-tight font-medium text-amber-900">
                            No {qtySummary.requestedPackLabel}
                            {availSummary ? (
                              <span className="block font-normal text-amber-800">
                                {availSummary}
                              </span>
                            ) : null}
                          </div>
                        )}
                        {qtySummary.hasShortStock &&
                          activeEval.listing.stockLimit !== undefined && (
                            <div className="mt-0.5 text-[9.5px] font-medium text-amber-900">
                              Only {activeEval.listing.stockLimit}/{item.quantity} left
                            </div>
                          )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
