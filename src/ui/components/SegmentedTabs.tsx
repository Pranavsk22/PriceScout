export interface SegmentedTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly badge?: number;
}

interface SegmentedTabsProps<T extends string> {
  items: readonly SegmentedTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}

/**
 * Compositor-friendly sliding segmented control (Apple Materials + Emil Kowalski motion).
 * Uses transform translateX on the pill layer so active state slides smoothly without layout thrash.
 */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: SegmentedTabsProps<T>) {
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  );
  const count = Math.max(1, items.length);

  return (
    <nav
      aria-label={ariaLabel}
      className={`ps-segmented ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="ps-segmented-pill"
        style={{
          width: `calc((100% - 6px) / ${count})`,
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onChange(item.id)}
            className={`ps-press relative z-10 inline-flex min-w-0 items-center justify-center gap-1 rounded-[9px] px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap ${
              active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && item.badge > 0 && (
              <span
                className={`ps-tabular inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[9px] font-bold whitespace-nowrap ${
                  active ? 'bg-amber-500 text-white' : 'bg-amber-500/90 text-white'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
