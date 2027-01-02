import type { StoreId } from '@/core';
import { hasStoreHostPermission } from './permissions';
import {
  sendStoreCommand,
  type LiveTabBridge,
  type StoreContentRequest,
} from './store-bridge';
import type { OwnedTabTracker } from './tabs';

const STORE_AGENT_FILE = 'store-agent.js';
const NAVIGATION_TIMEOUT_MS = 18_000;
const POST_URL_MATCH_GRACE_MS = 1_800;
const COMMAND_TIMEOUT_MS = 26_000;
const SPA_HYDRATE_DELAY_MS = 700;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Moves a stalled background tab ONCE into its own unfocused popup window (`focused: false`)
 * so Chromium wakes Next.js/SPA hydration without switching tabs or stealing focus in the
 * user's main window. The tab ID remains tracked by `OwnedTabTracker` and closes on run end.
 */
async function ensureBackgroundVisibleTab(
  tabId: number,
  movedTabIds: Set<number>,
  tabTracker: OwnedTabTracker,
): Promise<boolean> {
  if (movedTabIds.has(tabId) || typeof chrome === 'undefined' || !chrome.windows?.create) {
    return false;
  }
  try {
    const win = await chrome.windows.create({
      tabId,
      focused: false,
      type: 'popup',
      width: 1024,
      height: 768,
    });
    if (win?.id !== undefined) {
      tabTracker.trackOwnedWindow?.(win.id);
    }
    movedTabIds.add(tabId);
    await delay(1_800);
    return true;
  } catch {
    return false;
  }
}

function urlMatchesTarget(currentUrl: string | undefined, targetUrl: string): boolean {
  if (!currentUrl) return false;
  try {
    const cur = new URL(currentUrl);
    const tgt = new URL(targetUrl);
    // Match target search query param if present so we never read stale results from item #1.
    const tgtQ = tgt.searchParams.get('query') ?? tgt.searchParams.get('q');
    if (tgtQ !== null) {
      const curQ = cur.searchParams.get('query') ?? cur.searchParams.get('q');
      return curQ !== null && curQ.toLowerCase() === tgtQ.toLowerCase();
    }
    const normHost = (h: string): string =>
      h.replace(/^www\./, '').replace(/^zepto(?:now)?\.(?:com|co\.in)$/, 'zepto.domain');
    return normHost(cur.hostname) === normHost(tgt.hostname);
  } catch {
    return false;
  }
}

function waitForTabComplete(
  tabId: number,
  targetUrl: string,
  timeoutMs = NAVIGATION_TIMEOUT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.onUpdated) {
      resolve();
      return;
    }

    let settled = false;
    let urlGraceTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (urlGraceTimer !== undefined) clearTimeout(urlGraceTimer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };

    const timer = setTimeout(() => {
      // Allow proceeding even on slow analytics beacons; store-agent polls DOM itself.
      finish();
    }, timeoutMs);

    const listener = (
      updatedTabId: number,
      changeInfo: { status?: string },
      tab: { url?: string },
    ): void => {
      if (updatedTabId !== tabId || settled) return;
      if (!urlMatchesTarget(tab.url, targetUrl)) return;
      if (changeInfo.status === 'complete') {
        finish();
        return;
      }
      // Zepto fires 150-300+ Partytown/analytics requests that can delay window 'load';
      // once the target URL matches, proceed after a short grace window and let DOM polling take over.
      if (urlGraceTimer === undefined) {
        urlGraceTimer = setTimeout(finish, POST_URL_MATCH_GRACE_MS);
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
    // Guard against invalid tabId errors immediately.
    void chrome.tabs.get(tabId).catch((err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (urlGraceTimer !== undefined) clearTimeout(urlGraceTimer);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(err instanceof Error ? err : new Error('Store tab was closed.'));
    });
  });
}

