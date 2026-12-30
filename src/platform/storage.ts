import {
  addressSchema,
  appSettingsSchema,
  createDefaultSettings,
  itemPurchasePatternSchema,
  productChoiceSchema,
  savedListSchema,
  type Address,
  type AppSettings,
  type ItemPurchasePattern,
  type ProductChoice,
  type RunHistoryEntry,
  type RunLogEntry,
  type RunState,
  type SavedList,
} from '@/core';

const STORAGE_KEYS = {
  settings: 'ps_settings',
  addresses: 'ps_addresses',
  activeRun: 'ps_active_run',
  runLogs: 'ps_run_logs',
  confirmedLabels: 'ps_confirmed_labels',
  purchasePatterns: 'ps_purchase_patterns',
} as const;

const IDB_NAME = 'pricescout-db';
const IDB_VERSION = 1;
const STORES = {
  savedLists: 'saved_lists',
  choices: 'product_choices',
  history: 'run_history',
} as const;

const MAX_LOG_ENTRIES = 200;
const MAX_HISTORY_ENTRIES = 50;

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage !== 'undefined' &&
    typeof chrome.storage.local !== 'undefined'
  );
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

const memoryKv = new Map<string, unknown>();
const memoryLists = new Map<string, SavedList>();
const memoryChoices = new Map<string, ProductChoice>();
const memoryHistory = new Map<string, RunHistoryEntry>();

async function kvGet<T>(key: string): Promise<T | undefined> {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(key);
    return result[key] as T | undefined;
  }
  return memoryKv.get(key) as T | undefined;
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  memoryKv.set(key, value);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.savedLists)) {
        db.createObjectStore(STORES.savedLists, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.choices)) {
        db.createObjectStore(STORES.choices, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.history)) {
        db.createObjectStore(STORES.history, { keyPath: 'runId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () =>
        reject(req.error ?? new Error(`IndexedDB read failed: ${storeName}`));
    });
  } finally {
    db.close();
  }
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`IndexedDB write failed: ${storeName}`));
    });
  } finally {
    db.close();
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error(`IndexedDB delete failed: ${storeName}`));
    });
  } finally {
    db.close();
  }
}

async function idbClearAll(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        [STORES.savedLists, STORES.choices, STORES.history],
        'readwrite',
      );
      tx.objectStore(STORES.savedLists).clear();
      tx.objectStore(STORES.choices).clear();
      tx.objectStore(STORES.history).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB clear failed'));
    });
  } finally {
    db.close();
  }
}

export async function getSettings(): Promise<AppSettings> {
  const raw = await kvGet<unknown>(STORAGE_KEYS.settings);
  const parsed = appSettingsSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  return createDefaultSettings();
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const validated = appSettingsSchema.parse(settings);
  await kvSet(STORAGE_KEYS.settings, validated);
}

