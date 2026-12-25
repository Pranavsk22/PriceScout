import { describe, expect, it } from 'vitest';
import { createBlinkitAdapter } from '@/adapters/blinkit/adapter';
import { parseBlinkitCards } from '@/adapters/blinkit/parser';
import type { LiveTabBridge } from '@/platform/store-bridge';
import { runSharedAdapterSuite } from './shared-suite';

const SAMPLE_BLINKIT_CARDS = [
  {
    href: '/prn/amul-taaza-toned-fresh-milk/prid/19512',
    title: 'Amul Taaza Toned Fresh Milk',
    packText: '1 L',
    cardText: 'Amul Taaza Toned Fresh Milk 1 L ₹69 ₹74 ADD',
  },
  {
    href: '/prn/brown-eggs/prid/98765',
    imageAlt: 'Farm Brown Eggs 6 pcs',
    cardText: 'Farm Brown Eggs 6 pcs ₹62 ₹78 Out of Stock',
    isOutOfStock: true,
  },
];

function makeFakeBridge(): LiveTabBridge {
  return {
    async ensureStoreTab() {
      return 202;
    },
    async navigateTab() {
      return;
    },
    async sendCommand(_tabId, req) {
      switch (req.cmd) {
        case 'PS_STORE_GET_SESSION':
          return { status: 'ready', loggedIn: true } as never;
        case 'PS_STORE_GET_LOCATION':
          return {
            text: 'Peerkankaranai, Chennai 600063',
            pinCode: '600063',
            matchesTarget: true,
          } as never;
        case 'PS_STORE_SEARCH':
          return parseBlinkitCards(SAMPLE_BLINKIT_CARDS, 14) as never;
        case 'PS_STORE_GET_FEES':
          return {
            deliveryFeePaise: 0,
            freeDeliveryThresholdPaise: null,
            handlingFeePaise: 0,
            platformFeePaise: 0,
            smallCartFeePaise: 0,
            smallCartThresholdPaise: null,
            surgeFeePaise: 0,
            cartDiscounts: [],
            etaMinutes: 14,
            etaLabel: '14 mins',
            isAcceptingOrders: true,
          } as never;
        case 'PS_STORE_VERIFY_CART':
          throw new Error('Scheduled for Phase 5');
        default:
          throw new Error(`Unexpected command ${req.cmd}`);
      }
    },
  };
}

runSharedAdapterSuite(
  'Blinkit live adapter (with fixture bridge)',
  () =>
    createBlinkitAdapter({
      bridge: makeFakeBridge(),
      targetAddress: {
        id: 'a1',
        label: 'Home',
        text: 'Peerkankaranai, Chennai 600063',
        pinCode: '600063',
        lat: 12.9056,
        lng: 80.0956,
        createdAt: 1,
        updatedAt: 1,
      },
    }),
  { expectListings: true },
);

describe('Blinkit card parser', () => {
  it('extracts prid, pack size, prices, and out-of-stock state', () => {
    const listings = parseBlinkitCards(SAMPLE_BLINKIT_CARDS, 14);
    expect(listings).toHaveLength(2);
    expect(listings[0]).toMatchObject({
      storeId: 'blinkit',
      productId: '19512',
      pricePaise: 6900,
      mrpPaise: 7400,
      packSize: 1,
      unit: 'l',
      availability: 'available',
      etaMinutes: 14,
    });
    expect(listings[1]).toMatchObject({
      productId: '98765',
      availability: 'out_of_stock',
      packSize: 6,
      unit: 'pc',
    });
  });
});
