import { describe, expect, it, vi } from 'vitest';
import {
  ForbiddenActionError,
  StoreActionQueue,
  StoreBlockedError,
  assertNotCheckoutAction,
  isForbiddenCheckoutLabel,
  withReadRetry,
} from '@/adapters/shared/guards';

describe('adapter safety and politeness guards (NFR-04, NFR-05, NFR-08)', () => {
  it('NFR-08: refuses checkout, payment, and order placement controls', () => {
    const forbiddenLabels = [
      'Proceed to Checkout',
      'Place Order',
      'Pay Now',
      'Proceed to Pay',
      'Complete Payment',
      'Buy Now',
      'Confirm Order',
    ];
    for (const label of forbiddenLabels) {
      expect(isForbiddenCheckoutLabel(label)).toBe(true);
      expect(() => assertNotCheckoutAction(label)).toThrow(ForbiddenActionError);
    }

    expect(() =>
      assertNotCheckoutAction({
        textContent: 'Continue',
        getAttribute: (name) => (name === 'aria-label' ? 'Proceed to checkout' : null),
      }),
    ).toThrow(ForbiddenActionError);

    expect(() => assertNotCheckoutAction('Add to cart')).not.toThrow();
    expect(() => assertNotCheckoutAction('Search groceries')).not.toThrow();
  });

  it('NFR-04: retries transient read errors at most 2 times and never retries blocks', async () => {
    let calls = 0;
    const value = await withReadRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('transient');
        return 'ok';
      },
      { maxRetries: 2, delayMs: 0 },
    );
    expect(value).toBe('ok');
    expect(calls).toBe(3);

    let blockedCalls = 0;
    await expect(
      withReadRetry(
        async () => {
          blockedCalls += 1;
          throw new StoreBlockedError('bigbasket', 'CAPTCHA');
        },
        { maxRetries: 2, delayMs: 0 },
      ),
    ).rejects.toThrow(StoreBlockedError);
    expect(blockedCalls).toBe(1);
  });

  it('NFR-05: serializes store actions with spacing', async () => {
    vi.useFakeTimers();
    const queue = new StoreActionQueue(50);
    const events: string[] = [];

    const p1 = queue.enqueue(async () => {
      events.push('start-1');
      events.push('end-1');
    });
    const p2 = queue.enqueue(async () => {
      events.push('start-2');
      events.push('end-2');
    });

    await vi.runAllTimersAsync();
    await Promise.all([p1, p2]);
    expect(events).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
    vi.useRealTimers();
  });
});