async function injectStoreAgent(tabId: number): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript) {
    throw new Error('Browser scripting API is unavailable.');
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: [STORE_AGENT_FILE],
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out.`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Manages extension-owned unfocused tabs and on-demand content script injection
 * for live store adapters (FR-30, FR-32, NFR-06).
 */
export function createChromeLiveTabBridge(tabTracker: OwnedTabTracker): LiveTabBridge {
  const storeTabs = new Map<StoreId, number>();
  const movedTabIds = new Set<number>();

  async function verifyPermission(storeId: StoreId): Promise<void> {
    const granted = await hasStoreHostPermission(storeId);
    if (!granted) {
      throw new Error(
        `Site permission for ${storeId} has not been granted. Enable it in Options first.`,
      );
    }
  }

  return {
    async ensureStoreTab(storeId: StoreId, url: string): Promise<number> {
      await verifyPermission(storeId);

      const existingId = storeTabs.get(storeId);
      if (existingId !== undefined) {
        try {
          await chrome.tabs.get(existingId);
          await this.navigateTab(existingId, url);
          return existingId;
        } catch {
          storeTabs.delete(storeId);
        }
      }

      const opened = await tabTracker.openStoreTab(url);
      if (opened.tabId === undefined) {
        throw new Error(`Could not open background tab for ${storeId}.`);
      }

      await waitForTabComplete(opened.tabId, url);
      await delay(SPA_HYDRATE_DELAY_MS);
      await withTimeout(
        injectStoreAgent(opened.tabId),
        12_000,
        `Injecting store script for ${storeId}`,
      );
      storeTabs.set(storeId, opened.tabId);
      return opened.tabId;
    },

    async navigateTab(tabId: number, url: string): Promise<void> {
      if (typeof chrome === 'undefined' || !chrome.tabs?.update) return;
      const donePromise = waitForTabComplete(tabId, url);
      await chrome.tabs.update(tabId, { url });
      await donePromise;
      await delay(SPA_HYDRATE_DELAY_MS);
      await withTimeout(
        injectStoreAgent(tabId),
        12_000,
        'Injecting store script after navigation',
      );
    },

    resetTabs(): void {
      storeTabs.clear();
      movedTabIds.clear();
    },

    async sendCommand<T>(tabId: number, request: StoreContentRequest): Promise<T> {
      try {
        return await withTimeout(
          sendStoreCommand<T>(tabId, request),
          COMMAND_TIMEOUT_MS,
          `Store command ${request.cmd}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // SPA stores (Zepto, Blinkit, Instamart) can stall while document.visibilityState === 'hidden'.
        // Move ONLY the stalled tab ONCE into an unfocused popup window (never switches the user's active tab).
        if (
          /HIDDEN_TAB_STALL/i.test(msg) ||
          ((request.storeId === 'zepto' ||
            request.storeId === 'blinkit' ||
            request.storeId === 'instamart') &&
            request.cmd === 'PS_STORE_GET_SESSION' &&
            /timed out/i.test(msg))
        ) {
          const moved = await ensureBackgroundVisibleTab(tabId, movedTabIds, tabTracker);
          const retryRequest: StoreContentRequest =
            request.cmd === 'PS_STORE_GET_LOCATION' || request.cmd === 'PS_STORE_SEARCH'
              ? { ...request, wakeAttempted: true }
              : request;
          try {
            return await withTimeout(
              sendStoreCommand<T>(tabId, retryRequest),
              COMMAND_TIMEOUT_MS,
              `Store command ${request.cmd}`,
            );
          } catch (retryErr) {
            const retryMsg = retryErr instanceof Error ? retryErr.message : '';
            // Windows unfocused popup windows can need one extra beat before hydration paints.
            if (moved && /HIDDEN_TAB_STALL/i.test(retryMsg)) {
              await delay(2_000);
              return withTimeout(
                sendStoreCommand<T>(tabId, retryRequest),
                COMMAND_TIMEOUT_MS,
                `Store command ${request.cmd}`,
              );
            }
            throw retryErr;
          }
        }
        // If a fast SPA redirect replaced the frame, re-inject once and retry cleanly.
        if (/receiving end does not exist|message port closed/i.test(msg)) {
          await delay(800);
          await injectStoreAgent(tabId);
          return withTimeout(
            sendStoreCommand<T>(tabId, request),
            COMMAND_TIMEOUT_MS,
            `Store command ${request.cmd}`,
          );
        }
        throw err;
      }
    },
  };
}
