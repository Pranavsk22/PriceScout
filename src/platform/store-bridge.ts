import {
  storeContentRequestSchema,
  type LiveTabBridge,
  type StoreContentRequest,
  type StoreContentResponse,
} from '@/adapters/shared/bridge-types';
import type {
  CartLine,
  FeeRules,
  Listing,
  RequestedItem,
  SessionState,
  StoreLocation,
  VerifiedQuote,
} from '@/core';

export {
  storeContentRequestSchema,
  type LiveTabBridge,
  type StoreContentRequest,
  type StoreContentResponse,
};

/**
 * Helper to execute typed commands against a store tab content script.
 * Note: actual injection (`chrome.scripting.executeScript`) happens ONLY when the
 * user clicks Compare and has already granted host permission for that store (FR-20).
 */
export async function sendStoreCommand<T>(
  tabId: number,
  request: StoreContentRequest,
): Promise<T> {
  const validated = storeContentRequestSchema.parse(request);
  if (typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) {
    throw new Error('Browser tabs messaging API is unavailable.');
  }
  const response = (await chrome.tabs.sendMessage(tabId, validated)) as
    StoreContentResponse<T> | undefined;
  if (!response || typeof response !== 'object') {
    throw new Error('Store page script did not respond.');
  }
  if (!response.ok) {
    throw new Error(response.error ?? 'Store page script returned an error.');
  }
  return response.data as T;
}

export type StoreBridgeSession = SessionState;
export type StoreBridgeLocation = StoreLocation;
export type StoreBridgeListings = Listing[];
export type StoreBridgeFeeRules = FeeRules;
export type StoreBridgeVerifiedQuote = VerifiedQuote;
export type StoreBridgeSearchItem = RequestedItem;
export type StoreBridgeCartLine = CartLine;
