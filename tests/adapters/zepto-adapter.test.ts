import { describe, expect, it } from 'vitest';
import { createZeptoAdapter } from '@/adapters/zepto/adapter';
import { parseZeptoCards } from '@/adapters/zepto/parser';
import type { LiveTabBridge } from '@/platform/store-bridge';
import { runSharedAdapterSuite } from './shared-suite';

const SAMPLE_CARDS = [
  {
    href: '/pn/amul-taaza-toned-fresh-milk/pvid/abc-123-def',
    title: 'Amul Taaza Toned Fresh Milk',
    packText: '1 L',
    sellingPriceText: '₹72',
    mrpText: '₹74',
    cardText: 'Amul Taaza Toned Fresh Milk 1 L ₹72 ₹74 ADD',
  },
  {
    href: '/pn/amul-butter-sold-out/pvid/xyz-999',
    title: 'Amul Pasteurised Butter',
    packText: '500 g',
    sellingPriceText: '₹275',
    mrpText: '₹285',
    cardText: 'Amul Pasteurised Butter 500 g ₹275 ₹285 Sold Out',
    isOutOfStock: true,
  },
];

function makeFakeBridge(): LiveTabBridge {
  return {
    async ensureStoreTab() {
      return 101;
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
            text: 'Perungalathur, Chennai 600063',
            pinCode: '600063',
            matchesTarget: true,
          } as never;
        case 'PS_STORE_SEARCH':
          return parseZeptoCards(SAMPLE_CARDS, 11) as never;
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
            etaMinutes: 11,
            etaLabel: '11 mins',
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
  'Zepto live adapter (with fixture bridge)',
  () =>
    createZeptoAdapter({
      bridge: makeFakeBridge(),
      targetAddress: {
        id: 'a1',
        label: 'Home',
        text: 'Perungalathur, Chennai 600063',
        pinCode: '600063',
        lat: 12.9056,
        lng: 80.0956,
        createdAt: 1,
        updatedAt: 1,
      },
    }),
  { expectListings: true },
);

describe('Zepto card parser', () => {
  it('parses selling price, MRP, pack size, pvid, and sold-out state', () => {
    const listings = parseZeptoCards(SAMPLE_CARDS, 11);
    expect(listings).toHaveLength(2);
    expect(listings[0]).toMatchObject({
      storeId: 'zepto',
      productId: 'abc-123-def',
      pricePaise: 7200,
      mrpPaise: 7400,
      packSize: 1,
      unit: 'l',
      availability: 'available',
      etaMinutes: 11,
    });
    expect(listings[1]?.availability).toBe('out_of_stock');
  });

  it('infers prices from combined cardText when explicit testids change', () => {
    const listings = parseZeptoCards([
      {
        href: '/pn/tata-salt/pvid/salt-1',
        imageAlt: 'Tata Salt Iodised 1 kg',
        cardText: 'Tata Salt Iodised 1 kg ₹28 ₹30 Only 2 left ADD',
      },
    ]);
    expect(listings[0]).toMatchObject({
      pricePaise: 2800,
      mrpPaise: 3000,
      packSize: 1,
      unit: 'kg',
      stockLimit: 2,
    });
  });

  it('parses separated rupee glyph and amount in Zepto card text', () => {
    const listings = parseZeptoCards([
      {
        href: '/pn/amul-milk/pvid/milk-sep',
        imageAlt: 'Amul Taaza Toned Milk 1L',
        cardText: 'Amul Taaza Toned Milk 1 L ₹ · 80 ₹ · 85 ADD',
      },
    ]);
    expect(listings[0]).toMatchObject({
      pricePaise: 8000,
      mrpPaise: 8500,
    });
  });

  it('never mistakes "₹1 OFF" or "SAVE ₹40" discount badges for the selling price', () => {
    const salt = parseZeptoCards([
      {
        href: '/pn/tata-salt/pvid/salt-real',
        title: 'Tata Salt Vacuum Evaporated Iodised',
        packText: '1 kg',
        cardText: '₹1 OFF Tata Salt Vacuum Evaporated Iodised 1 kg ₹27 ₹28 ADD',
      },
    ]);
    expect(salt[0]).toMatchObject({
      pricePaise: 2700,
      mrpPaise: 2800,
    });

    const saltExplicitBadBadge = parseZeptoCards([
      {
        href: '/pn/tata-salt/pvid/salt-bad-badge',
        title: 'Tata Salt Iodised',
        packText: '1 kg',
        sellingPriceText: '₹1',
        mrpText: '₹28',
        cardText: '₹1 OFF Tata Salt Iodised 1 kg ₹27 ₹28 ADD',
      },
    ]);
    expect(saltExplicitBadBadge[0]).toMatchObject({
      pricePaise: 2700,
      mrpPaise: 2800,
    });

    const atta = parseZeptoCards([
      {
        href: '/pn/aashirvaad-atta/pvid/atta-real',
        title: 'Aashirvaad Whole Wheat Atta',
        packText: '5 kg',
        cardText: 'Save ₹40 Aashirvaad Whole Wheat Atta 5 kg ₹259 ₹299 Earn ₹5 Z-Coins ADD',
      },
    ]);
    expect(atta[0]).toMatchObject({
      pricePaise: 25900,
      mrpPaise: 29900,
    });

    const olive = parseZeptoCards([
      {
        href: '/pn/olive-oil/pvid/olive-k-off',
        title: 'Extra Virgin Olive Oil',
        packText: '1 ltr',
        cardText: '₹1,499 ₹2,599 ₹1.1K OFF Flat 5% cashback ADD',
      },
    ]);
    expect(olive[0]).toMatchObject({
      pricePaise: 149900,
      mrpPaise: 259900,
      packSize: 1,
      unit: 'l',
    });
  });

  it('disables failing SPA search after two consecutive SPA_SEARCH_UNAVAILABLE misses and navigates directly afterwards', async () => {
    const calls: string[] = [];
    const bridge: LiveTabBridge = {
      async ensureStoreTab(_id, url) {
        calls.push(`ensure:${url}`);
        return 77;
      },
      async navigateTab(_tabId, url) {
        calls.push(`nav:${url}`);
      },
      async sendCommand(_tabId, req) {
        if (req.cmd === 'PS_STORE_GET_SESSION') {
          return { status: 'ready', loggedIn: true } as never;
        }
        if (req.cmd === 'PS_STORE_SEARCH') {
          calls.push(`search:spa=${Boolean(req.preferInPageSearch)}:${req.query ?? ''}`);
          if (req.preferInPageSearch) {
            throw new Error('SPA_SEARCH_UNAVAILABLE');
          }
          return parseZeptoCards(SAMPLE_CARDS, 8) as never;
        }
        return {} as never;
      },
    };
    const adapter = createZeptoAdapter({
      bridge,
      targetAddress: {
        id: 'a1',
        label: 'Home',
        text: 'Perungalathur, Chennai 600063',
        pinCode: '600063',
        lat: 12.9056,
        lng: 80.0956,
        createdAt: 1,
        updatedAt: 1,
      },
    });
    await adapter.getSession();
    const first = await adapter.search({
      id: 'i1',
      rawText: 'Amul Taaza Toned Milk 1L',
      name: 'Taaza Milk',
      brand: 'Amul',
      variant: 'toned',
      packSize: 1,
      unit: 'l',
      quantity: 1,
      allowOtherBrands: false,
      allowOtherPackSizes: false,
    });
    const second = await adapter.search({
      id: 'i2',
      rawText: 'Tata Salt Iodised 1 kg',
      name: 'Salt',
      brand: 'Tata',
      variant: 'iodised',
      packSize: 1,
      unit: 'kg',
      quantity: 1,
      allowOtherBrands: false,
      allowOtherPackSizes: false,
    });

    const third = await adapter.search({
      id: 'i3',
      rawText: 'Brown Eggs 6 pcs',
      name: 'Eggs',
      variant: 'brown',
      packSize: 6,
      unit: 'pc',
      quantity: 1,
      allowOtherBrands: false,
      allowOtherPackSizes: false,
    });

    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(third).toHaveLength(2);
    expect(calls.filter((c) => c.startsWith('search:spa=true'))).toHaveLength(2);
    expect(
      calls.filter((c) => c.startsWith('nav:https://www.zepto.com/search?')),
    ).toHaveLength(3);
  });
});
