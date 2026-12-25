import { STORE_CATALOG, type StoreId, type StoreRunStatus } from '@/core';

export function StoreBadge({
  storeId,
  compact = false,
}: {
  storeId: StoreId;
  compact?: boolean;
}) {
  const meta = STORE_CATALOG[storeId];
  return (
    <span className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-900">
      <span
        aria-hidden="true"
        className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-[10px] font-bold tracking-tight text-white shadow-xs"
        style={{ backgroundColor: meta.accentColor }}
      >
        {meta.shortName}
      </span>
      {!compact && (
        <span className="truncate text-[13px] font-semibold tracking-tight text-slate-900">
          {meta.displayName}
        </span>
      )}
    </span>
  );
}

const STATUS_STYLES: Readonly<
  Record<StoreRunStatus, { label: string; dotClass: string; className: string }>
> = {
  pending: {
    label: 'Queued',
    dotClass: 'bg-slate-400',
    className: 'bg-slate-100 text-slate-700 border-slate-200/80',
  },
  checking_session: {
    label: 'Checking login',
    dotClass: 'bg-sky-500',
    className: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  checking_address: {
    label: 'Checking area',
    dotClass: 'bg-sky-500',
    className: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  searching: {
    label: 'Searching',
    dotClass: 'bg-emerald-500',
    className: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  done: {
    label: 'Ready',
    dotClass: 'bg-emerald-600',
    className: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  login_needed: {
    label: 'Login needed',
    dotClass: 'bg-amber-500',
    className: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  wrong_address: {
    label: 'Wrong area',
    dotClass: 'bg-amber-500',
    className: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  not_serviceable: {
    label: 'No delivery',
    dotClass: 'bg-slate-400',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  blocked: {
    label: 'CAPTCHA stop',
    dotClass: 'bg-rose-500',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  link_only: {
    label: 'Link only',
    dotClass: 'bg-slate-400',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  cancelled: {
    label: 'Skipped',
    dotClass: 'bg-slate-300',
    className: 'bg-slate-50 text-slate-500 border-slate-200/70',
  },
  failed: {
    label: 'Failed',
    dotClass: 'bg-rose-500',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export function StoreStatusChip({ status }: { status: StoreRunStatus }) {
  const meta = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.className}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
      />
      {meta.label}
    </span>
  );
}
