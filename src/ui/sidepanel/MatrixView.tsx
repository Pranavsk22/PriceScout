import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  formatINR,
  getEffectiveUnitPricePaise,
  type MatchEvaluation,
  type RunState,
  type StoreId,
} from '@/core';

interface MatrixViewProps {
  run: RunState | null;
  evaluationsByItemAndStore: Record<string, Partial<Record<StoreId, MatchEvaluation[]>>>;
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

export function MatrixView({ run, evaluationsByItemAndStore }: MatrixViewProps) {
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
            {run.items.map((item) => (
              <tr key={item.id}>
                <td className="sticky left-0 z-10 border-r border-slate-200/80 bg-white px-2.5 py-2 align-top font-medium text-slate-900">
                  <div
                    className="ps-wrap-anywhere line-clamp-2 max-w-[180px]"
                    title={item.name}
                  >
                    {item.name}
                  </div>
                  <div className="ps-tabular mt-0.5 text-[10px] font-normal text-slate-500">
                    Qty {item.quantity}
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
                  const topEval = evaluationsByItemAndStore[item.id]?.[storeId]?.[0];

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

                  const pricePaise = topEval ? getEffectiveUnitPricePaise(topEval.listing) : 0;
                  const isExact = topEval?.label === 'exact';

                  return (
                    <td
                      key={storeId}
                      className={`px-2 py-2 text-center align-top ${
                        isExact ? 'bg-emerald-50/45' : 'bg-amber-50/45'
                      }`}
                      title={topEval?.reasons.join(' · ') || topEval?.listing.title}
                    >
                      <div className="ps-tabular font-bold whitespace-nowrap text-slate-900">
                        {formatINR(pricePaise)}
                      </div>
                      <div className="mt-0.5 text-[10px] whitespace-nowrap text-slate-500 capitalize">
                        {isExact ? 'Exact' : (topEval?.label ?? 'check')}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
