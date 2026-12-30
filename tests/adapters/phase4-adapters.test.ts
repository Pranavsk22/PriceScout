import { describe, expect, it } from 'vitest';
import { createAmazonAdapter } from '@/adapters/amazon/adapter';
import { parseAmazonCards } from '@/adapters/amazon/parser';
import { createBigBasketAdapter } from '@/adapters/bigbasket/adapter';
import { cleanBigBasketTitle, parseBigBasketCards } from '@/adapters/bigbasket/parser';
import { createFlipkartAdapter } from '@/adapters/flipkart/adapter';
import { parseFlipkartCards } from '@/adapters/flipkart/parser';
import { createInstamartAdapter } from '@/adapters/instamart/adapter';
import { parseInstamartCards } from '@/adapters/instamart/parser';
import type { LiveTabBridge } from '@/adapters/shared/bridge-types';
import type { Address, Listing, StoreId } from '@/core';
import { runSharedAdapterSuite } from './shared-suite';

const ADDR: Address = {
  id: 'a1',
  label: 'Home',
  text: 'Perungalathur, Chennai 600063',
  pinCode: '600063',
  lat: 12.9056,
  lng: 80.0956,
  createdAt: 1,
  updatedAt: 1,
};

function makeBridge(listings: Listing[], etaMinutes: number | null): LiveTabBridge {
  return {
    async ensureStoreTab() {
      return 301;
    },
    async navigateTab() {
      return;
    },
    async sendCommand(_tabId, req) {
      if (req.cmd === 'PS_STORE_GET_SESSION') {
        return { status: 'ready', loggedIn: true } as never;
      }
      if (req.cmd === 'PS_STORE_GET_LOCATION') {
        return {
          text: 'Perungalathur, Chennai 600063',
          pinCode: '600063',
          matchesTarget: true,
        } as never;
      }
      if (req.cmd === 'PS_STORE_SEARCH') {
        return listings as never;
      }
      if (req.cmd === 'PS_STORE_GET_FEES') {
        return {
          deliveryFeePaise: 0,
          freeDeliveryThresholdPaise: null,
          handlingFeePaise: 0,
          platformFeePaise: 0,
          smallCartFeePaise: 0,
          smallCartThresholdPaise: null,
          surgeFeePaise: 0,
          cartDiscounts: [],
          etaMinutes,
          etaLabel: etaMinutes ? `${etaMinutes} mins` : null,
          isAcceptingOrders: true,
        } as never;
      }
      throw new Error(`Unexpected command ${req.cmd}`);
    },
  };
}

const INSTAMART_LISTINGS = parseInstamartCards(
  [
    {
      href: '/instamart/item/IM-MILK-1',
      title: 'Amul Taaza Homogenised Toned Milk',
      packText: '1 L',
      cardText: 'Save ₹4 Amul Taaza Homogenised Toned Milk 1 L ₹76 ₹80 ADD',
    },
    {
      href: '/instamart/item/IM-MILK-1',
      title: 'Amul Taaza Homogenised Toned Milk',
      packText: '1 L',
      cardText: '₹76 ₹80 ADD',
    },
    {
      href: '/instamart/item/IM-EGGS-6',
      title: 'Brown Eggs',
      packText: '6 pcs',
      cardText: 'Brown Eggs 6 pcs ₹68 ₹75 Sold Out',
      isOutOfStock: true,
    },
  ],
  12,
);

const BIGBASKET_LISTINGS = parseBigBasketCards(
  [
    {
      href: '/pd/400123/amul-taaza-toned-milk/',
      title: 'Amul Taaza Toned Milk',
      packText: '1 L',
      cardText: '₹78 ₹80 Add',
    },
  ],
  120,
);

const AMAZON_LISTINGS = parseAmazonCards(
  [
    {
      asin: 'B08TEST123',
      href: '/dp/B08TEST123',
      title: 'Amul Taaza Homogenised Toned Milk, 1L',
      sellingPriceText: '₹77',
      mrpText: '₹80',
      cardText: 'Amul Taaza Homogenised Toned Milk, 1L ₹77 ₹80 (₹7.70/100 ml)',
    },
    {
      asin: 'B08OUT4567',
      title: 'Fortune Sunflower Oil 1L',
      sellingPriceText: '₹165',
      cardText: 'Currently unavailable',
      isOutOfStock: true,
    },
  ],
  180,
);

const FLIPKART_LISTINGS = parseFlipkartCards(
  [
    {
      productId: 'ITM12345',
      href: '/amul-taaza/p/itm12345?marketplace=GROCERY',
      title: 'Amul Taaza Toned Milk 1 L',
      sellingPriceText: '₹75',
      mrpText: '₹80',
      cardText: '₹75 ₹80 6% off',
    },
  ],
  null,
);

