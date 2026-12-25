import { STORE_CATALOG, type StoreId } from '@/core';

function hasChromePermissions(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.permissions !== 'undefined';
}

export async function hasStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.contains({ origins });
}

/**
 * Requests optional host permissions strictly for the specified store (FR-20, NFR-06).
 */
export async function requestStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.request({ origins });
}

export async function removeStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.remove({ origins });
}
