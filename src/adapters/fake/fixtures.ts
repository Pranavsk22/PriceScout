import {
  STORE_CATALOG,
  type FeeRules,
  type Listing,
  type Offer,
  type SimulationScenario,
  type StoreId,
  type Unit,
} from '@/core';

export interface FakeCatalogEntry {
  productId: string;
  matchTokens: readonly string[];
  title: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  mrpRupees: number;
  priceRupees: number;
  membershipPriceRupees?: number;
  isMemberActive?: boolean;
  availability?: Listing['availability'];
  stockLimit?: number;
  offers?: Offer[];
  reason?: string;
}

export interface FakeStoreScenarioConfig {
  sessionStatus: 'ready' | 'login_needed' | 'blocked';
  locationMatches: boolean;
  locationLabel: string;
  locationText: string;
  pinCode: string;
  existingCartItemCount: number;
  feeRules: FeeRules;
  /** Optional simulated cart verification price drift in paise per productId. */
  verifyPriceDriftPaise?: Record<string, number>;
  catalog: readonly FakeCatalogEntry[];
}

function makeListing(
  storeId: StoreId,
  entry: FakeCatalogEntry,
  etaMinutes: number | null,
): Listing {
  const base = STORE_CATALOG[storeId].baseUrl;
  return {
    storeId,
    productId: entry.productId,
    title: entry.title,
    brand: entry.brand,
    variant: entry.variant,
    packSize: entry.packSize,
    unit: entry.unit,
    mrpPaise: Math.round(entry.mrpRupees * 100),
    pricePaise: Math.round(entry.priceRupees * 100),
    membershipPricePaise:
      entry.membershipPriceRupees !== undefined
        ? Math.round(entry.membershipPriceRupees * 100)
        : undefined,
    isMemberActive: entry.isMemberActive,
    availability: entry.availability ?? 'available',
    stockLimit: entry.stockLimit,
    etaMinutes,
    etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
    offers: entry.offers ? [...entry.offers] : [],
    productUrl: `${base}/pn/${encodeURIComponent(entry.productId)}`,
    reason: entry.reason,
  };
}

export function buildListingFromFixture(
  storeId: StoreId,
  entry: FakeCatalogEntry,
  etaMinutes: number | null,
): Listing {
  return makeListing(storeId, entry, etaMinutes);
}

const DEFAULT_GROCERY_LIST_TEXT = `Amul Taaza Toned Milk 1L
Aashirvaad Whole Wheat Atta 5 kg
Tata Salt Iodised 1 kg
Fortune Sunlite Refined Oil 1 L
Brown Eggs 6 pcs
Maggi Masala Noodles 280g x 3`;

export const SAMPLE_GROCERY_LISTS: Readonly<Record<SimulationScenario, string>> = {
  default: DEFAULT_GROCERY_LIST_TEXT,
  case_a: `Item 1
Item 2
Item 3
Item 4
Item 5`,
  case_b: `Item 1
Item 2
Item 3
Item 4
Item 5`,
  edge_cases: `Amul Taaza Toned Milk 1L
Aashirvaad Whole Wheat Atta 5 kg
Maggi Masala Noodles 280g x 3
Organic Honey 500g`,
  worst_case: `Kacchi Ghani Cold-Pressed Extra Virgin Mustard Oil Heritage Reserve 1 L
Salt x 12
ताज़ा दूध 1L
NorthwindOrganicColdPressedMultigrainBlend1000g
Unavailable Exotic Truffle Butter 200g`,
};

function makeCaseEntry(num: number, priceRupees: number): FakeCatalogEntry {
  return {
    productId: `case-item-${num}`,
    matchTokens: [`item ${num}`, `item${num}`],
    title: `Item ${num}`,
    mrpRupees: priceRupees + 10,
    priceRupees,
  };
}

