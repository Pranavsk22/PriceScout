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
import { BLINKIT_SELECTORS } from './selectors';

export interface LiveBlinkitAdapterOptions {
  bridge: LiveTabBridge;
  targetAddress: Address;
}

/**
 * Live Blinkit adapter (Phase 2).
 * Prefers Blinkit's documented in-page WebMCP tools (`document.modelContext`) when present
 * and falls back cleanly to isolated DOM card extraction. Strictly never invokes OTP or
 * checkout tools (FR-22, NFR-08).
 */
export function createLiveBlinkitAdapter(options: LiveBlinkitAdapterOptions): StoreAdapter {
  const { bridge, targetAddress } = options;
  let tabId: number | undefined;

  async function ensureTab(url: string = STORE_CATALOG.blinkit.baseUrl): Promise<number> {
    if (tabId === undefined) {
      tabId = await bridge.ensureStoreTab('blinkit', url);
    } else {
      await bridge.navigateTab(tabId, url);
    }
    return tabId;
  }

  return {
    id: 'blinkit',

    async getSession(): Promise<SessionState> {
      const activeTabId = await ensureTab(STORE_CATALOG.blinkit.baseUrl);
      return bridge.sendCommand<SessionState>(activeTabId, {
        cmd: 'PS_STORE_GET_SESSION',
        storeId: 'blinkit',
      });
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.blinkit.baseUrl));
      return bridge.sendCommand<StoreLocation>(activeTabId, {
        cmd: 'PS_STORE_GET_LOCATION',
        storeId: 'blinkit',
        targetPinCode: targetAddress.pinCode,
        targetAddressText: targetAddress.text,
      });
    },

    async search(item: RequestedItem): Promise<Listing[]> {
      // Natural phrase order ("Maggi masala Noodles") ranks the exact pack higher than "Maggi Noodles masala".
      const query = buildCleanSearchQuery(item);
      const activeTabId = await ensureTab(BLINKIT_SELECTORS.searchUrl(query));
      return bridge.sendCommand<Listing[]>(activeTabId, {
        cmd: 'PS_STORE_SEARCH',
        storeId: 'blinkit',
        item,
      });
    },

    async getFeeRules(): Promise<FeeRules> {
      const activeTabId = tabId ?? (await ensureTab(STORE_CATALOG.blinkit.baseUrl));
      return bridge.sendCommand<FeeRules>(activeTabId, {
        cmd: 'PS_STORE_GET_FEES',
        storeId: 'blinkit',
      });
    },

    async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
      return verifyCartViaBridge({
        bridge,
        storeId: 'blinkit',
        cartUrl: BLINKIT_SELECTORS.cartUrl,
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
      return STORE_CATALOG.blinkit.baseUrl;
    },
  };
}

export function createBlinkitAdapter(options?: LiveBlinkitAdapterOptions): StoreAdapter {
  if (!options) {
    return {
      id: 'blinkit',
      async getSession() {
        return {
          status: 'link_only',
          loggedIn: false,
          message: 'Open Options and grant site permission for Blinkit to run live checks.',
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
        throw new Error('Blinkit cart verification is disabled in link-only mode.');
      },
      productUrl(listing: Listing) {
        return listing.productUrl.startsWith('http')
          ? listing.productUrl
          : STORE_CATALOG.blinkit.baseUrl;
      },
    };
  }
  return createLiveBlinkitAdapter(options);
}
