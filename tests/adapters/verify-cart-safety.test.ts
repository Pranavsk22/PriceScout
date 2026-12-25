// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { LiveTabBridge } from '@/adapters/shared/bridge-types';
import { verifyCartViaBridge } from '@/adapters/shared/cart-verify';
import { assertNotCheckoutAction } from '@/adapters/shared/guards';
import { handleAddToCart, parseCartBillText } from '@/content/store-agent';
import type { CartLine } from '@/core';

describe('Phase 5 T5.1 cart verification safety (NFR-08, AC-10)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    'Checkout',
    'Proceed to Pay',
    'Click to Pay ₹868',
    'Place Order',
    'Buy Now',
    'Complete Payment',
    'UPI Pay',
    'Submit Order',
  ])('refuses to interact with forbidden label "%s"', (label) => {
    expect(() => assertNotCheckoutAction(label)).toThrow(/NFR-08/);
  });

  it('clicks only safe Add and + buttons and NEVER clicks Checkout/Pay controls', async () => {
    let addClicks = 0;
    let plusClicks = 0;
    let checkoutClicks = 0;

    document.body.innerHTML = `
      <main>
        <button id="add-btn">ADD</button>
        <button id="pay-btn">Click to Pay ₹868</button>
      </main>
    `;

    document.getElementById('pay-btn')!.addEventListener('click', () => {
      checkoutClicks += 1;
    });
    document.getElementById('add-btn')!.addEventListener('click', () => {
      addClicks += 1;
      const plus = document.createElement('button');
      plus.setAttribute('aria-label', 'Increase quantity');
      plus.textContent = '+';
      plus.addEventListener('click', () => {
        plusClicks += 1;
      });
      document.querySelector('main')!.appendChild(plus);
      document.getElementById('add-btn')!.remove();
    });

    const result = await handleAddToCart('zepto', 3);
    expect(result.addedQuantity).toBe(3);
    expect(addClicks).toBe(1);
    expect(plusClicks).toBe(2);
    expect(checkoutClicks).toBe(0);
  });

  it('parses labeled cart bill snapshots and fails closed when total is missing', () => {
    const parsed = parseCartBillText(`
      Delivery in 9 mins
      Item Total ₹450
      Delivery fee Free
      Handling fee ₹9
      Platform fee ₹5
      Small cart fee ₹0
      Auto discount -₹20
      To Pay ₹444
    `);

    expect(parsed).toMatchObject({
      itemSubtotalPaise: 45000,
      deliveryFeePaise: 0,
      handlingFeePaise: 900,
      platformFeePaise: 500,
      smallCartFeePaise: 0,
      discountPaise: 2000,
      totalPaise: 44400,
      etaMinutes: 9,
    });

    const incomplete = parseCartBillText('Your cart has items');
    expect(incomplete.totalPaise).toBeNull();
  });

  it('verifyCartViaBridge runs add-to-cart then reads bill without guessing missing totals', async () => {
    const ops: string[] = [];
    const bridge: LiveTabBridge = {
      async ensureStoreTab(_id, url) {
        ops.push(`ensure:${url}`);
        return 10;
      },
      async navigateTab(_id, url) {
        ops.push(`nav:${url}`);
      },
      async sendCommand(_tabId, req) {
        ops.push(`cmd:${req.cmd}`);
        if (req.cmd === 'PS_STORE_ADD_TO_CART') {
          return { addedQuantity: req.quantity } as never;
        }
        if (req.cmd === 'PS_STORE_READ_CART_BILL') {
          return {
            itemSubtotalPaise: 18000,
            deliveryFeePaise: 0,
            handlingFeePaise: 900,
            platformFeePaise: 0,
            smallCartFeePaise: 0,
            surgeFeePaise: 0,
            discountPaise: 0,
            totalPaise: 18900,
            etaMinutes: 10,
            notes: [],
          } as never;
        }
        throw new Error(`Unexpected ${req.cmd}`);
      },
    };

    const lines: CartLine[] = [
      {
        itemId: 'i1',
        quantity: 3,
        listing: {
          storeId: 'zepto',
          productId: 'maggi-280',
          title: 'Maggi Masala Noodles',
          mrpPaise: 6000,
          pricePaise: 6000,
          availability: 'available',
          offers: [],
          productUrl: 'https://www.zepto.com/pn/maggi/pvid/maggi-280',
        },
      },
    ];

    const quote = await verifyCartViaBridge({
      bridge,
      storeId: 'zepto',
      cartUrl: 'https://www.zepto.com/?cart=open',
      lines,
      ensureTab: async (url) => {
        ops.push(`tab:${url}`);
        return 10;
      },
    });

    expect(quote.totalPaise).toBe(18900);
    expect(quote.fees.handlingFeePaise).toBe(900);
    expect(quote.etaMinutes).toBe(10);
    expect(ops).toEqual([
      'tab:https://www.zepto.com/pn/maggi/pvid/maggi-280',
      'cmd:PS_STORE_ADD_TO_CART',
      'tab:https://www.zepto.com/?cart=open',
      'cmd:PS_STORE_READ_CART_BILL',
    ]);
  });
});