const STANDARD_CASE_FEES = (etaMinutes: number): FeeRules => ({
  deliveryFeePaise: 3000, // ₹30 under ₹199
  freeDeliveryThresholdPaise: 19900,
  handlingFeePaise: 1000, // ₹10
  platformFeePaise: 0,
  smallCartFeePaise: 0,
  smallCartThresholdPaise: null,
  surgeFeePaise: 0,
  cartDiscounts: [],
  etaMinutes,
  etaLabel: `${etaMinutes} mins`,
  isAcceptingOrders: true,
});

function buildDefaultCatalog(storeId: StoreId): FakeCatalogEntry[] {
  switch (storeId) {
    case 'zepto':
      return [
        {
          productId: 'zep-amul-taaza-1l',
          matchTokens: ['milk', 'amul', 'taaza', 'toned'],
          title: 'Amul Taaza Toned Fresh Milk',
          brand: 'Amul',
          variant: 'toned',
          packSize: 1,
          unit: 'l',
          mrpRupees: 74,
          priceRupees: 72,
        },
        {
          productId: 'zep-amul-taaza-500ml',
          matchTokens: ['milk', 'amul', 'taaza', 'toned'],
          title: 'Amul Taaza Toned Milk Pouch',
          brand: 'Amul',
          variant: 'toned',
          packSize: 500,
          unit: 'ml',
          mrpRupees: 29,
          priceRupees: 28,
        },
        {
          productId: 'zep-aashirvaad-atta-5kg',
          matchTokens: ['atta', 'aashirvaad', 'wheat'],
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 5,
          unit: 'kg',
          mrpRupees: 299,
          priceRupees: 249,
          offers: [
            {
              kind: 'note_only',
              noteType: 'bank',
              label: '10% off with HDFC card (not applied)',
            },
          ],
        },
        {
          productId: 'zep-tata-salt-1kg',
          matchTokens: ['salt', 'tata', 'iodised'],
          title: 'Tata Salt Iodised',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 30,
          priceRupees: 28,
        },
        {
          productId: 'zep-fortune-oil-1l',
          matchTokens: ['oil', 'fortune', 'sunlite', 'refined'],
          title: 'Fortune Sunlite Refined Sunflower Oil',
          brand: 'Fortune',
          variant: 'refined',
          packSize: 1,
          unit: 'l',
          mrpRupees: 165,
          priceRupees: 139,
        },
        {
          productId: 'zep-brown-eggs-6',
          matchTokens: ['egg', 'eggs', 'brown'],
          title: 'Farm Fresh Brown Eggs',
          variant: 'brown',
          packSize: 6,
          unit: 'pc',
          mrpRupees: 78,
          priceRupees: 68,
        },
        {
          productId: 'zep-maggi-280g',
          matchTokens: ['maggi', 'noodle', 'noodles', 'masala'],
          title: 'Maggi 2-Minute Masala Noodles',
          brand: 'Maggi',
          variant: 'masala',
          packSize: 280,
          unit: 'g',
          mrpRupees: 60,
          priceRupees: 57,
          offers: [{ kind: 'multi_buy', buyQty: 2, freeQty: 1, label: 'Buy 2 Get 1 Free' }],
        },
        {
          productId: 'zep-honey-500g',
          matchTokens: ['honey', 'organic'],
          title: 'Organic India Wild Forest Honey',
          brand: 'Organic India',
          variant: 'organic',
          packSize: 500,
          unit: 'g',
          mrpRupees: 360,
          priceRupees: 315,
        },
        {
          productId: 'zep-onions-1kg',
          matchTokens: ['onion', 'onions', 'pyaaz'],
          title: 'Fresh Onion (Pyaaz)',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 55,
          priceRupees: 39,
        },
      ];
    case 'blinkit':
      return [
        {
          productId: 'blk-amul-taaza-1l',
          matchTokens: ['milk', 'amul', 'taaza', 'toned'],
          title: 'Amul Taaza Toned Milk',
          brand: 'Amul',
          variant: 'toned',
          packSize: 1,
          unit: 'l',
          mrpRupees: 74,
          priceRupees: 69,
        },
        {
          productId: 'blk-aashirvaad-atta-5kg',
          matchTokens: ['atta', 'aashirvaad', 'wheat'],
          title: 'Aashirvaad Shudh Chakki Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 5,
          unit: 'kg',
          mrpRupees: 299,
          priceRupees: 265,
        },
        {
          productId: 'blk-tata-salt-1kg',
          matchTokens: ['salt', 'tata', 'iodised'],
          title: 'Tata Vacuum Evaporated Iodised Salt',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 30,
          priceRupees: 26,
        },
        {
          productId: 'blk-fortune-oil-1l',
          matchTokens: ['oil', 'fortune', 'sunlite', 'refined'],
          title: 'Fortune Sunlite Refined Oil',
          brand: 'Fortune',
          variant: 'refined',
          packSize: 1,
          unit: 'l',
          mrpRupees: 165,
          priceRupees: 148,
        },
        {
          productId: 'blk-brown-eggs-6',
          matchTokens: ['egg', 'eggs', 'brown'],
          title: 'Country Brown Eggs',
          variant: 'brown',
          packSize: 6,
          unit: 'pc',
          mrpRupees: 78,
          priceRupees: 62,
        },
        {
          productId: 'blk-maggi-280g',
          matchTokens: ['maggi', 'noodle', 'noodles', 'masala'],
          title: 'Maggi Masala Instant Noodles',
          brand: 'Maggi',
          variant: 'masala',
          packSize: 280,
          unit: 'g',
          mrpRupees: 60,
          priceRupees: 54,
        },
        {
          productId: 'blk-amul-butter-100g',
          matchTokens: ['butter', 'amul'],
          title: 'Amul Pasteurised Butter',
          brand: 'Amul',
          packSize: 100,
          unit: 'g',
          mrpRupees: 62,
          priceRupees: 58,
        },
      ];
    case 'instamart':
      return [
        {
          productId: 'ins-amul-taaza-1l',
          matchTokens: ['milk', 'amul', 'taaza', 'toned'],
          title: 'Amul Taaza Toned Milk',
          brand: 'Amul',
          variant: 'toned',
          packSize: 1,
          unit: 'l',
          mrpRupees: 74,
          priceRupees: 73,
          membershipPriceRupees: 68,
          isMemberActive: false,
        },
        {
          productId: 'ins-aashirvaad-atta-5kg',
          matchTokens: ['atta', 'aashirvaad', 'wheat'],
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 5,
          unit: 'kg',
          mrpRupees: 299,
          priceRupees: 256,
        },
        {
          productId: 'ins-tata-salt-1kg',
          matchTokens: ['salt', 'tata', 'iodised'],
          title: 'Tata Salt Iodised',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 30,
          priceRupees: 27,
        },
        {
          productId: 'ins-fortune-oil-1l',
          matchTokens: ['oil', 'fortune', 'sunlite', 'refined'],
          title: 'Fortune Sunlite Refined Oil',
          brand: 'Fortune',
          variant: 'refined',
          packSize: 1,
          unit: 'l',
          mrpRupees: 165,
          priceRupees: 132,
        },
        {
          productId: 'ins-brown-eggs-6',
          matchTokens: ['egg', 'eggs', 'brown'],
          title: 'Brown Eggs Pack',
          variant: 'brown',
          packSize: 6,
          unit: 'pc',
          mrpRupees: 78,
          priceRupees: 72,
          availability: 'out_of_stock',
          reason: 'Out of stock at nearby dark store',
        },
        {
          productId: 'ins-maggi-280g',
          matchTokens: ['maggi', 'noodle', 'noodles', 'masala'],
          title: 'Maggi Masala Noodles',
          brand: 'Maggi',
          variant: 'masala',
          packSize: 280,
          unit: 'g',
          mrpRupees: 60,
          priceRupees: 56,
          offers: [
            { kind: 'bundle_price', bundleQty: 2, bundlePricePaise: 9800, label: '2 for ₹98' },
          ],
        },
      ];
    case 'bigbasket':
      return [
        {
          productId: 'bb-amul-taaza-1l',
          matchTokens: ['milk', 'amul', 'taaza', 'toned'],
          title: 'Amul Taaza Toned Milk',
          brand: 'Amul',
          variant: 'toned',
          packSize: 1,
          unit: 'l',
          mrpRupees: 74,
          priceRupees: 67,
        },
        {
          productId: 'bb-aashirvaad-atta-5kg',
          matchTokens: ['atta', 'aashirvaad', 'wheat'],
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 5,
          unit: 'kg',
          mrpRupees: 299,
          priceRupees: 238,
        },
        {
          productId: 'bb-tata-salt-1kg',
          matchTokens: ['salt', 'tata', 'iodised'],
          title: 'Tata Salt Iodised',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 30,
          priceRupees: 25,
        },
      ];
    case 'amazon':
      return [
        {
          productId: 'amz-aashirvaad-atta-5kg',
          matchTokens: ['atta', 'aashirvaad', 'wheat'],
          title: 'Aashirvaad Whole Wheat Atta',
          brand: 'Aashirvaad',
          variant: 'whole wheat',
          packSize: 5,
          unit: 'kg',
          mrpRupees: 299,
          priceRupees: 232,
        },
        {
          productId: 'amz-fortune-oil-1l',
          matchTokens: ['oil', 'fortune', 'sunlite', 'refined'],
          title: 'Fortune Sunlite Refined Sunflower Oil',
          brand: 'Fortune',
          variant: 'refined',
          packSize: 1,
          unit: 'l',
          mrpRupees: 165,
          priceRupees: 129,
        },
      ];
    case 'flipkart':
      return [
        {
          productId: 'flk-tata-salt-1kg',
          matchTokens: ['salt', 'tata', 'iodised'],
          title: 'Tata Salt Iodised',
          brand: 'Tata',
          variant: 'iodised',
          packSize: 1,
          unit: 'kg',
          mrpRupees: 30,
          priceRupees: 24,
        },
        {
          productId: 'flk-maggi-140g',
          matchTokens: ['maggi', 'noodle', 'noodles', 'masala'],
          title: 'Maggi Masala Noodles (Smaller Pack)',
          brand: 'Maggi',
          variant: 'masala',
          packSize: 140,
          unit: 'g',
          mrpRupees: 30,
          priceRupees: 28,
        },
      ];
  }
}

