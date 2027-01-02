import { describe, expect, it } from 'vitest';
import { FakeStoreAdapter } from '@/adapters/fake/adapter';
import { ComparisonOrchestrator } from '@/background/orchestrator';
import {
  ALL_STORE_IDS,
  createDefaultSettings,
  parseGroceryLine,
  parseGroceryList,
  type Address,
  type RunLogEntry,
  type RunState,
  type StoreId,
} from '@/core';
import type { OwnedTabTracker } from '@/platform/tabs';

const TEST_ADDRESS: Address = {
  id: 'addr-1',
  label: 'Home',
  text: '12 Private Lane, Indiranagar, Bengaluru',
  pinCode: '560038',
  lat: 12.9716,
  lng: 77.6412,
  createdAt: 1,
  updatedAt: 1,
};

function createTestTabTracker(): OwnedTabTracker & { closedCount: number } {
  const tracker = {
    closedCount: 0,
    async openStoreTab() {
      return {};
    },
    async closeOwnedTab() {
      tracker.closedCount += 1;
    },
    async closeAllOwned() {
      tracker.closedCount += 1;
    },
    async openUserFacingTab() {
      return;
    },
  };
  return tracker;
}

describe('ComparisonOrchestrator (FR-30 to FR-33, AC-01, AC-02, AC-08, AC-12)', () => {
  it('runs enabled stores in parallel, isolates blocks/login/wrong-address, and logs no PII', async () => {
    let persistedRun: RunState | null = null;
    const logs: RunLogEntry[] = [];
    const settings = createDefaultSettings();
    for (const id of ALL_STORE_IDS) {
      settings.stores[id].enabled = true;
    }

    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async (entries) => {
        logs.push(...entries);
      },
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) =>
        new FakeStoreAdapter(storeId, {
          scenario: 'edge_cases',
          targetPinCode: TEST_ADDRESS.pinCode,
          latencyMs: 0,
        }),
    });

    const items = parseGroceryList(
      'Amul Taaza Toned Milk 1L\nAashirvaad Whole Wheat Atta 5 kg',
    ).items;
    const finalRun = await orchestrator.startRun({
      address: TEST_ADDRESS,
      items,
      simulationMode: true,
      simulationScenario: 'edge_cases',
    });

    expect(finalRun.status).toBe('completed');
    expect(finalRun.stores.zepto.status).toBe('done');
    expect(finalRun.stores.blinkit.status).toBe('done');
    expect(finalRun.stores.instamart.status).toBe('login_needed');
    expect(finalRun.stores.bigbasket.status).toBe('blocked');
    expect(finalRun.stores.amazon.status).toBe('wrong_address');

    // AC-02: wrong-address store must never produce search results.
    expect(finalRun.results.filter((r) => r.storeId === 'amazon')).toHaveLength(0);

    // NFR-16: no personal address text in diagnostic logs.
    for (const entry of logs) {
      expect(entry.message).not.toContain('12 Private Lane');
    }
  });

  it('AC-12: marks an interrupted running run as incomplete after SW restart', async () => {
    const stores = {} as RunState['stores'];
    for (const id of ALL_STORE_IDS) {
      stores[id] = {
        storeId: id,
        status: id === 'zepto' ? 'searching' : 'done',
        mode: 'simulated',
        completedItems: id === 'zepto' ? 1 : 2,
        totalItems: 2,
        updatedAt: 100,
      };
    }

    let persistedRun: RunState | null = {
      runId: 'run-mid',
      status: 'running',
      simulationMode: true,
      simulationScenario: 'default',
      address: TEST_ADDRESS,
      items: parseGroceryList('Milk\nSalt').items,
      stores,
      results: [],
      verifiedQuotes: {},
      startedAt: 100,
      updatedAt: 100,
      log: [],
    };
    const tracker = createTestTabTracker();

    const orchestrator = new ComparisonOrchestrator({
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: tracker,
      minActionIntervalMs: 0,
    });

    const recovered = await orchestrator.recoverIncompleteRun();
    expect(recovered?.status).toBe('incomplete');
    expect(recovered?.stores.zepto.status).toBe('failed');
    expect(recovered?.stores.blinkit.status).toBe('done');
    expect(tracker.closedCount).toBeGreaterThan(0);
  });

  it('FR-62: asks confirmation when verifying a cart that already has items', async () => {
    let persistedRun: RunState | null = null;
    const settings = createDefaultSettings();
    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId: StoreId) =>
        new FakeStoreAdapter(storeId, {
          scenario: 'default',
          targetPinCode: TEST_ADDRESS.pinCode,
          latencyMs: 0,
        }),
    });

    const items = parseGroceryList('Amul Taaza Toned Milk 1L').items;
    const run = await orchestrator.startRun({ address: TEST_ADDRESS, items });
    const milk = run.results.find((r) => r.storeId === 'zepto')?.listings[0];
    expect(milk).toBeDefined();

    const promptRes = await orchestrator.verifyStoreCart(
      'zepto',
      [{ itemId: items[0]!.id, listing: milk!, quantity: 1 }],
      false,
    );
    expect(promptRes).toEqual({
      kind: 'confirm_existing_cart',
      existingCartItemCount: 2,
    });

    const verifiedRes = await orchestrator.verifyStoreCart(
      'zepto',
      [{ itemId: items[0]!.id, listing: milk!, quantity: 1 }],
      true,
    );
    expect(verifiedRes.kind).toBe('verified');
  });

  it('allows confirming a label-only store address while still blocking conflicting PINs', async () => {
    let persistedRun: RunState | null = null;
    const settings = createDefaultSettings();
    settings.stores.zepto.enabled = true;
    settings.stores.blinkit.enabled = true;
    settings.stores.instamart.enabled = false;

    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) =>
        new FakeStoreAdapter(storeId, {
          targetPinCode: TEST_ADDRESS.pinCode,
          latencyMs: 0,
          overrideConfig:
            storeId === 'zepto'
              ? {
                  locationMatches: false,
                  locationText: 'Home',
                  pinCode: '',
                }
              : {
                  locationMatches: false,
                  locationText: 'Other city 400001',
                  pinCode: '400001',
                },
        }),
    });

    const items = parseGroceryList('Amul Taaza Toned Milk 1L').items;
    const initial = await orchestrator.startRun({ address: TEST_ADDRESS, items });
    expect(initial.stores.zepto.status).toBe('wrong_address');
    expect(initial.stores.blinkit.status).toBe('wrong_address');

    // Label-only "Home" (no conflicting PIN) succeeds when explicitly confirmed.
    const confirmedZepto = await orchestrator.retryStore('zepto', true);
    expect(confirmedZepto?.stores.zepto.status).toBe('done');
    expect(confirmedZepto?.stores.zepto.location?.text).toContain('confirmed as PIN 560038');

    // Conflicting PIN 400001 remains blocked even with confirmLocationMatches=true (AC-02).
    const blockedBlinkit = await orchestrator.retryStore('blinkit', true);
    expect(blockedBlinkit?.stores.blinkit.status).toBe('wrong_address');
  });

  it('keeps sibling store results intact when retrying Zepto while Blinkit is still running, and remembers confirmed labels', async () => {
    let persistedRun: RunState | null = null;
    const confirmedKeys = new Set<string>();
    const settings = createDefaultSettings();
    settings.stores.zepto.enabled = true;
    settings.stores.blinkit.enabled = true;
    settings.stores.instamart.enabled = false;

    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      isLocationLabelConfirmed: async (storeId, pin, label) =>
        confirmedKeys.has(`${storeId}|${pin}|${label}`),
      rememberLocationLabel: async (storeId, pin, label) => {
        confirmedKeys.add(`${storeId}|${pin}|${label}`);
      },
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) =>
        new FakeStoreAdapter(storeId, {
          targetPinCode: TEST_ADDRESS.pinCode,
          latencyMs: storeId === 'blinkit' ? 50 : 0,
          overrideConfig:
            storeId === 'zepto'
              ? {
                  locationMatches: false,
                  locationText: 'Home',
                  pinCode: '',
                }
              : undefined,
        }),
    });

    const items = parseGroceryList('Amul Taaza Toned Milk 1L\nTata Salt Iodised 1 kg').items;

    // Start both stores, then retry Zepto mid-run right after it hits wrong_address.
    const startPromise = orchestrator.startRun({ address: TEST_ADDRESS, items });
    await new Promise((resolve) => setTimeout(resolve, 15));
    const retryPromise = orchestrator.retryStore('zepto', true);

    await Promise.all([startPromise, retryPromise]);
    const finalState = persistedRun as RunState | null;
    expect(finalState?.status).toBe('completed');
    expect(finalState?.stores.blinkit.status).toBe('done');
    expect(finalState?.stores.zepto.status).toBe('done');
    expect(finalState?.results.filter((r) => r.storeId === 'blinkit')).toHaveLength(2);
    expect(finalState?.results.filter((r) => r.storeId === 'zepto')).toHaveLength(2);

    // Subsequent run auto-accepts the remembered "Home" label for the same store + PIN.
    const secondRun = await orchestrator.startRun({ address: TEST_ADDRESS, items });
    expect(secondRun.status).toBe('completed');
    expect(secondRun.stores.zepto.status).toBe('done');
    expect(secondRun.stores.blinkit.status).toBe('done');
  });

  it('marks store not_serviceable immediately when location reports serviceable: false and when all items are not_serviceable', async () => {
    let persistedRun: RunState | null = null;
    const settings = createDefaultSettings();
    settings.stores.zepto.enabled = true;
    settings.stores.amazon.enabled = true;
    settings.stores.flipkart.enabled = true;
    settings.stores.blinkit.enabled = false;
    settings.stores.instamart.enabled = false;
    settings.stores.bigbasket.enabled = false;

    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) => {
        const base = new FakeStoreAdapter(storeId, {
          targetPinCode: '600063',
          latencyMs: 0,
        });
        if (storeId === 'amazon') {
          return {
            id: 'amazon',
            getSession: () => base.getSession(),
            getDeliveryLocation: async () => ({
              text: 'Deliver to Chennai 600063',
              pinCode: '600063',
              matchesTarget: true,
              serviceable: false,
              mismatchReason: 'Amazon.in Fresh does not deliver to PIN 600063.',
            }),
            search: (item) => base.search(item),
            getFeeRules: () => base.getFeeRules(),
            verifyCart: (lines) => base.verifyCart(lines),
            productUrl: (listing) => base.productUrl(listing),
          };
        }
        if (storeId === 'flipkart') {
          return {
            id: 'flipkart',
            getSession: () => base.getSession(),
            getDeliveryLocation: () => base.getDeliveryLocation(),
            search: async () => {
              throw new Error('NOT_SERVICEABLE: Not deliverable to PIN 600063.');
            },
            getFeeRules: () => base.getFeeRules(),
            verifyCart: (lines) => base.verifyCart(lines),
            productUrl: (listing) => base.productUrl(listing),
          };
        }
        return base;
      },
    });

    const items = parseGroceryList('Amul Taaza Toned Milk 1L\nTata Salt 1 kg').items;
    const run = await orchestrator.startRun({
      address: { ...TEST_ADDRESS, pinCode: '600063', text: 'Perungalathur, Chennai' },
      items,
      simulationMode: false,
    });

    expect(run.status).toBe('completed');
    expect(run.stores.zepto.status).toBe('done');
    expect(run.stores.amazon.status).toBe('not_serviceable');
    expect(run.stores.amazon.errorMessage).toMatch(/does not deliver to PIN 600063/i);
    expect(run.results.filter((r) => r.storeId === 'amazon')).toHaveLength(0);
    expect(run.stores.flipkart.status).toBe('not_serviceable');
    expect(run.stores.flipkart.errorMessage).toMatch(/does not deliver/i);
  });

  it('reuses a warm lookup session and 2-minute cache for universal live Zepto suggestions', async () => {
    const settings = createDefaultSettings();
    settings.simulationMode = false;
    settings.stores.zepto.enabled = true;
    settings.stores.zepto.mode = 'live';
    settings.stores.blinkit.enabled = false;
    settings.stores.instamart.enabled = false;

    let locationCalls = 0;
    let searchCalls = 0;
    let createCalls = 0;
    const nowMs = Date.UTC(2026, 11, 30);

    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => null,
      persistActiveRun: async () => undefined,
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      now: () => nowMs,
      createAdapter: () => {
        createCalls += 1;
        return {
          id: 'zepto',
          getSession: async () => ({ status: 'ready', loggedIn: true }),
          getDeliveryLocation: async () => {
            locationCalls += 1;
            return {
              text: 'PIN 560038',
              pinCode: '560038',
              matchesTarget: true,
            };
          },
          search: async (item) => {
            searchCalls += 1;
            return Array.from({ length: 24 }, (_, idx) => ({
              storeId: 'zepto' as const,
              productId: `cadbury-${item.name}-${idx}`,
              title: `Cadbury Dairy Milk Bar ${idx + 1}`,
              brand: 'Cadbury',
              packSize: 50 + idx,
              unit: 'g' as const,
              mrpPaise: 5000 + idx * 100,
              pricePaise: 4500 + idx * 100,
              availability: idx === 0 ? ('out_of_stock' as const) : ('available' as const),
              offers: [],
              productUrl: `https://www.zepto.com/pn/cadbury-${idx}`,
            }));
          },
          getFeeRules: async () => {
            throw new Error('Unused');
          },
          verifyCart: async () => {
            throw new Error('Unused');
          },
          productUrl: (l) => l.productUrl,
        };
      },
    });

    const item = parseGroceryLine('Cadbury Dairy Milk')!;
    const first = await orchestrator.checkItemOptions(item, TEST_ADDRESS);
    expect(first.storeId).toBe('zepto');
    expect(first.options).toHaveLength(20);
    // Available listings are sorted before out-of-stock ones.
    expect(first.options[0]?.availability).toBe('available');
    expect(first.options[0]?.packFormat).toBe('Bar');
    expect(first.options[0]?.mrpPaise).toBeGreaterThan(first.options[0]!.pricePaise);
    expect(createCalls).toBe(1);
    expect(locationCalls).toBe(1);
    expect(searchCalls).toBe(1);

    // Repeating the same query within 2 minutes returns instantaneously from cache.
    const cached = await orchestrator.checkItemOptions(item, TEST_ADDRESS);
    expect(cached.options).toHaveLength(20);
    expect(createCalls).toBe(1);
    expect(locationCalls).toBe(1);
    expect(searchCalls).toBe(1);

    // Searching a second item reuses the SAME warm adapter/tab without re-checking location!
    const secondItem = parseGroceryLine('Lays Classic')!;
    const second = await orchestrator.checkItemOptions(secondItem, TEST_ADDRESS);
    expect(second.options).toHaveLength(20);
    expect(createCalls).toBe(1);
    expect(locationCalls).toBe(1);
    expect(searchCalls).toBe(2);
  });

  it('prefers Blinkit over Zepto for fast live Smart List lookups when both are enabled', async () => {
    const settings = createDefaultSettings();
    settings.simulationMode = false;
    settings.stores.zepto.enabled = true;
    settings.stores.zepto.mode = 'live';
    settings.stores.blinkit.enabled = true;
    settings.stores.blinkit.mode = 'live';
    settings.stores.instamart.enabled = false;

    const chosen: StoreId[] = [];
    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => null,
      persistActiveRun: async () => undefined,
      persistLogs: async () => undefined,
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) => {
        chosen.push(storeId);
        return {
          id: storeId,
          getSession: async () => ({ status: 'ready', loggedIn: true }),
          getDeliveryLocation: async () => ({
            text: 'PIN 560038',
            pinCode: '560038',
            matchesTarget: true,
          }),
          search: async () => [
            {
              storeId,
              productId: 'p-1',
              title: 'Cadbury Dairy Milk 50 g',
              packSize: 50,
              unit: 'g',
              mrpPaise: 5000,
              pricePaise: 4500,
              availability: 'available',
              offers: [],
              productUrl: 'https://blinkit.com/prn/cadbury',
            },
          ],
          getFeeRules: async () => {
            throw new Error('Unused');
          },
          verifyCart: async () => {
            throw new Error('Unused');
          },
          productUrl: (l) => l.productUrl,
        };
      },
    });

    const res = await orchestrator.checkItemOptions(
      parseGroceryLine('Cadbury Dairy Milk')!,
      TEST_ADDRESS,
    );
    expect(res.storeId).toBe('blinkit');
    expect(chosen).toEqual(['blinkit']);
  });

  it('retries failed item searches twice (including "No valid ...") before marking could_not_check, and skips retry on NOT_SERVICEABLE', async () => {
    let persistedRun: RunState | null = null;
    const logs: RunLogEntry[] = [];
    const settings = createDefaultSettings();
    settings.simulationMode = false;
    for (const id of ALL_STORE_IDS) {
      settings.stores[id].enabled = id === 'instamart';
      settings.stores[id].mode = 'live';
    }

    const attempts = new Map<string, number>();
    const orchestrator = new ComparisonOrchestrator({
      loadSettings: async () => settings,
      loadActiveRun: async () => persistedRun,
      persistActiveRun: async (run) => {
        persistedRun = run;
      },
      persistLogs: async (entries) => {
        logs.push(...entries);
      },
      notifyUpdate: () => undefined,
      tabTracker: createTestTabTracker(),
      minActionIntervalMs: 0,
      retryDelayMs: 0,
      createAdapter: (storeId) => ({
        id: storeId,
        getSession: async () => ({ status: 'ready', loggedIn: true }),
        getDeliveryLocation: async () => ({
          text: 'PIN 560038',
          pinCode: '560038',
          matchesTarget: true,
        }),
        getFeeRules: async () => ({
          deliveryFeePaise: 0,
          freeDeliveryThresholdPaise: null,
          handlingFeePaise: 0,
          platformFeePaise: 0,
          smallCartFeePaise: 0,
          smallCartThresholdPaise: null,
          surgeFeePaise: 0,
          cartDiscounts: [],
          etaMinutes: 10,
          etaLabel: '10 mins',
          isAcceptingOrders: true,
        }),
        search: async (item) => {
          const count = (attempts.get(item.id) ?? 0) + 1;
          attempts.set(item.id, count);
          if (item.name.toLowerCase().includes('salt')) {
            if (count === 1) {
              throw new Error(
                'No valid instamart listings parsed on www.swiggy.com/instamart/search.',
              );
            }
            return [
              {
                storeId,
                productId: 'salt-1',
                title: 'Tata Salt 1 kg',
                packSize: 1,
                unit: 'kg',
                mrpPaise: 3000,
                pricePaise: 2800,
                availability: 'available',
                offers: [],
                productUrl: 'https://www.swiggy.com/instamart/item/salt-1',
              },
            ];
          }
          if (item.name.toLowerCase().includes('oil')) {
            throw new Error('NOT_SERVICEABLE: Store does not deliver this item.');
          }
          throw new Error(
            'No valid instamart listings parsed on www.swiggy.com/instamart/search.',
          );
        },
        verifyCart: async () => {
          throw new Error('Unused');
        },
        productUrl: (l) => l.productUrl,
      }),
    });

    const items = parseGroceryList('Tata Salt 1 kg\nBrown Eggs 6 pcs\nSunlite Oil 1 L').items;
    const finalRun = await orchestrator.startRun({
      address: TEST_ADDRESS,
      items,
      simulationMode: false,
      simulationScenario: 'default',
    });

    const byName = (needle: string) => {
      const item = items.find((i) => i.name.toLowerCase().includes(needle))!;
      return {
        item,
        result: finalRun.results.find((r) => r.itemId === item.id)!,
      };
    };

    const salt = byName('salt');
    expect(attempts.get(salt.item.id)).toBe(2);
    expect(salt.result.availability).toBe('available');
    expect(salt.result.listings).toHaveLength(1);

    const eggs = byName('eggs');
    expect(attempts.get(eggs.item.id)).toBe(2);
    expect(eggs.result.availability).toBe('could_not_check');

    const oil = byName('oil');
    expect(attempts.get(oil.item.id)).toBe(1);
    expect(oil.result.availability).toBe('not_serviceable');

    expect(
      logs.some((entry) => entry.message.includes('attempt 1 failed — retrying once')),
    ).toBe(true);
  });
});
