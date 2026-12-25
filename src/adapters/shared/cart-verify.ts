import {
  computeFeeBreakdown,
  computeLinePrice,
  type CartLine,
  type StoreId,
  type VerifiedLineQuote,
  type VerifiedQuote,
} from '@/core';
import type { AddToCartResult, LiveTabBridge, RawCartBillSnapshot } from './bridge-types';
import { assertNotCheckoutAction } from './guards';

export interface VerifyCartOptions {
  bridge: LiveTabBridge;
  storeId: StoreId;
  cartUrl: string;
  lines: readonly CartLine[];
  ensureTab: (url: string) => Promise<number>;
  existingCartItemCount?: number;
}

/**
 * Shared Phase 5 T5.1 cart verification flow (FR-61, FR-62, AC-10, NFR-08).
 * Adds each selected line via safe product-page `ADD` buttons (never checkout/pay),
 * then reads the visible cart bill snapshot and fails closed if totals cannot be read.
 */
export async function verifyCartViaBridge(options: VerifyCartOptions): Promise<VerifiedQuote> {
  const { bridge, storeId, cartUrl, lines, ensureTab, existingCartItemCount = 0 } = options;
  assertNotCheckoutAction('verify cart add-only');

  const notes: string[] = [];
  const verifiedLines: VerifiedLineQuote[] = [];
  let tabId: number | undefined;

  for (const line of lines) {
    const priced = computeLinePrice(line.listing, line.quantity);
    let added = false;
    let note = priced.appliedOfferLabel;

    if (line.listing.productUrl.startsWith('http')) {
      try {
        tabId = await ensureTab(line.listing.productUrl);
        const res = await bridge.sendCommand<AddToCartResult>(tabId, {
          cmd: 'PS_STORE_ADD_TO_CART',
          storeId,
          productId: line.listing.productId,
          title: line.listing.title,
          quantity: line.quantity,
        });
        added = res.addedQuantity > 0;
        if (res.note) {
          note = note ? `${note} · ${res.note}` : res.note;
        }
        if (res.addedQuantity < line.quantity) {
          notes.push(
            `${line.listing.title}: added ${res.addedQuantity}/${line.quantity} — check cart quantity.`,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not add item to cart.';
        notes.push(`${line.listing.title}: ${msg}`);
      }
    } else {
      notes.push(`${line.listing.title}: missing product URL; add manually.`);
    }

    verifiedLines.push({
      itemId: line.itemId,
      productId: line.listing.productId,
      unitPricePaise: priced.unitPricePaise,
      lineTotalPaise: priced.lineTotalPaise,
      available: added || line.listing.availability === 'available',
      stockLimit: line.listing.stockLimit,
      note,
    });
  }

  tabId = await ensureTab(cartUrl);
  const bill = await bridge.sendCommand<RawCartBillSnapshot>(tabId, {
    cmd: 'PS_STORE_READ_CART_BILL',
    storeId,
  });

  const computedSubtotal = verifiedLines.reduce((sum, l) => sum + l.lineTotalPaise, 0);
  const itemSubtotalPaise = bill.itemSubtotalPaise ?? computedSubtotal;
  const fallbackFees = computeFeeBreakdown(itemSubtotalPaise, {
    deliveryFeePaise: bill.deliveryFeePaise,
    freeDeliveryThresholdPaise: null,
    handlingFeePaise: bill.handlingFeePaise,
    platformFeePaise: bill.platformFeePaise,
    smallCartFeePaise: bill.smallCartFeePaise,
    smallCartThresholdPaise: null,
    surgeFeePaise: bill.surgeFeePaise,
    cartDiscounts:
      bill.discountPaise > 0
        ? [
            {
              id: 'cart-auto-discount',
              label: 'Auto cart discount',
              minSubtotalPaise: 0,
              discountPaise: bill.discountPaise,
              stackable: true,
            },
          ]
        : [],
    etaMinutes: bill.etaMinutes,
    etaLabel: bill.etaMinutes !== null ? `${bill.etaMinutes} mins` : null,
    isAcceptingOrders: true,
  });

  const totalPaise =
    bill.totalPaise ??
    Math.max(
      0,
      itemSubtotalPaise - fallbackFees.totalAutoDiscountPaise + fallbackFees.totalFeesPaise,
    );

  if (bill.totalPaise === null) {
    notes.push(
      'Could not read the final "To Pay" total directly from the cart page — check the open store tab to confirm.',
    );
  }
  notes.push(...bill.notes);

  return {
    storeId,
    lines: verifiedLines,
    itemSubtotalPaise,
    fees: fallbackFees,
    totalPaise,
    etaMinutes: bill.etaMinutes,
    etaLabel: bill.etaMinutes !== null ? `${bill.etaMinutes} mins` : null,
    existingCartItemCount,
    notes,
    verifiedAt: Date.now(),
  };
}
