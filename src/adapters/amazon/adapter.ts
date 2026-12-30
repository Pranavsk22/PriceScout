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
import { AMAZON_SELECTORS } from './selectors';

export interface LiveAmazonAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live Amazon.in Fresh/Grocery adapter (Phase 4 T4.3).
 * Uses only the user's own tab session; stops immediately on CAPTCHA/bot check (SRS §3.1).
 */
export function createLiveAmazonAdapter(options: LiveAmazonAdapterOptions): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;

  async function ensureTab(url: string = STORE_CATALOG.amazon.baseUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('amazon', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'amazon',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(STORE_CATALOG.amazon.baseUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'amazon',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.amazon.baseUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'amazon',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      const query = buildCleanSearchQuery(item);
      const activeTabId = await ensureTab(AMAZON_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'amazon',
        item,
        query,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.amazon.baseUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'amazon',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'amazon',
        cartUrl: AMAZON_SELECTORS.cartUrl,
        lines,
        ensureTab,
      });
    },

    productUrl(listing: Listing): string {
      return listing.productUrl.startsWith('https://') ||
        listing.productUrl.startsWith('http://')
        ? listing.productUrl
        : STORE_CATALOG.amazon.baseUrl;
    },
  };
}

export function createAmazonAdapter(options?: LiveAmazonAdapterOptions): StoreAdapter {
  if (!options) {
    return createLinkOnlyStoreAdapter('amazon');
  }
  return createLiveAmazonAdapter(options);
}
