import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChromeLiveTabBridge } from '@/platform/live-tab-bridge';
import type { OwnedTabTracker } from '@/platform/tabs';

const originalChrome = (globalThis as { chrome?: unknown }).chrome;

describe('createChromeLiveTabBridge HIDDEN_TAB_STALL recovery', () => {
  afterEach(() => {
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('wakes the stalled inactive tab once, retries PS_STORE_SEARCH, and restores the user tab', async () => {
    const updatedTabs: Array<{ tabId: number; active?: boolean }> = [];
    let sendAttempt = 0;

    (globalThis as { chrome?: unknown }).chrome = {
      permissions: {
        contains: vi.fn().mockResolvedValue(true),
      },
      tabs: {
        get: vi.fn().mockResolvedValue({ id: 30, windowId: 1, active: false }),
        query: vi.fn().mockResolvedValue([{ id: 5, windowId: 1, active: true }]),
        update: vi
          .fn()
          .mockImplementation(async (tabId: number, props: { active?: boolean }) => {
            updatedTabs.push({ tabId, active: props.active });
            return { id: tabId, windowId: 1, active: props.active };
          }),
        sendMessage: vi.fn().mockImplementation(async () => {
          sendAttempt += 1;
          if (sendAttempt === 1) {
            return { ok: false, error: 'HIDDEN_TAB_STALL' };
          }
          return { ok: true, data: [{ productId: 'salt-1', title: 'Tata Salt' }] };
        }),
      },
    };

    const tracker: OwnedTabTracker = {
      async openStoreTab() {
        return { tabId: 30, windowId: 1 };
      },
      async closeOwnedTab() {
        return;
      },
      async closeAllOwned() {
        return;
      },
      async openUserFacingTab() {
        return;
      },
    };

    const bridge = createChromeLiveTabBridge(tracker);
    const result = await bridge.sendCommand<Array<{ productId: string }>>(30, {
      cmd: 'PS_STORE_SEARCH',
      storeId: 'zepto',
      item: {
        id: 'i1',
        rawText: 'Tata Salt 1 kg',
        name: 'Salt',
        brand: 'Tata',
        quantity: 1,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      },
      query: 'Tata Salt',
    });

    expect(sendAttempt).toBe(2);
    expect(result).toHaveLength(1);
    expect(updatedTabs).toEqual([
      { tabId: 30, active: true },
      { tabId: 5, active: true },
    ]);
  });
});