export async function getAddresses(): Promise<Address[]> {
  const raw = await kvGet<unknown>(STORAGE_KEYS.addresses);
  if (!Array.isArray(raw)) return [];
  const valid: Address[] = [];
  for (const item of raw) {
    const parsed = addressSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveAddresses(addresses: readonly Address[]): Promise<void> {
  const validated = addresses.map((a) => addressSchema.parse(a));
  await kvSet(STORAGE_KEYS.addresses, validated);
}

export async function getPurchasePatterns(): Promise<ItemPurchasePattern[]> {
  const raw = await kvGet<unknown>(STORAGE_KEYS.purchasePatterns);
  if (!Array.isArray(raw)) return [];
  const valid: ItemPurchasePattern[] = [];
  for (const item of raw) {
    const parsed = itemPurchasePatternSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

export async function savePurchasePatterns(
  patterns: readonly ItemPurchasePattern[],
): Promise<void> {
  const validated = patterns.map((p) => itemPurchasePatternSchema.parse(p));
  await kvSet(STORAGE_KEYS.purchasePatterns, validated);
}

export async function getActiveRun(): Promise<RunState | null> {
  const raw = await kvGet<RunState | null>(STORAGE_KEYS.activeRun);
  return raw ?? null;
}

export async function saveActiveRun(run: RunState | null): Promise<void> {
  await kvSet(STORAGE_KEYS.activeRun, run);
}

export async function getRunLogs(): Promise<RunLogEntry[]> {
  const raw = await kvGet<RunLogEntry[]>(STORAGE_KEYS.runLogs);
  return Array.isArray(raw) ? raw : [];
}

export async function appendRunLogs(entries: readonly RunLogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const existing = await getRunLogs();
  const combined = [...entries, ...existing].slice(0, MAX_LOG_ENTRIES);
  await kvSet(STORAGE_KEYS.runLogs, combined);
}

/**
 * Produces a non-PII SHA-256 hex key for (storeId, pinCode, normalizedLabel) so we never
 * persist flat/tower/street/name text while remembering a user-confirmed header label (NFR-16).
 */
async function hashConfirmedLabelKey(
  storeId: string,
  pinCode: string,
  rawLabel: string,
): Promise<string> {
  const normalized = rawLabel
    .replace(/\s*\(confirmed as PIN \d{6}\)\s*$/i, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const payload = `${storeId}|${pinCode}|${normalized}`;
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const bytes = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

export async function isStoreLocationLabelConfirmed(
  storeId: string,
  pinCode: string,
  rawLabel: string,
): Promise<boolean> {
  const key = await hashConfirmedLabelKey(storeId, pinCode, rawLabel);
  const raw = await kvGet<string[]>(STORAGE_KEYS.confirmedLabels);
  return Array.isArray(raw) && raw.includes(key);
}

export async function rememberConfirmedStoreLocationLabel(
  storeId: string,
  pinCode: string,
  rawLabel: string,
): Promise<void> {
  const key = await hashConfirmedLabelKey(storeId, pinCode, rawLabel);
  const raw = await kvGet<string[]>(STORAGE_KEYS.confirmedLabels);
  const existing = Array.isArray(raw) ? raw : [];
  if (existing.includes(key)) return;
  await kvSet(STORAGE_KEYS.confirmedLabels, [key, ...existing].slice(0, 40));
}

export async function getSavedLists(): Promise<SavedList[]> {
  if (!hasIndexedDb()) {
    return [...memoryLists.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  const rows = await idbGetAll<unknown>(STORES.savedLists);
  const valid: SavedList[] = [];
  for (const row of rows) {
    const parsed = savedListSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putSavedList(list: SavedList): Promise<void> {
  const validated = savedListSchema.parse(list);
  if (!hasIndexedDb()) {
    memoryLists.set(validated.id, validated);
    return;
  }
  await idbPut(STORES.savedLists, validated);
}

export async function deleteSavedList(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryLists.delete(id);
    return;
  }
  await idbDelete(STORES.savedLists, id);
}

interface StoredProductChoice extends ProductChoice {
  id: string;
}

function makeChoiceRecordId(choice: Pick<ProductChoice, 'key' | 'storeId'>): string {
  return `${choice.storeId}::${choice.key}`;
}

export async function getProductChoices(): Promise<ProductChoice[]> {
  if (!hasIndexedDb()) {
    return [...memoryChoices.values()];
  }
  const rows = await idbGetAll<unknown>(STORES.choices);
  const valid: ProductChoice[] = [];
  for (const row of rows) {
    const parsed = productChoiceSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

export async function putProductChoice(choice: ProductChoice): Promise<void> {
  const validated = productChoiceSchema.parse(choice);
  const id = makeChoiceRecordId(validated);
  if (!hasIndexedDb()) {
    memoryChoices.set(id, validated);
    return;
  }
  const record: StoredProductChoice = { ...validated, id };
  await idbPut(STORES.choices, record);
}

export async function getRunHistory(): Promise<RunHistoryEntry[]> {
  if (!hasIndexedDb()) {
    return [...memoryHistory.values()].sort((a, b) => b.timestamp - a.timestamp);
  }
  const rows = await idbGetAll<RunHistoryEntry>(STORES.history);
  return rows.sort((a, b) => b.timestamp - a.timestamp);
}

export async function clearRunHistory(): Promise<void> {
  memoryHistory.clear();
  if (!hasIndexedDb()) return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES.history, 'readwrite');
      tx.objectStore(STORES.history).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear run history'));
    });
  } finally {
    db.close();
  }
}

export async function addRunHistoryEntry(entry: RunHistoryEntry): Promise<void> {
  if (!hasIndexedDb()) {
    memoryHistory.set(entry.runId, entry);
    return;
  }
  await idbPut(STORES.history, entry);
  const all = await getRunHistory();
  if (all.length > MAX_HISTORY_ENTRIES) {
    for (const stale of all.slice(MAX_HISTORY_ENTRIES)) {
      await idbDelete(STORES.history, stale.runId);
    }
  }
}

/**
 * Deletes every piece of local extension data across chrome.storage.local and IndexedDB (FR-65).
 */
export async function clearAllExtensionData(): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.clear();
  }
  memoryKv.clear();

  if (hasIndexedDb()) {
    await idbClearAll();
  }
  memoryLists.clear();
  memoryChoices.clear();
  memoryHistory.clear();
}

export function subscribeStorageChange(
  key: keyof typeof STORAGE_KEYS,
  listener: () => void,
): () => void {
  if (!hasChromeStorage() || !chrome.storage.onChanged) {
    return () => undefined;
  }
  const targetKey = STORAGE_KEYS[key];
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName === 'local' && targetKey in changes) {
      listener();
    }
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export function resetInMemoryStorageForTests(): void {
  memoryKv.clear();
  memoryLists.clear();
  memoryChoices.clear();
  memoryHistory.clear();
}
