import { describe, expect, it } from 'vitest';
import {
  addressSchema,
  extensionMessageSchema,
  listingSchema,
  photonResponseSchema,
} from '@/core';

describe('Zod validation schemas (NFR-07)', () => {
  it('validates Indian addresses and rejects bad PIN codes', () => {
    const valid = addressSchema.safeParse({
      id: 'a1',
      label: 'Home',
      text: 'Indiranagar, Bengaluru',
      pinCode: '560038',
      lat: 12.9716,
      lng: 77.5946,
      createdAt: 1,
      updatedAt: 1,
    });
    expect(valid.success).toBe(true);

    const invalid = addressSchema.safeParse({
      id: 'a1',
      label: 'Home',
      text: 'Indiranagar',
      pinCode: '5600',
      lat: 12.97,
      lng: 77.59,
      createdAt: 1,
      updatedAt: 1,
    });
    expect(invalid.success).toBe(false);
  });

  it('rejects malformed store listings and non-URL product links', () => {
    const bad = listingSchema.safeParse({
      storeId: 'zepto',
      productId: 'p1',
      title: 'Milk',
      mrpPaise: 7000,
      pricePaise: -50,
      availability: 'available',
      offers: [],
      productUrl: 'javascript:alert(1)',
    });
    expect(bad.success).toBe(false);
  });

  it('validates typed extension messages', () => {
    expect(extensionMessageSchema.safeParse({ type: 'GET_RUN_STATE' }).success).toBe(true);
    expect(extensionMessageSchema.safeParse({ type: 'UNKNOWN_CMD' }).success).toBe(false);
  });

  it('validates Photon geocoder GeoJSON responses', () => {
    const parsed = photonResponseSchema.safeParse({
      type: 'FeatureCollection',
      features: [
        {
          geometry: { type: 'Point', coordinates: [77.5946, 12.9716] },
          properties: {
            name: 'MG Road',
            city: 'Bengaluru',
            postcode: '560001',
            countrycode: 'IN',
          },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});