function contractFor(storeId: StoreId, listings: Listing[], eta: number | null) {
  const bridge = makeBridge(listings, eta);
  switch (storeId) {
    case 'instamart':
      return createInstamartAdapter({ bridge, targetAddress: ADDR });
    case 'bigbasket':
      return createBigBasketAdapter({ bridge, targetAddress: ADDR });
    case 'amazon':
      return createAmazonAdapter({ bridge, targetAddress: ADDR });
    case 'flipkart':
      return createFlipkartAdapter({ bridge, targetAddress: ADDR });
    default:
      throw new Error('Unexpected store');
  }
}

runSharedAdapterSuite(
  'Swiggy Instamart live adapter (fixture bridge)',
  () => contractFor('instamart', INSTAMART_LISTINGS, 12),
  { expectListings: true },
);
runSharedAdapterSuite(
  'BigBasket live adapter (fixture bridge)',
  () => contractFor('bigbasket', BIGBASKET_LISTINGS, 120),
  { expectListings: true },
);
runSharedAdapterSuite(
  'Amazon.in Fresh live adapter (fixture bridge)',
  () => contractFor('amazon', AMAZON_LISTINGS, 180),
  { expectListings: true },
);
runSharedAdapterSuite(
  'Flipkart Grocery live adapter (fixture bridge)',
  () => contractFor('flipkart', FLIPKART_LISTINGS, null),
  { expectListings: true },
);

describe('Phase 4 card parsers', () => {
  it('deduplicates Instamart cards, strips Save ₹X promo text, and marks sold out', () => {
    expect(INSTAMART_LISTINGS).toHaveLength(2);
    expect(INSTAMART_LISTINGS[0]).toMatchObject({
      storeId: 'instamart',
      productId: 'IM-MILK-1',
      pricePaise: 7600,
      mrpPaise: 8000,
      packSize: 1,
      unit: 'l',
      availability: 'available',
    });
    expect(INSTAMART_LISTINGS[1]?.availability).toBe('out_of_stock');
  });

  it('extracts BigBasket SKU id from /pd/<id>/ URLs', () => {
    expect(BIGBASKET_LISTINGS[0]).toMatchObject({
      storeId: 'bigbasket',
      productId: '400123',
      pricePaise: 7800,
      mrpPaise: 8000,
    });
  });

  it('cleans glued BigBasket titles, strips rating blobs, and keeps McCain intact', () => {
    expect(
      cleanBigBasketTitle(
        'AmulTaaza Homogenised Toned Milk4.219130 Ratings200 ml - Tetra Pak',
      ),
    ).toBe('Amul Taaza Homogenised Toned Milk');
    expect(cleanBigBasketTitle('Tata SoulfullButter No Maida Rusk4.326 Ratings200 g')).toBe(
      'Tata Soulfull Butter No Maida Rusk',
    );
    expect(cleanBigBasketTitle('McCain French Fries 4.5 1,240 Ratings')).toBe(
      'McCain French Fries',
    );

    const parsed = parseBigBasketCards([
      {
        href: '/pd/900200/amul-taaza-200ml/',
        title: 'AmulTaaza Homogenised Toned Milk4.219130 Ratings200 ml - Tetra Pak',
        sellingPriceText: '₹18',
      },
    ]);
    expect(parsed[0]).toMatchObject({
      title: 'Amul Taaza Homogenised Toned Milk',
      packSize: 200,
      unit: 'ml',
      pricePaise: 1800,
    });
  });

  it('extracts Amazon ASIN, selling price, MRP, and unavailable flag', () => {
    expect(AMAZON_LISTINGS[0]).toMatchObject({
      storeId: 'amazon',
      productId: 'B08TEST123',
      pricePaise: 7700,
      mrpPaise: 8000,
    });
    expect(AMAZON_LISTINGS[1]?.availability).toBe('out_of_stock');
  });

  it('extracts Flipkart grocery item id and leaves unknown ETA as null', () => {
    expect(FLIPKART_LISTINGS[0]).toMatchObject({
      storeId: 'flipkart',
      productId: 'ITM12345',
      pricePaise: 7500,
      mrpPaise: 8000,
      etaMinutes: null,
    });
  });

  it('marks Flipkart cards with "Not deliverable" badge as not_serviceable', () => {
    const parsed = parseFlipkartCards([
      {
        productId: 'ITMSALT1',
        href: '/tata-salt/p/itmsalt1?marketplace=GROCERY',
        title: 'Tata Salt Iodised 1 kg',
        sellingPriceText: '₹28',
        mrpText: '₹32',
        cardText: 'Tata Salt Iodised 1 kg ₹28 ₹32 Not deliverable',
        isNotDeliverable: true,
      },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      storeId: 'flipkart',
      availability: 'not_serviceable',
      pricePaise: 2800,
      mrpPaise: 3200,
    });
    expect(parsed[0]?.reason).toMatch(/not deliverable/i);
  });
});
