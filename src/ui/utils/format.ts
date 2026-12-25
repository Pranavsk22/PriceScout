const englishPluralRules = new Intl.PluralRules('en-IN');

/**
 * Formats singular/plural counts accurately so UI never renders "1 items" (Break UI).
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return englishPluralRules.select(count) === 'one' ? singular : plural;
}

export function formatCount(count: number, singular: string, plural?: string): string {
  return `${new Intl.NumberFormat('en-IN').format(count)} ${pluralize(count, singular, plural)}`;
}

/**
 * Builds a clean grapheme-safe monogram / short label fallback.
 */
export function formatAgeLabel(
  timestamp: number,
  staleAfterMs: number,
): { label: string; isStale: boolean } {
  const diffMs = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diffMs / 60_000);
  const isStale = diffMs >= staleAfterMs;
  if (mins < 1) return { label: 'Just now', isStale };
  if (mins < 60) return { label: `${mins}m ago`, isStale };
  const hours = Math.floor(mins / 60);
  return { label: `${hours}h ago`, isStale };
}
