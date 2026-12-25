import { describe, expect, it } from 'vitest';
import {
  computeFeeBreakdown,
  computeLinePrice,
  priceStoreOrder,
  type FeeRules,
  type Listing,
} from '@/core';

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    storeId: 'zepto',
    productId: 'p-1',
    title: 'Maggi Noodles',
    mrpPaise: 6000,
    pricePaise: 5000,
    availability: 'available',
    offers: [],
    productUrl: 'https://www.zeptonow.com/pn/p-1',
    ...overrides,
  };
}

const BASE_FEES: FeeRules = {
  deliveryFeePaise: 3000,
  freeDeliveryThresholdPaise: 19900,
  handlingFeePaise: 1000,
  platformFeePaise: 300,
  smallCartFeePaise: 1500,
  smallCartThresholdPaise: 10000,
  surgeFeePaise: 500,
  surgeLabel: 'Rain surge',
  cartDiscounts: [
    { id: 'd1', label: '₹20 off above ₹250', minSubtotalPaise: 25000, discountPaise: 2000 },
    { id: 'd2', label: '₹40 off above ₹500', minSubtotalPaise: 50000, discountPaise: 4000 },
    {
      id: 'd3',
      label: '₹10 stackable bonus',
      minSubtotalPaise: 20000,
      discountPaise: 1000,
      stackable: true,
    },
  ],
  etaMinutes: 12,
  etaLabel: '12 mins',
  isAcceptingOrders: true,
};

describe('pricing, offers & fees (FR-40 to FR-45, AC-06)', () => {
  it('AC-06: buy 2 get 1 charges for 2 when quantity is 3', () => {
    const listing = makeListing({
      pricePaise: 5700,
      offers: [{ kind: 'multi_buy', buyQty: 2, freeQty: 1, label: 'Buy 2 Get 1 Free' }],
    });
    const res3 = computeLinePrice(listing, 3);
    expect(res3.lineTotalPaise).toBe(11400);
    expect(res3.discountPaise).toBe(5700);
    expect(res3.appliedOfferLabel).toBe('Buy 2 Get 1 Free');

    const res4 = computeLinePrice(listing, 4);
    expect(res4.lineTotalPaise).toBe(17100);
  });

  it('applies bundle pricing only when cheaper than unit price', () => {
    const listing = makeListing({
      pricePaise: 5600,
      offers: [
        { kind: 'bundle_price', bundleQty: 2, bundlePricePaise: 9800, label: '2 for ₹98' },
      ],
    });
    const res = computeLinePrice(listing, 3);
    expect(res.lineTotalPaise).toBe(9800 + 5600);
    expect(res.discountPaise).toBe(1400);
  });

  it('FR-44 & FR-45: never subtracts coupon/bank notes and honours membership eligibility', () => {
    const listing = makeListing({
      pricePaise: 7300,
      membershipPricePaise: 6800,
      isMemberActive: false,
      offers: [{ kind: 'note_only', noteType: 'bank', label: '10% HDFC offer' }],
    });
    const nonMember = computeLinePrice(listing, 1);
    expect(nonMember.lineTotalPaise).toBe(7300);
    expect(nonMember.notes).toEqual(['10% HDFC offer']);

    const member = computeLinePrice({ ...listing, isMemberActive: true }, 1);
    expect(member.lineTotalPaise).toBe(6800);
  });

  it('computes delivery, small-cart, handling, platform, surge, and auto cart discounts', () => {
    const empty = computeFeeBreakdown(0, BASE_FEES);
    expect(empty.totalFeesPaise).toBe(0);

    const small = computeFeeBreakdown(8000, BASE_FEES);
    expect(small.deliveryFeePaise).toBe(3000);
    expect(small.smallCartFeePaise).toBe(1500);
    expect(small.totalFeesPaise).toBe(3000 + 1500 + 1000 + 300 + 500);
    expect(small.totalAutoDiscountPaise).toBe(0);

    const large = computeFeeBreakdown(52000, BASE_FEES);
    expect(large.deliveryFeePaise).toBe(0);
    expect(large.smallCartFeePaise).toBe(0);
    // Best single (₹40) + stackable (₹10) = ₹50
    expect(large.totalAutoDiscountPaise).toBe(5000);
  });

  it('prices a full store order with exact landed cost equation', () => {
    const listing = makeListing({
      pricePaise: 10000,
      offers: [{ kind: 'note_only', noteType: 'coupon', label: 'SAVE50 coupon (manual)' }],
    });
    const order = priceStoreOrder(
      'zepto',
      [{ itemId: 'i1', itemName: 'Oil', listing, quantity: 3 }],
      BASE_FEES,
    );
    // Subtotal 30000, auto discount: 2000 + 1000 = 3000, fees: 0 deliv + 1000 hand + 300 plat + 500 surge = 1800
    expect(order.itemSubtotalPaise).toBe(30000);
    expect(order.fees.totalAutoDiscountPaise).toBe(3000);
    expect(order.fees.totalFeesPaise).toBe(1800);
    expect(order.orderTotalPaise).toBe(30000 - 3000 + 1800);
    expect(order.notes).toContain('Rain surge');
    expect(order.notes).toContain('SAVE50 coupon (manual)');
  });
});
