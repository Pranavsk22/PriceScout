import { describe, expect, it } from 'vitest';
import {
  feeRulesSchema,
  listingSchema,
  sessionStateSchema,
  storeLocationSchema,
  type StoreAdapter,
} from '@/core';

/**
 * Shared adapter contract test suite (NFR-15).
 * Every store adapter (simulated or live with saved fixtures) must pass this suite.
 */
export function runSharedAdapterSuite(
  name: string,
  createAdapter: () => StoreAdapter,
  options: { expectListings?: boolean } = {},
): void {
  describe(`StoreAdapter contract: ${name}`, () => {
    it('returns a valid SessionState', async () => {
      const adapter = createAdapter();
      const session = await adapter.getSession();
      expect(sessionStateSchema.safeParse(session).success).toBe(true);
    });

    it('returns a valid StoreLocation', async () => {
      const adapter = createAdapter();
      const location = await adapter.getDeliveryLocation();
      expect(storeLocationSchema.safeParse(location).success).toBe(true);
    });

    it('returns valid FeeRules', async () => {
      const adapter = createAdapter();
      const fees = await adapter.getFeeRules();
      expect(feeRulesSchema.safeParse(fees).success).toBe(true);
    });

    it('returns valid Listings for a sample search query', async () => {
      const adapter = createAdapter();
      const listings = await adapter.search({
        id: 'sample-1',
        rawText: 'Amul Taaza Toned Milk 1L',
        name: 'Milk',
        brand: 'Amul',
        variant: 'toned',
        packSize: 1,
        unit: 'l',
        quantity: 1,
        allowOtherBrands: false,
        allowOtherPackSizes: false,
      });

      if (options.expectListings) {
        expect(listings.length).toBeGreaterThan(0);
      }

      for (const listing of listings) {
        expect(listingSchema.safeParse(listing).success).toBe(true);
        expect(listing.storeId).toBe(adapter.id);
        expect(adapter.productUrl(listing)).toMatch(/^https?:\/\//);
      }
    });
  });
}
