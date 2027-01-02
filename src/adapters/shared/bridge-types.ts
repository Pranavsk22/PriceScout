import { z } from 'zod';
import { requestedItemSchema, storeIdSchema, type StoreId } from '@/core';

/**
 * Pure RPC protocol types shared by live store adapters, content scripts, and the platform bridge.
 * Lives under `src/adapters/shared/` so store adapters never import from `@/platform/` (SRS §4.4).
 */
export const storeContentRequestSchema = z.discriminatedUnion('cmd', [
  z.object({
    cmd: z.literal('PS_STORE_GET_SESSION'),
    storeId: storeIdSchema,
  }),
  z.object({
    cmd: z.literal('PS_STORE_GET_LOCATION'),
    storeId: storeIdSchema,
    targetPinCode: z.string().regex(/^\d{6}$/),
    targetAddressText: z.string(),
    wakeAttempted: z.boolean().optional(),
  }),
  z.object({
    cmd: z.literal('PS_STORE_SEARCH'),
    storeId: storeIdSchema,
    item: requestedItemSchema,
    query: z.string().optional(),
    preferInPageSearch: z.boolean().optional(),
    wakeAttempted: z.boolean().optional(),
  }),
  z.object({
    cmd: z.literal('PS_STORE_GET_FEES'),
    storeId: storeIdSchema,
  }),
  z.object({
    cmd: z.literal('PS_STORE_VERIFY_CART'),
    storeId: storeIdSchema,
    lines: z.array(
      z.object({
        itemId: z.string().min(1),
        productId: z.string().min(1),
        title: z.string().min(1),
        quantity: z.number().int().min(1).max(99),
        productUrl: z.string().optional(),
      }),
    ),
  }),
  z.object({
    cmd: z.literal('PS_STORE_ADD_TO_CART'),
    storeId: storeIdSchema,
    productId: z.string().min(1),
    title: z.string().min(1),
    quantity: z.number().int().min(1).max(99),
  }),
  z.object({
    cmd: z.literal('PS_STORE_READ_CART_BILL'),
    storeId: storeIdSchema,
  }),
]);

export type StoreContentRequest = z.infer<typeof storeContentRequestSchema>;

export interface StoreContentResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface AddToCartResult {
  addedQuantity: number;
  note?: string;
}

export interface RawCartBillSnapshot {
  itemSubtotalPaise: number | null;
  deliveryFeePaise: number;
  handlingFeePaise: number;
  platformFeePaise: number;
  smallCartFeePaise: number;
  surgeFeePaise: number;
  discountPaise: number;
  totalPaise: number | null;
  etaMinutes: number | null;
  notes: string[];
}

export interface LiveTabBridge {
  ensureStoreTab(storeId: StoreId, url: string): Promise<number>;
  navigateTab(tabId: number, url: string): Promise<void>;
  sendCommand<T>(tabId: number, request: StoreContentRequest): Promise<T>;
  resetTabs?(): void;
}
