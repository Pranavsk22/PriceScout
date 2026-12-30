import { ALL_STORE_IDS, STORE_CATALOG, type StoreId } from '@/core';

function hasChromePermissions(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.permissions !== 'undefined';
}

export function collectHostPatternsForStores(storeIds: readonly StoreId[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const storeId of storeIds) {
    for (const pattern of STORE_CATALOG[storeId].hostPatterns) {
      if (!seen.has(pattern)) {
        seen.add(pattern);
        out.push(pattern);
      }
    }
  }
  return out;
}

export async function hasStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.contains({ origins });
}

export async function getGrantedStoreIds(): Promise<StoreId[]> {
  if (!hasChromePermissions()) return [...ALL_STORE_IDS];
  const entries = await Promise.all(
    ALL_STORE_IDS.map(async (id) => ({
      id,
      granted: await chrome.permissions.contains({
        origins: [...STORE_CATALOG[id].hostPatterns],
      }),
    })),
  );
  return entries.filter((e) => e.granted).map((e) => e.id);
}

/**
 * Requests optional host permissions strictly for the specified store (FR-20, NFR-06).
 */
export async function requestStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.request({ origins });
}

/**
 * Requests optional host permissions for all selected stores in ONE single browser prompt
 * so first-time setup takes one click instead of repeating six separate popups.
 */
export async function requestMultipleStorePermissions(
  storeIds: readonly StoreId[],
): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = collectHostPatternsForStores(storeIds);
  if (origins.length === 0) return true;
  return chrome.permissions.request({ origins });
}

export async function removeStoreHostPermission(storeId: StoreId): Promise<boolean> {
  if (!hasChromePermissions()) return true;
  const origins = [...STORE_CATALOG[storeId].hostPatterns];
  return chrome.permissions.remove({ origins });
}
