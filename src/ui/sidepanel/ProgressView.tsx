import { AlertTriangle, ExternalLink, RotateCw, Square } from 'lucide-react';
import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  type BasketCadenceInsight,
  type RunState,
  type StoreId,
} from '@/core';
import { StoreBadge, StoreStatusChip } from '../components/StoreBadge';
import { formatCount } from '../utils/format';

interface ProgressViewProps {
  run: RunState | null;
  basketCadence?: BasketCadenceInsight | null;
  wide?: boolean;
  onCancel: () => void;
  onRetryStore: (storeId: StoreId, confirmLocationMatches?: boolean) => void;
  onOpenStoreUrl: (url: string) => void;
  onGoToMatches: () => void;
  onGoToResults: () => void;
}

export function ProgressView({
  run,
  basketCadence = null,
  wide = false,
  onCancel,
  onRetryStore,
  onOpenStoreUrl,
  onGoToMatches,
  onGoToResults,
}: ProgressViewProps) {
  if (!run) {
    return (
      <div className="ps-view-enter ps-surface rounded-2xl border-dashed p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">Ready to compare</p>
        <p className="mt-1 text-xs text-slate-500">
          Confirm your delivery area, check your grocery items, and click Compare.
        </p>
      </div>
    );
  }

  const isRunning = run.status === 'running';

  return (
    <div className="ps-view-enter flex flex-col gap-3">
      {/* Run summary banner */}
      <section
        className={`rounded-2xl border p-4 ${
          run.status === 'incomplete'
            ? 'border-amber-300 bg-amber-50/90'
            : run.status === 'running'
              ? 'ps-surface-featured'
              : 'ps-surface'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="ps-heading text-sm font-bold text-slate-900">
              {run.status === 'running' && 'Checking enabled stores…'}
              {run.status === 'completed' && 'Comparison complete'}
              {run.status === 'cancelled' && 'Comparison cancelled'}
              {run.status === 'incomplete' && 'Previous run incomplete'}
              {run.status === 'failed' && 'Comparison failed'}
            </h2>
            <p className="ps-tabular mt-1 text-xs text-slate-600">
              {run.address.label} ({run.address.pinCode}) ·{' '}
              {formatCount(run.items.length, 'item')}
              {basketCadence ? ` · ${basketCadence.label}` : ''}
              {run.simulationMode ? ' · Sample' : ''}
            </p>
          </div>
          {isRunning && (
            <button
              type="button"
              onClick={onCancel}
              className="ps-press inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-rose-700 hover:bg-rose-50"
            >
              <Square className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
              Cancel
            </button>
          )}
        </div>

        {run.status === 'incomplete' && (
          <p className="mt-2.5 flex items-start gap-2 text-xs leading-relaxed text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            The background worker stopped mid-run. Incomplete results are never shown as full
            comparisons — retry affected stores or start a fresh run.
          </p>
        )}

        {!isRunning && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onGoToMatches}
              className="ps-press rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-50"
            >
              Review matches
            </button>
            <button
              type="button"
              onClick={onGoToResults}
              className="ps-press rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-white hover:bg-emerald-800"
            >
              View plans
            </button>
          </div>
        )}
      </section>

      {/* Per-store cards (FR-31) */}
      <ul
        className={
          wide
            ? 'grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3'
            : 'flex flex-col gap-2.5'
        }
      >
        {ALL_STORE_IDS.map((storeId) => {
          const state = run.stores[storeId];
          const meta = STORE_CATALOG[storeId];
          const progressRatio =
            state.totalItems > 0 ? Math.min(1, state.completedItems / state.totalItems) : 0;
          const canRetry =
            !isRunning &&
            (state.status === 'failed' ||
              state.status === 'login_needed' ||
              state.status === 'wrong_address' ||
              state.status === 'blocked' ||
              state.status === 'cancelled');
          const showOpenStore =
            state.status === 'login_needed' ||
            state.status === 'wrong_address' ||
            state.status === 'link_only';

          return (
            <li
              key={storeId}
              className="ps-stagger-item ps-surface ps-hover-card flex flex-col rounded-2xl p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <StoreBadge storeId={storeId} />
                <StoreStatusChip status={state.status} />
              </div>

              {state.status === 'searching' && (
                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="min-w-0 truncate">
                      {state.currentItemName
                        ? `Searching ${state.currentItemName}`
                        : 'Searching…'}
                    </span>
                    <span className="ps-tabular shrink-0 font-medium">
                      {state.completedItems}/{state.totalItems}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="ps-progress-fill h-full w-full rounded-full bg-emerald-600"
                      style={{ transform: `scaleX(${progressRatio})` }}
                    />
                  </div>
                </div>
              )}

              {state.location && (
                <p className="ps-wrap-anywhere mt-2 text-[11px] leading-snug text-slate-600">
                  Area:{' '}
                  <span
                    className={
                      state.status === 'not_serviceable'
                        ? 'font-medium text-slate-700'
                        : state.location.matchesTarget
                          ? 'font-medium text-emerald-800'
                          : 'font-semibold text-amber-900'
                    }
                  >
                    {state.location.text}
                  </span>
                </p>
              )}

              {state.status === 'done' && state.feeRules && (
                <p className="ps-tabular mt-1 text-[11px] text-slate-600">
                  {state.completedItems}/{state.totalItems} checked · ETA{' '}
                  {state.feeRules.etaLabel ?? 'unknown'}
                </p>
              )}

              {state.errorMessage && (
                <p
                  className={`ps-wrap-anywhere mt-2 text-[11px] leading-snug ${
                    state.status === 'not_serviceable'
                      ? 'font-medium text-slate-700'
                      : 'text-slate-500'
                  }`}
                >
                  {state.errorMessage}
                  {isRunning &&
                    (state.status === 'wrong_address' || state.status === 'failed') && (
                      <span className="mt-1 block text-slate-400">
                        Retry will appear once the current check finishes.
                      </span>
                    )}
                </p>
              )}

              {(canRetry || showOpenStore) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {showOpenStore && (
                    <button
                      type="button"
                      onClick={() => onOpenStoreUrl(meta.baseUrl)}
                      className="ps-press inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {state.status === 'login_needed' ? 'Log in on store' : 'Open store'}
                    </button>
                  )}
                  {state.status === 'wrong_address' &&
                    state.location &&
                    (!state.location.pinCode ||
                      state.location.pinCode === run.address.pinCode) &&
                    !/^(No location detected|No delivery address selected)/i.test(
                      state.location.text,
                    ) && (
                      <button
                        type="button"
                        onClick={() => onRetryStore(storeId, true)}
                        className="ps-press inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap text-white hover:bg-emerald-800"
                      >
                        Use &ldquo;{state.location.text.slice(0, 18)}&rdquo; &amp; search
                      </button>
                    )}
                  {canRetry && state.errorMessage !== 'Disabled in Options' && (
                    <button
                      type="button"
                      onClick={() => onRetryStore(storeId)}
                      className="ps-press inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap text-emerald-900 hover:bg-emerald-100"
                    >
                      <RotateCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                      Retry {meta.displayName}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
