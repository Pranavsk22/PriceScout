/**
 * Tracks ONLY tabs and windows created by PriceScout so we never close user tabs (FR-32).
 * All store tabs live inside a dedicated unfocused background window so zero tabs clutter
 * the user's main browser tab bar.
 */
export interface OwnedTabTracker {
  openStoreTab(url: string): Promise<{ tabId?: number; windowId?: number }>;
  trackOwnedWindow?(windowId: number): void;
  closeOwnedTab(tabId: number): Promise<void>;
  closeAllOwned(): Promise<void>;
  openUserFacingTab(url: string): Promise<void>;
}

function hasChromeTabs(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.tabs !== 'undefined';
}

function hasChromeWindows(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.windows !== 'undefined';
}

export function createChromeTabTracker(): OwnedTabTracker {
  const ownedTabIds = new Set<number>();
  const ownedWindowIds = new Set<number>();
  let backgroundWindowId: number | undefined;
  let windowCreateInFlight: Promise<number | undefined> | null = null;

  return {
    trackOwnedWindow(windowId: number) {
      ownedWindowIds.add(windowId);
    },

    async openStoreTab(url: string) {
      if (!hasChromeTabs()) return {};

      // Reuse ONE dedicated unfocused background window for all store tabs so ZERO tabs
      // ever appear in the user's active browser tab bar.
      if (hasChromeWindows() && chrome.windows.create) {
        if (backgroundWindowId !== undefined) {
          try {
            await chrome.windows.get(backgroundWindowId);
          } catch {
            ownedWindowIds.delete(backgroundWindowId);
            backgroundWindowId = undefined;
          }
        }

        if (backgroundWindowId === undefined) {
          if (windowCreateInFlight) {
            backgroundWindowId = await windowCreateInFlight;
          } else {
            windowCreateInFlight = (async () => {
              try {
                const win = await chrome.windows.create({
                  url,
                  focused: false,
                  type: 'normal',
                  width: 1024,
                  height: 768,
                });
                const winId = win?.id;
                const firstTab = win?.tabs?.[0];
                if (winId !== undefined) {
                  ownedWindowIds.add(winId);
                  backgroundWindowId = winId;
                }
                if (firstTab?.id !== undefined) {
                  ownedTabIds.add(firstTab.id);
                  return winId;
                }
                return winId;
              } catch {
                return undefined;
              } finally {
                windowCreateInFlight = null;
              }
            })();

            const createdWinId = await windowCreateInFlight;
            if (createdWinId !== undefined) {
              const win = await chrome.windows
                .get(createdWinId, { populate: true })
                .catch(() => null);
              const firstTabId = win?.tabs?.[0]?.id;
              if (firstTabId !== undefined && ownedTabIds.has(firstTabId)) {
                // Only hand back the initial tab once; next callers hit the tab.create branch.
                return { tabId: firstTabId, windowId: createdWinId };
              }
              const extraTab = await chrome.tabs.create({
                url,
                windowId: createdWinId,
                active: false,
              });
              if (extraTab.id !== undefined) ownedTabIds.add(extraTab.id);
              return { tabId: extraTab.id, windowId: createdWinId };
            }
          }
        }

        if (backgroundWindowId !== undefined) {
          const tab = await chrome.tabs.create({
            url,
            windowId: backgroundWindowId,
            active: false,
          });
          if (tab.id !== undefined) ownedTabIds.add(tab.id);
          return { tabId: tab.id, windowId: backgroundWindowId };
        }
      }

      // Fallback when windows API isn't available.
      const tab = await chrome.tabs.create({ url, active: false });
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
      const tabIds = [...ownedTabIds];
      const winIds = [...ownedWindowIds];
      ownedTabIds.clear();
      ownedWindowIds.clear();
      backgroundWindowId = undefined;

      if (hasChromeWindows() && winIds.length > 0 && chrome.windows.remove) {
        await Promise.all(
          winIds.map((id) => chrome.windows.remove(id).catch(() => undefined)),
        );
      }
      if (hasChromeTabs() && tabIds.length > 0) {
        await chrome.tabs.remove(tabIds).catch(() => undefined);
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