export function getFakeStoreConfig(
  storeId: StoreId,
  scenario: SimulationScenario,
  targetPinCode: string,
): FakeStoreScenarioConfig {
  const defaultFees: Readonly<Record<StoreId, FeeRules>> = {
    zepto: {
      deliveryFeePaise: 2500,
      freeDeliveryThresholdPaise: 19900,
      handlingFeePaise: 900,
      platformFeePaise: 0,
      smallCartFeePaise: 1500,
      smallCartThresholdPaise: 14900,
      surgeFeePaise: 0,
      cartDiscounts: [
        {
          id: 'zep-auto-20',
          label: '₹20 off above ₹450',
          minSubtotalPaise: 45000,
          discountPaise: 2000,
        },
      ],
      etaMinutes: 11,
      etaLabel: '11 mins',
      isAcceptingOrders: true,
    },
    blinkit: {
      deliveryFeePaise: 2500,
      freeDeliveryThresholdPaise: 19900,
      handlingFeePaise: 500,
      platformFeePaise: 0,
      smallCartFeePaise: 2000,
      smallCartThresholdPaise: 9900,
      surgeFeePaise: 0,
      cartDiscounts: [],
      etaMinutes: 14,
      etaLabel: '14 mins',
      isAcceptingOrders: true,
    },
    instamart: {
      deliveryFeePaise: 3000,
      freeDeliveryThresholdPaise: 24900,
      handlingFeePaise: 1000,
      platformFeePaise: 300,
      smallCartFeePaise: 0,
      smallCartThresholdPaise: null,
      surgeFeePaise: 0,
      cartDiscounts: [],
      etaMinutes: 18,
      etaLabel: '18 mins',
      isAcceptingOrders: true,
    },
    bigbasket: {
      deliveryFeePaise: 3000,
      freeDeliveryThresholdPaise: 30000,
      handlingFeePaise: 600,
      platformFeePaise: 0,
      smallCartFeePaise: 0,
      smallCartThresholdPaise: null,
      surgeFeePaise: 0,
      cartDiscounts: [],
      etaMinutes: 90,
      etaLabel: '90 mins',
      isAcceptingOrders: true,
    },
    amazon: {
      deliveryFeePaise: 3900,
      freeDeliveryThresholdPaise: 49900,
      handlingFeePaise: 0,
      platformFeePaise: 500,
      smallCartFeePaise: 0,
      smallCartThresholdPaise: null,
      surgeFeePaise: 0,
      cartDiscounts: [],
      etaMinutes: 120,
      etaLabel: '2 hrs',
      isAcceptingOrders: true,
    },
    flipkart: {
      deliveryFeePaise: 2900,
      freeDeliveryThresholdPaise: 29900,
      handlingFeePaise: 500,
      platformFeePaise: 0,
      smallCartFeePaise: 0,
      smallCartThresholdPaise: null,
      surgeFeePaise: 0,
      cartDiscounts: [],
      etaMinutes: null,
      etaLabel: null,
      isAcceptingOrders: true,
    },
  };

  if (scenario === 'case_a') {
    const isZepto = storeId === 'zepto';
    const isBlinkit = storeId === 'blinkit';
    return {
      sessionStatus: 'ready',
      locationMatches: true,
      locationLabel: 'Home',
      locationText: `Simulated area ${targetPinCode}`,
      pinCode: targetPinCode,
      existingCartItemCount: 0,
      feeRules: STANDARD_CASE_FEES(isZepto ? 12 : 15),
      catalog: isZepto
        ? [
            makeCaseEntry(1, 70),
            makeCaseEntry(2, 70),
            makeCaseEntry(3, 60),
            makeCaseEntry(4, 90),
            makeCaseEntry(5, 90),
          ]
        : isBlinkit
          ? [
              makeCaseEntry(1, 80),
              makeCaseEntry(2, 80),
              makeCaseEntry(3, 70),
              makeCaseEntry(4, 70),
              makeCaseEntry(5, 70),
            ]
          : [],
    };
  }

  if (scenario === 'case_b') {
    const isZepto = storeId === 'zepto';
    const isBlinkit = storeId === 'blinkit';
    return {
      sessionStatus: 'ready',
      locationMatches: true,
      locationLabel: 'Home',
      locationText: `Simulated area ${targetPinCode}`,
      pinCode: targetPinCode,
      existingCartItemCount: 0,
      feeRules: STANDARD_CASE_FEES(isZepto ? 12 : 18),
      catalog: isZepto
        ? [
            makeCaseEntry(1, 70),
            makeCaseEntry(2, 70),
            makeCaseEntry(3, 60),
            makeCaseEntry(4, 130),
            makeCaseEntry(5, 130),
          ]
        : isBlinkit
          ? [
              makeCaseEntry(1, 100),
              makeCaseEntry(2, 100),
              makeCaseEntry(3, 100),
              makeCaseEntry(4, 70),
              makeCaseEntry(5, 70),
            ]
          : [],
    };
  }

  if (scenario === 'edge_cases') {
    if (storeId === 'instamart') {
      return {
        sessionStatus: 'login_needed',
        locationMatches: true,
        locationLabel: 'Home',
        locationText: `Simulated area ${targetPinCode}`,
        pinCode: targetPinCode,
        existingCartItemCount: 0,
        feeRules: defaultFees[storeId],
        catalog: buildDefaultCatalog(storeId),
      };
    }
    if (storeId === 'bigbasket') {
      return {
        sessionStatus: 'blocked',
        locationMatches: true,
        locationLabel: 'Home',
        locationText: `Simulated area ${targetPinCode}`,
        pinCode: targetPinCode,
        existingCartItemCount: 0,
        feeRules: defaultFees[storeId],
        catalog: buildDefaultCatalog(storeId),
      };
    }
    if (storeId === 'amazon') {
      return {
        sessionStatus: 'ready',
        locationMatches: false,
        locationLabel: 'Old Office',
        locationText: 'Mismatched PIN 400001 (simulated)',
        pinCode: '400001',
        existingCartItemCount: 0,
        feeRules: defaultFees[storeId],
        catalog: buildDefaultCatalog(storeId),
      };
    }
  }

  if (scenario === 'worst_case') {
    const isZepto = storeId === 'zepto';
    const isBlinkit = storeId === 'blinkit';
    const isFlipkart = storeId === 'flipkart';
    return {
      sessionStatus: 'ready',
      locationMatches: true,
      locationLabel: 'Home (Very Long Apartment Complex Name Tower-B Wing-4)',
      locationText:
        'Flat 1402-B, Sri Lakshmi Narayana Residency, 100 Feet Road, Indiranagar Stage 2, Bengaluru 560038',
      pinCode: targetPinCode,
      existingCartItemCount: isZepto ? 1 : 0,
      feeRules: {
        ...defaultFees[storeId],
        etaMinutes: isFlipkart ? null : isZepto ? 1 : 18,
        etaLabel: isFlipkart ? null : isZepto ? '1 min' : '18 mins',
        surgeFeePaise: isBlinkit ? 2500 : 0,
        surgeLabel: isBlinkit ? 'Peak monsoon demand surge charge' : undefined,
      },
      catalog: [
        {
          productId: `${storeId}-worst-oil`,
          matchTokens: ['mustard', 'oil', 'kacchi', 'ghani', 'heritage'],
          title:
            'Kacchi Ghani Cold-Pressed Extra Virgin Mustard Oil — Limited Heritage Reserve Glass Bottle Edition',
          packSize: 1,
          unit: 'l',
          mrpRupees: 128450,
          priceRupees: isZepto ? 124990 : 126500,
          offers: [
            {
              kind: 'note_only',
              noteType: 'bank',
              label:
                'Up to ₹5,000 instant discount with select co-branded credit cards (minimum spend conditions apply — not deducted)',
            },
          ],
        },
        {
          productId: `${storeId}-worst-salt`,
          matchTokens: ['salt'],
          title: 'Salt',
          mrpRupees: 30,
          priceRupees: isZepto ? 28 : 26,
          stockLimit: isZepto ? 2 : 20,
        },
        {
          productId: `${storeId}-worst-milk-hi`,
          matchTokens: ['ताज़ा', 'दूध', 'milk'],
          title: 'ताज़ा फुल क्रीम दूध (Devanagari Title Check)',
          packSize: 1,
          unit: 'l',
          mrpRupees: 74,
          priceRupees: isBlinkit ? 68 : 70,
        },
        {
          productId: `${storeId}-worst-unbroken`,
          matchTokens: ['northwindorganiccoldpressedmultigrainblend1000g', 'northwind'],
          title: 'NorthwindOrganicColdPressedMultigrainBlend1000gPackOfOne',
          mrpRupees: 499,
          priceRupees: isZepto ? 429 : 445,
        },
      ],
    };
  }

  return {
    sessionStatus: 'ready',
    locationMatches: true,
    locationLabel: 'Home',
    locationText: `Simulated area ${targetPinCode}`,
    pinCode: targetPinCode,
    existingCartItemCount: storeId === 'zepto' ? 2 : 0, // Triggers FR-62 existing-cart prompt!
    feeRules: defaultFees[storeId],
    verifyPriceDriftPaise: storeId === 'zepto' ? { 'zep-amul-taaza-1l': 400 } : undefined,
    catalog: buildDefaultCatalog(storeId),
  };
}
