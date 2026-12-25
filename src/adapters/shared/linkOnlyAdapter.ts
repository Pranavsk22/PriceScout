import {
  STORE_CATALOG,
  type CartLine,
  type FeeRules,
  type Listing,
  type RequestedItem,
  type SessionState,
  type StoreAdapter,
  type StoreId,
  type StoreLocation,
  type VerifiedQuote,
} from '@/core';

/**
 * Safe link-only adapter scaffold used before Phase 0 live verification is completed
 * for a store (SRS §3.1, §12). Never reads or modifies live store pages prematurely.
 */
export function createLinkOnlyStoreAdapter(storeId: StoreId): StoreAdapter {
  const meta = STORE_CATALOG[storeId];

  return {
    id: storeId,

    async getSession(): Promise<SessionState> {
      return {
        status: 'link_only',
        loggedIn: false,
        message: `${meta.displayName} live adapter is gated on Phase 0 verification. Use link-only search or enable Simulation Mode.`,
      };
    },

    async getDeliveryLocation(): Promise<StoreLocation> {
      return {
        text: 'Link-only mode (location read pending Phase 0 live check)',
        matchesTarget: false,
        mismatchReason: 'Live location reading is not enabled yet.',
      };
    },

    async search(_item: RequestedItem): Promise<Listing[]> {
      return [];
    },

    async getFeeRules(): Promise<FeeRules> {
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
        notAcceptingReason: 'Link-only mode pending Phase 0 verification',
      };
    },

    async verifyCart(_lines: CartLine[]): Promise<VerifiedQuote> {
      throw new Error(`${meta.displayName} cart verification is disabled in link-only mode.`);
    },

    productUrl(listing: Listing): string {
      if (
        listing.productUrl.startsWith('http://') ||
        listing.productUrl.startsWith('https://')
      ) {
        return listing.productUrl;
      }
      return meta.baseUrl;
    },
  };
}
