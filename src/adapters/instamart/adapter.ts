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
import { INSTAMART_SELECTORS } from './selectors';

export interface LiveInstamartAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live Swiggy Instamart adapter (Phase 4 T4.1).
 * Uses only the user's own browser tab session, never reads cookies/OTPs (FR-22),
 * stops on CAPTCHA/blocks (SRS §3.1), and never clicks checkout/pay (NFR-08).
 */
export function createLiveInstamartAdapter(
  options: LiveInstamartAdapterOptions,
): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;

  async function ensureTab(url: string = INSTAMART_SELECTORS.locationUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('instamart', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'instamart',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(INSTAMART_SELECTORS.locationUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'instamart',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(INSTAMART_SELECTORS.locationUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'instamart',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      const query = buildCleanSearchQuery(item);
      const activeTabId = await ensureTab(INSTAMART_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'instamart',
        item,
        query,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(INSTAMART_SELECTORS.locationUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'instamart',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'instamart',
        cartUrl: INSTAMART_SELECTORS.cartUrl,
        lines,
        ensureTab,
      });
    },

    productUrl(listing: Listing): string {
      return listing.productUrl.startsWith('https://') ||
        listing.productUrl.startsWith('http://')
        ? listing.productUrl
        : STORE_CATALOG.instamart.baseUrl;
    },
  };
}

export function createInstamartAdapter(options?: LiveInstamartAdapterOptions): StoreAdapter {
  if (!options) {
    return createLinkOnlyStoreAdapter('instamart');
  }
  return createLiveInstamartAdapter(options);
}
