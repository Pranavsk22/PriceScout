/**
 * Tracks ONLY tabs and windows created by PriceScout so we never close user tabs (FR-32).
 */
export interface OwnedTabTracker {
  openStoreTab(url: string): Promise<{ tabId?: number; windowId?: number }>;
  closeOwnedTab(tabId: number): Promise<void>;
  closeAllOwned(): Promise<void>;
  openUserFacingTab(url: string): Promise<void>;
}

function hasChromeTabs(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.tabs !== 'undefined';
}

export function createChromeTabTracker(): OwnedTabTracker {
  const ownedTabIds = new Set<number>();

  return {
    async openStoreTab(url: string) {
      if (!hasChromeTabs()) return {};
      // Create inactive tabs in the current browser window instead of spawning a separate
      // occluded OS window (which Chromium heavily throttles, stalling Next.js/Zepto hydration).
      // Strictly tracks ownedTabIds so user tabs are never closed (FR-32).
      const tab = await chrome.tabs.create({
        url,
        active: false,
      });
      if (tab.id !== undefined) {
        ownedTabIds.add(tab.id);
      }
      return { tabId: tab.id, windowId: tab.windowId };
    },

    async closeOwnedTab(tabId: number) {
      if (!hasChromeTabs() || !ownedTabIds.has(tabId)) return;
      ownedTabIds.delete(tabId);
      await chrome.tabs.remove(tabId).catch(() => undefined);
    },

    async closeAllOwned() {
      if (!hasChromeTabs()) {
        ownedTabIds.clear();
        return;
      }
      const ids = [...ownedTabIds];
      ownedTabIds.clear();
      if (ids.length > 0) {
        await chrome.tabs.remove(ids).catch(() => undefined);
      }
    },

    async openUserFacingTab(url: string) {
      if (!url.startsWith('https://') && !url.startsWith('http://')) {
        throw new Error('Only HTTP(S) store URLs may be opened.');
      }
      if (hasChromeTabs()) {
        await chrome.tabs.create({ url, active: true });
      }
    },
  };
}
