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
import { BIGBASKET_SELECTORS } from './selectors';

export interface LiveBigBasketAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live BigBasket adapter (Phase 4 T4.2).
 * Stops immediately on WAF/CAPTCHA challenges without retrying (SRS §3.1, NFR-04).
 */
export function createLiveBigBasketAdapter(
  options: LiveBigBasketAdapterOptions,
): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;

  async function ensureTab(url: string = STORE_CATALOG.bigbasket.baseUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('bigbasket', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'bigbasket',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(STORE_CATALOG.bigbasket.baseUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'bigbasket',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.bigbasket.baseUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'bigbasket',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      const query = buildCleanSearchQuery(item);
      const activeTabId = await ensureTab(BIGBASKET_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'bigbasket',
        item,
        query,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.bigbasket.baseUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'bigbasket',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'bigbasket',
        cartUrl: BIGBASKET_SELECTORS.cartUrl,
        lines,
        ensureTab,
      });
    },

    productUrl(listing: Listing): string {
      return listing.productUrl.startsWith('https://') ||
        listing.productUrl.startsWith('http://')
        ? listing.productUrl
        : STORE_CATALOG.bigbasket.baseUrl;
    },
  };
}

export function createBigBasketAdapter(options?: LiveBigBasketAdapterOptions): StoreAdapter {
  if (!options) {
    return createLinkOnlyStoreAdapter('bigbasket');
  }
  return createLiveBigBasketAdapter(options);
}
