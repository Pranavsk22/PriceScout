import { CheckCircle2, Info, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  ALL_STORE_IDS,
  formatINR,
  formatPackSize,
  formatTotalQuantity,
  getEffectiveUnitPricePaise,
  makeChoiceKey,
  summarizeStoreQuantity,
  type MatchEvaluation,
  type RequestedItem,
  type RunState,
  type StoreId,
} from '@/core';
import { StoreBadge } from '../components/StoreBadge';

interface MatchesViewProps {
  run: RunState | null;
  evaluationsByItemAndStore: Record<string, Partial<Record<StoreId, MatchEvaluation[]>>>;
  selectedOverrides: Record<string, string>;
  aiEnabled?: boolean;
  onAskAiSuggestion?: (
    item: RequestedItem,
    storeId: StoreId,
    evals: MatchEvaluation[],
  ) => Promise<{ bestIndex: number; reason: string } | null>;
  onSelectProduct: (
    item: RequestedItem,
    storeId: StoreId,
    evaluation: MatchEvaluation,
    remember: boolean,
  ) => void;
  onGoToResults: () => void;
}

const MATCH_BADGE_CLASS = {
  exact: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  similar: 'bg-amber-50 text-amber-900 border-amber-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
} as const;

export function MatchesView({
  run,
  evaluationsByItemAndStore,
  selectedOverrides,
  aiEnabled = false,
  onAskAiSuggestion,
  onSelectProduct,
  onGoToResults,
}: MatchesViewProps) {
  const [aiNotes, setAiNotes] = useState<
    Record<string, { bestIndex: number; reason: string }>
  >({});
  const [aiLoadingKey, setAiLoadingKey] = useState<string | null>(null);
  if (!run) {
    return (
      <div className="ps-view-enter ps-surface rounded-2xl border-dashed p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">No matches to review yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Run a comparison first to inspect and confirm product matches.
        </p>
      </div>
    );
  }

  return (
    <div className="ps-view-enter flex flex-col gap-3">
      <div className="ps-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5">
        <div className="flex min-w-0 flex-1 items-start gap-2 text-xs leading-relaxed text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            Exact matches are auto-selected. Confirm any <strong>Similar</strong> item only if
            you accept the difference. Choices are remembered per store.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToResults}
          className="ps-press shrink-0 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-white hover:bg-emerald-800"
        >
          View plans
        </button>
      </div>

      {run.items.map((item) => {
        const byStore = evaluationsByItemAndStore[item.id] ?? {};
        const reqPack = formatPackSize(item.packSize, item.unit);
        const reqTotal =
          item.quantity > 1
            ? formatTotalQuantity(item.packSize, item.unit, item.quantity)
            : null;
        const subMeta = [
          item.brand,
          item.variant,
          item.allowOtherBrands ? 'Other brands OK' : undefined,
          item.allowOtherPackSizes ? 'Other sizes OK' : undefined,
        ]
          .filter(Boolean)
          .join(' · ');

        return (
          <section key={item.id} className="ps-stagger-item ps-surface rounded-2xl p-4">
            <div className="mb-3 border-b border-slate-100 pb-2">
              <h3 className="ps-heading ps-wrap-anywhere text-sm font-semibold text-slate-900">
                {item.name}
                {reqPack ? ` · ${reqPack}` : ''}
                <span className="ps-tabular font-normal text-slate-500">
                  {' '}
                  · Qty {item.quantity}
                  {reqTotal ? ` (${reqTotal} total)` : ''}
                </span>
              </h3>
              {subMeta && <p className="mt-0.5 text-[11px] text-slate-500">{subMeta}</p>}
            </div>

            <div className="flex flex-col gap-3">
              {ALL_STORE_IDS.filter((id) => run.stores[id].status === 'done').map(
                (storeId) => {
                  const evals = byStore[storeId] ?? [];
                  const overrideKey = `${item.id}::${storeId}`;
                  const chosenProductId = selectedOverrides[overrideKey];

                  if (evals.length === 0) {
                    return (
                      <div
                        key={storeId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                      >
                        <StoreBadge storeId={storeId} />
                        <span className="shrink-0 whitespace-nowrap text-slate-500">
                          No candidates found
                        </span>
                      </div>
                    );
                  }

                  const topCandidates = evals.slice(0, 3);
                  const qtySummary = summarizeStoreQuantity(item, evals, chosenProductId);
                  const aiKey = `${item.id}::${storeId}`;
                  const aiNote = aiNotes[aiKey];
                  const showAiBtn =
                    aiEnabled &&
                    Boolean(onAskAiSuggestion) &&
                    topCandidates.some((e) => e.label !== 'exact');

                  const qtyBannerClass =
                    qtySummary.matchingCount === 0
                      ? 'border-rose-200/80 bg-rose-50/70 text-rose-800'
                      : qtySummary.hasExactPackAvailable && !qtySummary.hasShortStock
                        ? 'border-emerald-200/80 bg-emerald-50/60 text-emerald-900'
                        : 'border-amber-200/80 bg-amber-50/80 text-amber-950';

                  return (
                    <div key={storeId} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StoreBadge storeId={storeId} />
                        {showAiBtn && onAskAiSuggestion && (
                          <button
                            type="button"
                            disabled={aiLoadingKey === aiKey}
                            onClick={() => {
                              setAiLoadingKey(aiKey);
                              void onAskAiSuggestion(item, storeId, topCandidates)
                                .then((res) => {
                                  if (res) {
                                    setAiNotes((prev) => ({ ...prev, [aiKey]: res }));
                                  }
                                })
                                .finally(() => setAiLoadingKey(null));
                            }}
                            className="ps-press inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            {aiLoadingKey === aiKey ? 'Checking…' : 'Suggest (AI)'}
                          </button>
                        )}
                      </div>
                      {qtySummary.statusMessage && (
                        <p
                          className={`ps-tabular rounded-lg border px-2.5 py-1 text-[10px] font-medium ${qtyBannerClass}`}
                        >
                          {qtySummary.statusMessage}
                        </p>
                      )}
                      {aiNote && (
                        <p className="rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-[10px] text-violet-900">
                          <strong>AI suggestion (names only):</strong>{' '}
                          {aiNote.bestIndex >= 0 && topCandidates[aiNote.bestIndex]
                            ? `${topCandidates[aiNote.bestIndex]!.listing.title} — ${aiNote.reason}`
                            : aiNote.reason}
                        </p>
                      )}
                      <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
                        {topCandidates.map((ev) => {
                          const effectivePaise = getEffectiveUnitPricePaise(ev.listing);
                          const pack = formatPackSize(ev.listing.packSize, ev.listing.unit);
                          const totalDelivered =
                            item.quantity > 1
                              ? formatTotalQuantity(
                                  ev.listing.packSize,
                                  ev.listing.unit,
                                  item.quantity,
                                )
                              : null;
                          const metaParts = [
                            pack ?? 'Size unknown',
                            totalDelivered
                              ? `${item.quantity}× = ${totalDelivered}`
                              : undefined,
                            ev.unitPriceLabel ?? undefined,
                            ev.listing.availability !== 'available'
                              ? ev.listing.availability.replace(/_/g, ' ')
                              : undefined,
                          ].filter(Boolean);
                          const isSelected =
                            chosenProductId === ev.listing.productId ||
                            (!chosenProductId &&
                              ev === evals[0] &&
                              ev.label === 'exact' &&
                              ev.listing.availability === 'available');

                          return (
                            <div
                              key={`${makeChoiceKey(item)}-${storeId}-${ev.listing.productId}`}
                              className={`rounded-xl border p-3 text-xs ${
                                isSelected
                                  ? 'border-emerald-400 bg-emerald-50/45 shadow-2xs'
                                  : 'border-slate-200/80 bg-[#FBFBFD]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="ps-wrap-anywhere line-clamp-2 font-semibold text-slate-900"
                                    title={ev.listing.title}
                                  >
                                    {ev.listing.title}
                                  </p>
                                  <p className="ps-tabular mt-0.5 text-[11px] text-slate-500">
                                    {metaParts.join(' · ')}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="ps-tabular text-sm font-bold text-slate-900">
                                    {formatINR(effectivePaise)}
                                  </p>
                                  {ev.listing.mrpPaise > effectivePaise && (
                                    <p className="ps-tabular text-[10px] text-slate-400 line-through">
                                      {formatINR(ev.listing.mrpPaise)}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap capitalize ${MATCH_BADGE_CLASS[ev.label]}`}
                                  >
                                    {ev.label}
                                  </span>
                                  {ev.fromRememberedChoice && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-sky-800">
                                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                      Remembered
                                    </span>
                                  )}
                                  {ev.reasons.map((r) => (
                                    <span
                                      key={r}
                                      className="ps-wrap-anywhere text-[10px] text-slate-500"
                                    >
                                      {r}
                                    </span>
                                  ))}
                                </div>

                                {ev.listing.availability === 'available' && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectProduct(item, storeId, ev, true)}
                                    className={`ps-press shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap ${
                                      isSelected
                                        ? 'border-emerald-700 bg-emerald-700 text-white'
                                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                    }`}
                                  >
                                    {isSelected ? 'Selected' : 'Use & remember'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                },
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
