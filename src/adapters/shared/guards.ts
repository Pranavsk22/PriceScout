/**
 * Shared safety and politeness guards for all store adapters (NFR-04, NFR-05, NFR-08).
 */

export const DEFAULT_MIN_ACTION_INTERVAL_MS = 2_000; // NFR-05: >= 2 s apart per store
export const DEFAULT_MAX_READ_RETRIES = 2; // NFR-04: at most 2 retries for reads

const FORBIDDEN_ACTION_PATTERN =
  /\b(checkout|check\s*out|place\s*order|pay\s*now|click\s+to\s+pay|tap\s+to\s+pay|slide\s+to\s+pay|proceed\s*to\s*pay|complete\s*payment|buy\s*now|confirm\s*order|submit\s*order|upi\s*pay|make\s*payment)\b|\bpay\s*(?:₹|rs\.?|inr)/i;

export class ForbiddenActionError extends Error {
  constructor(label: string) {
    super(`Refused to interact with forbidden checkout/payment control: "${label}" (NFR-08).`);
    this.name = 'ForbiddenActionError';
  }
}

export class StoreBlockedError extends Error {
  constructor(
    public readonly storeId: string,
    message = 'CAPTCHA or bot protection detected',
  ) {
    super(message);
    this.name = 'StoreBlockedError';
  }
}

/**
 * Checks whether an element label or text represents a checkout/payment action.
 */
export function isForbiddenCheckoutLabel(label: string): boolean {
  return FORBIDDEN_ACTION_PATTERN.test(label);
}

/**
 * Throws if an adapter ever attempts to interact with a checkout or payment control (NFR-08).
 */
export function assertNotCheckoutAction(
  target: string | { textContent?: string | null; getAttribute?(name: string): string | null },
): void {
  const candidates: string[] = [];
  if (typeof target === 'string') {
    candidates.push(target);
  } else {
    if (target.textContent) candidates.push(target.textContent);
    if (typeof target.getAttribute === 'function') {
      const aria = target.getAttribute('aria-label');
      const title = target.getAttribute('title');
      const testId = target.getAttribute('data-testid');
      if (aria) candidates.push(aria);
      if (title) candidates.push(title);
      if (testId) candidates.push(testId);
    }
  }

  for (const label of candidates) {
    if (isForbiddenCheckoutLabel(label)) {
      throw new ForbiddenActionError(label.trim());
    }
  }
}

/**
 * Serializes actions for a single store with at least `minIntervalMs` between actions (NFR-05).
 */
export class StoreActionQueue {
  private chain: Promise<void> = Promise.resolve();
  private lastFinishedAt = 0;

  constructor(private readonly minIntervalMs = DEFAULT_MIN_ACTION_INTERVAL_MS) {}

  enqueue<T>(action: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.minIntervalMs > 0 && this.lastFinishedAt > 0) {
        const elapsed = Date.now() - this.lastFinishedAt;
        const waitMs = this.minIntervalMs - elapsed;
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
      try {
        return await action();
      } finally {
        this.lastFinishedAt = Date.now();
      }
    };

    const resultPromise = this.chain.then(run, run);
    this.chain = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  delayMs?: number;
  onRetry?: (attempt: number, error: unknown) => void;
}

/**
 * Retries read operations at most `maxRetries` times (default 2, NFR-04).
 * Never retries after a CAPTCHA / block error (`StoreBlockedError`).
 */
export async function withReadRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_READ_RETRIES;
  const delayMs = options.delayMs ?? 300;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (error instanceof StoreBlockedError || error instanceof ForbiddenActionError) {
        throw error;
      }
      // Do not burn retries repeating a deterministic parse-diagnostic failure after full DOM polling.
      if (error instanceof Error && error.message.startsWith('No valid ')) {
        throw error;
      }
      if (attempt < maxRetries) {
        options.onRetry?.(attempt + 1, error);
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        }
      }
    }
  }

  throw lastError;
}
