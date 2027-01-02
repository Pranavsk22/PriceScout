import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChromeLiveTabBridge } from '@/platform/live-tab-bridge';
import type { OwnedTabTracker } from '@/platform/tabs';

const originalChrome = (globalThis as { chrome?: unknown }).chrome;

describe('createChromeLiveTabBridge HIDDEN_TAB_STALL recovery', () => {
  afterEach(() => {
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('moves a stalled inactive tab ONCE into an unfocused popup window without switching the user active tab', async () => {
    const updatedTabs: Array<{ tabId: number; active?: boolean }> = [];
    const createdWindows: Array<{ tabId?: number; focused?: boolean; type?: string }> = [];
    let sendAttempt = 0;

    (globalThis as { chrome?: unknown }).chrome = {
      permissions: {
        contains: vi.fn().mockResolvedValue(true),
      },
      windows: {
        create: vi
          .fn()
          .mockImplementation(
            async (opts: { tabId?: number; focused?: boolean; type?: string }) => {
              createdWindows.push(opts);
              return { id: 99 };
            },
          ),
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
          if (sendAttempt === 1 || sendAttempt === 3) {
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
    const req = {
      cmd: 'PS_STORE_SEARCH' as const,
      storeId: 'zepto' as const,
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
    };
    const result = await bridge.sendCommand<Array<{ productId: string }>>(30, req);
    await bridge.sendCommand<Array<{ productId: string }>>(30, req);

    expect(sendAttempt).toBe(4);
    expect(result).toHaveLength(1);
    // Must NEVER steal focus or jump tabs in the user's current window.
    expect(updatedTabs).toEqual([]);
    // Must only move the stalled tab ONCE into an unfocused popup window.
    expect(createdWindows).toEqual([
      { tabId: 30, focused: false, type: 'popup', width: 1024, height: 768 },
    ]);
  });

  it('retries one extra time after a newly popped-out window reports HIDDEN_TAB_STALL', async () => {
    vi.useFakeTimers();
    try {
      const createdWindows: Array<{ tabId?: number }> = [];
      let sendAttempt = 0;

      (globalThis as { chrome?: unknown }).chrome = {
        permissions: { contains: vi.fn().mockResolvedValue(true) },
        windows: {
          create: vi.fn().mockImplementation(async (opts: { tabId?: number }) => {
            createdWindows.push(opts);
            return { id: 101 };
          }),
        },
        tabs: {
          get: vi.fn().mockResolvedValue({ id: 42, windowId: 1, active: false }),
          sendMessage: vi.fn().mockImplementation(async () => {
            sendAttempt += 1;
            if (sendAttempt <= 2) {
              return { ok: false, error: 'HIDDEN_TAB_STALL' };
            }
            return { ok: true, data: [{ productId: 'mayo-1', title: 'Veg Mayonnaise' }] };
          }),
        },
      };

      const tracker: OwnedTabTracker = {
        async openStoreTab() {
          return { tabId: 42, windowId: 1 };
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
      const promise = bridge.sendCommand<Array<{ productId: string }>>(42, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'instamart',
        item: {
          id: 'i2',
          rawText: 'Veg Mayonnaise 100 g',
          name: 'Veg Mayonnaise',
          quantity: 1,
          allowOtherBrands: true,
          allowOtherPackSizes: true,
        },
        query: 'Veg Mayonnaise',
      });
      await vi.runAllTimersAsync();
      const result = await promise;
      expect(sendAttempt).toBe(3);
      expect(createdWindows).toHaveLength(1);
      expect(result).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
