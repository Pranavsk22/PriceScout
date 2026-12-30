import {
  STORE_CATALOG,
  type Address,
  type CartLine,
  type FeeRules,
  type Listing,
  type RequestedItem,
  type SessionState,
  type StoreAdapter,
  type StoreLocation,
  type VerifiedQuote,
} from '@/core';
import type { LiveTabBridge } from '../shared/bridge-types';
import { verifyCartViaBridge } from '../shared/cart-verify';
import { buildCleanSearchQuery } from '../shared/dom-helpers';
import { ZEPTO_SELECTORS } from './selectors';

export interface LiveZeptoAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live Zepto adapter (Phase 2). Talks ONLY to an on-demand injected content script
 * inside an extension-owned tab using the user's own session (SRS §3.1, §4.5).
 * Never reads passwords, OTPs, or cookies (FR-22), and never clicks checkout (NFR-08).
 */
export function createLiveZeptoAdapter(options: LiveZeptoAdapterOptions): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;
  let spaSearchFailures = 0;

  async function ensureTab(url: string = STORE_CATALOG.zepto.baseUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('zepto', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'zepto',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(STORE_CATALOG.zepto.baseUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'zepto',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.zepto.baseUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'zepto',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      // Zepto's search ranks more accurately with natural phrase order.
      // Try in-page SPA search first so items stay inside the same hydrated tab; only switch
      // to direct /search navigation after 2 consecutive SPA-search misses.
      const query = buildCleanSearchQuery(item);
      if (tabId !== undefined && spaSearchFailures < 2) {
        try {
          const res = await bridge.sendCommand<Listing[]>(tabId, {
            cmd: 'PS_STORE_SEARCH',
            storeId: 'zepto',
            item,
            query,
            preferInPageSearch: true,
          });
          spaSearchFailures = 0;
          return res;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/SPA_SEARCH_UNAVAILABLE/i.test(msg)) {
            spaSearchFailures += 1;
          } else {
            throw err;
          }
        }
      }
      const activeTabId = await ensureTab(ZEPTO_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'zepto',
        item,
        query,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.zepto.baseUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'zepto',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'zepto',
        cartUrl: ZEPTO_SELECTORS.cartUrl,
        lines,
        ensureTab,
      });
    },

    productUrl(listing: Listing): string {
      if (
        listing.productUrl.startsWith('https://') ||
        listing.productUrl.startsWith('http://')
      ) {
        return listing.productUrl;
      }
      return STORE_CATALOG.zepto.baseUrl;
    },
  };
}

export function createZeptoAdapter(options?: LiveZeptoAdapterOptions): StoreAdapter {
  if (!options) {
    // Fallback link-only contract check when invoked without a browser tab bridge.
    return {
      id: 'zepto',
      async getSession() {
        return {
          status: 'link_only',
          loggedIn: false,
          message: 'Open Options and grant site permission for Zepto to run live checks.',
        };
      },
      async getDeliveryLocation() {
        return {
          text: 'Link-only mode (no live tab attached)',
          matchesTarget: false,
          mismatchReason: 'Live tab bridge not attached.',
        };
      },
      async search() {
        return [];
      },
      async getFeeRules() {
        return {
          deliveryFeePaise: 0,
          freeDeliveryThresholdPaise: null,
          handlingFeePaise: 0,
          platformFeePaise: 0,
          smallCartFeePaise: 0,
          smallCartThresholdPaise: null,
          surgeFeePaise: 0,
          cartDiscounts: [],
          etaMinutes: null,
          etaLabel: null,
          isAcceptingOrders: false,
          notAcceptingReason: 'Link-only mode',
        };
      },
      async verifyCart() {
        throw new Error('Zepto cart verification is disabled in link-only mode.');
      },
      productUrl(listing: Listing) {
        return listing.productUrl.startsWith('http')
          ? listing.productUrl
          : STORE_CATALOG.zepto.baseUrl;
      },
    };
  }
  return createLiveZeptoAdapter(options);
}
