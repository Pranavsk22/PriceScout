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
 * Briefly activates a stalled background tab so Next.js/SPA apps that refuse to boot
 * while `document.visibilityState === 'hidden'` (confirmed live on Zepto /search)
 * hydrate immediately, then ALWAYS restores the user's previous active tab in `finally`.
 */
async function withWokenTab<T>(tabId: number, run: () => Promise<T>): Promise<T> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.get || !chrome.tabs?.update) {
    return run();
  }
  let prevTabId: number | undefined;
  try {
    const targetTab = await chrome.tabs.get(tabId);
    if (chrome.tabs.query && targetTab.windowId !== undefined) {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        windowId: targetTab.windowId,
      });
      if (activeTab?.id !== undefined && activeTab.id !== tabId) {
        prevTabId = activeTab.id;
      }
    }
    if (!targetTab.active) {
      await chrome.tabs.update(tabId, { active: true });
      await delay(400);
    }
  } catch {
    // Proceed even if querying previous tab fails; run() reports real errors.
  }

  try {
    return await run();
  } finally {
    if (prevTabId !== undefined) {
      await chrome.tabs.update(prevTabId, { active: true }).catch(() => undefined);
    }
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
      await injectStoreAgent(opened.tabId);
      storeTabs.set(storeId, opened.tabId);
      return opened.tabId;
    },

    async navigateTab(tabId: number, url: string): Promise<void> {
      if (typeof chrome === 'undefined' || !chrome.tabs?.update) return;
      const donePromise = waitForTabComplete(tabId, url);
      await chrome.tabs.update(tabId, { url });
      await donePromise;
      await delay(SPA_HYDRATE_DELAY_MS);
      await injectStoreAgent(tabId);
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
        // Zepto cold-loaded /search freezes at bodyLen=0 while document.visibilityState === 'hidden'.
        // Briefly activate the tab to wake Next.js bootstrap (zero reload), then restore user's tab.
        if (/HIDDEN_TAB_STALL/i.test(msg)) {
          return withWokenTab(tabId, () =>
            withTimeout(
              sendStoreCommand<T>(tabId, request),
              COMMAND_TIMEOUT_MS,
              `Store command ${request.cmd}`,
            ),
          );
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
