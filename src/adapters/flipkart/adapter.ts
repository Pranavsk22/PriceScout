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
import { createLinkOnlyStoreAdapter } from '../shared/linkOnlyAdapter';
import { FLIPKART_SELECTORS } from './selectors';

export interface LiveFlipkartAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live Flipkart Grocery adapter (Phase 4 T4.4).
 * Targets desktop Flipkart Grocery (marketplace=GROCERY). Flipkart Minutes is mobile-first
 * and stays link-only / unserviceable where desktop access is not provided.
 */
export function createLiveFlipkartAdapter(options: LiveFlipkartAdapterOptions): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;

  async function ensureTab(url: string = FLIPKART_SELECTORS.locationUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('flipkart', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'flipkart',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(FLIPKART_SELECTORS.locationUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'flipkart',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(FLIPKART_SELECTORS.locationUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'flipkart',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      const query = buildCleanSearchQuery(item);
      const activeTabId = await ensureTab(FLIPKART_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'flipkart',
        item,
        query,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(FLIPKART_SELECTORS.locationUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'flipkart',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'flipkart',
        cartUrl: FLIPKART_SELECTORS.cartUrl,
        lines,
        ensureTab,
      });
    },

    productUrl(listing: Listing): string {
      return listing.productUrl.startsWith('https://') ||
        listing.productUrl.startsWith('http://')
        ? listing.productUrl
        : STORE_CATALOG.flipkart.baseUrl;
    },
  };
}

export function createFlipkartAdapter(options?: LiveFlipkartAdapterOptions): StoreAdapter {
  if (!options) {
    return createLinkOnlyStoreAdapter('flipkart');
  }
  return createLiveFlipkartAdapter(options);
}
