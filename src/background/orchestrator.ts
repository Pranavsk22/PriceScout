import { resolveStoreAdapter } from '@/adapters/registry';
import {
  DEFAULT_MIN_ACTION_INTERVAL_MS,
  StoreActionQueue,
  StoreBlockedError,
  withReadRetry,
} from '@/adapters/shared/guards';
import {
  ALL_STORE_IDS,
  STORE_CATALOG,
  type Address,
  type AppSettings,
  type CartLine,
  type ItemSearchResult,
  type RequestedItem,
  type RunLogEntry,
  type RunState,
  type SimulationScenario,
  type StoreAdapter,
  type StoreId,
  type StoreRunState,
} from '@/core';
import { createChromeLiveTabBridge } from '@/platform/live-tab-bridge';
import {
  broadcastRunState,
  type CheckItemOptionsResponse,
  type VerifyCartResponse,
} from '@/platform/messaging';
import type { LiveTabBridge } from '@/platform/store-bridge';
import {
  appendRunLogs,
  getActiveRun,
  getSettings,
  isStoreLocationLabelConfirmed,
  rememberConfirmedStoreLocationLabel,
  saveActiveRun,
} from '@/platform/storage';
import { createChromeTabTracker, type OwnedTabTracker } from '@/platform/tabs';

export interface OrchestratorDeps {
  createAdapter?: (
    storeId: StoreId,
    options: {
      simulationMode: boolean;
      simulationScenario: SimulationScenario;
      targetPinCode: string;
      targetAddress?: Address;
      storeMode?: AppSettings['stores'][StoreId]['mode'];
      hasMembership?: boolean;
    },
  ) => StoreAdapter;
  loadSettings?: () => Promise<AppSettings>;
  loadActiveRun?: () => Promise<RunState | null>;
  persistActiveRun?: (run: RunState | null) => Promise<void>;
  persistLogs?: (entries: readonly RunLogEntry[]) => Promise<void>;
  notifyUpdate?: (run: RunState | null) => void;
  isLocationLabelConfirmed?: (
    storeId: StoreId,
    pinCode: string,
    labelText: string,
  ) => Promise<boolean>;
  rememberLocationLabel?: (
    storeId: StoreId,
    pinCode: string,
    labelText: string,
  ) => Promise<void>;
  tabTracker?: OwnedTabTracker;
  minActionIntervalMs?: number;
  retryDelayMs?: number;
  now?: () => number;
}

export interface StartRunRequest {
  address: Address;
  items: RequestedItem[];
  simulationMode?: boolean;
  simulationScenario?: SimulationScenario;
}

function makeRunId(nowMs: number): string {
  return `run-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

function inferPackFormatFromTitle(title: string): string | undefined {
  const lower = title.toLowerCase();
  if (/\b(tetra\s*pak|tetra\s*pack|tetra|homogenis|homogeniz|carton)\b/.test(lower)) {
    return 'Tetra Pack';
  }
  if (/\bpouch\b/.test(lower)) return 'Pouch';
  if (/\bspray\b/.test(lower)) return 'Spray';
  if (/\bcream\b/.test(lower)) return 'Cream';
  if (/\broll[\s-]?on\b/.test(lower)) return 'Roll-On';
  if (/\brefill\b/.test(lower)) return 'Refill';
  if (/\bbottle\b/.test(lower)) return 'Bottle';
  if (/\bjar\b/.test(lower)) return 'Jar';
  if (/\bcan\b/.test(lower)) return 'Can';
  if (/\btin\b/.test(lower)) return 'Tin';
  if (/\btub\b/.test(lower)) return 'Tub';
  if (/\bbox\b/.test(lower)) return 'Box';
  if (/\bsachet\b/.test(lower)) return 'Sachet';
  if (/\bcone\b/.test(lower)) return 'Cone';
  if (/\btube\b/.test(lower)) return 'Tube';
  if (/\bcup\b/.test(lower)) return 'Cup';
  if (/\bbar\b/.test(lower)) return 'Bar';
  return undefined;
}

function finalizeRunStatus(run: RunState): RunState['status'] {
  if (run.status === 'cancelled') return 'cancelled';
  const statuses = Object.values(run.stores).map((s) => s.status);
  const activeStatuses = statuses.filter((s) => s !== 'link_only');
  if (activeStatuses.length === 0) return 'completed';
  if (
    activeStatuses.some(
      (s) =>
        s === 'pending' ||
        s === 'checking_session' ||
        s === 'checking_address' ||
        s === 'searching',
    )
  ) {
    return 'running';
  }
  if (activeStatuses.every((s) => s === 'failed')) return 'failed';
  if (activeStatuses.every((s) => s === 'cancelled')) return 'cancelled';
  return 'completed';
}

export class ComparisonOrchestrator {
  private readonly createAdapter: NonNullable<OrchestratorDeps['createAdapter']>;
  private readonly loadSettings: NonNullable<OrchestratorDeps['loadSettings']>;
  private readonly loadActiveRun: NonNullable<OrchestratorDeps['loadActiveRun']>;
  private readonly persistActiveRun: NonNullable<OrchestratorDeps['persistActiveRun']>;
  private readonly persistLogs: NonNullable<OrchestratorDeps['persistLogs']>;
  private readonly notifyUpdate: NonNullable<OrchestratorDeps['notifyUpdate']>;
  private readonly isLocationLabelConfirmed: NonNullable<
    OrchestratorDeps['isLocationLabelConfirmed']
  >;
  private readonly rememberLocationLabel: NonNullable<
    OrchestratorDeps['rememberLocationLabel']
  >;
  private readonly tabTracker: OwnedTabTracker;
  private readonly liveBridge: LiveTabBridge;
  private readonly minActionIntervalMs: number;
  private readonly retryDelayMs: number;
  private readonly now: () => number;

  private activeRun: RunState | null = null;
  private cancelRequested = false;
  private readonly inFlightStores = new Set<StoreId>();
  private commitChain: Promise<void> = Promise.resolve();
  private readonly queues = new Map<StoreId, StoreActionQueue>();
  // Keep Smart List live lookups on a separate queue so a slow/timed-out autocomplete
  // query can NEVER deadlock a subsequent Compare run's store queue (e.g. Zepto stuck on Checking login).
  private readonly lookupQueues = new Map<StoreId, StoreActionQueue>();
  private readonly lookupSessions = new Map<
    StoreId,
    { adapter: StoreAdapter; pinCode: string; simulationMode: boolean }
  >();
  private readonly lookupCache = new Map<
    string,
    { ts: number; response: CheckItemOptionsResponse }
  >();

  constructor(deps: OrchestratorDeps = {}) {
    this.tabTracker = deps.tabTracker ?? createChromeTabTracker();
    this.liveBridge = createChromeLiveTabBridge(this.tabTracker);
    this.createAdapter =
      deps.createAdapter ??
      ((storeId, options) =>
        resolveStoreAdapter(storeId, {
          simulationMode: options.simulationMode,
          simulationScenario: options.simulationScenario,
          targetPinCode: options.targetPinCode,
          targetAddress: options.targetAddress,
          storeMode: options.storeMode,
          simulationLatencyMs: 90,
          hasMembership: options.hasMembership,
          liveBridge: this.liveBridge,
        }));
    this.loadSettings = deps.loadSettings ?? getSettings;
    this.loadActiveRun = deps.loadActiveRun ?? getActiveRun;
    this.persistActiveRun = deps.persistActiveRun ?? saveActiveRun;
    this.persistLogs = deps.persistLogs ?? appendRunLogs;
    this.notifyUpdate = deps.notifyUpdate ?? broadcastRunState;
    this.isLocationLabelConfirmed =
      deps.isLocationLabelConfirmed ?? isStoreLocationLabelConfirmed;
    this.rememberLocationLabel =
      deps.rememberLocationLabel ?? rememberConfirmedStoreLocationLabel;
    this.minActionIntervalMs = deps.minActionIntervalMs ?? DEFAULT_MIN_ACTION_INTERVAL_MS;
    this.retryDelayMs = deps.retryDelayMs ?? 200;
    this.now = deps.now ?? (() => Date.now());
  }

  private getQueue(storeId: StoreId): StoreActionQueue {
    let q = this.queues.get(storeId);
    if (!q) {
      q = new StoreActionQueue(this.minActionIntervalMs);
      this.queues.set(storeId, q);
    }
    return q;
  }

  private getLookupQueue(storeId: StoreId): StoreActionQueue {
    let q = this.lookupQueues.get(storeId);
    if (!q) {
      q = new StoreActionQueue(0);
      this.lookupQueues.set(storeId, q);
    }
    return q;
  }

  private logEntry(run: RunState, entry: Omit<RunLogEntry, 'timestamp'>): RunLogEntry {
    const full: RunLogEntry = {
      timestamp: this.now(),
      ...entry,
    };
    run.log.push(full);
    return full;
  }

  private enqueueCommit(
    snapshot: RunState,
    newLogs: readonly RunLogEntry[] = [],
  ): Promise<void> {
    const task = this.commitChain.then(async () => {
      await this.persistActiveRun(snapshot);
      if (newLogs.length > 0) {
        await this.persistLogs(newLogs);
      }
      this.notifyUpdate(snapshot);
    });
    this.commitChain = task.catch(() => undefined);
    return task;
  }

  private async commit(run: RunState, newLogs: readonly RunLogEntry[] = []): Promise<void> {
    run.updatedAt = this.now();
    this.activeRun = run;
    const snapshot = structuredClone(run);
    await this.enqueueCommit(snapshot, newLogs);
  }

  /**
   * Mutates the single canonical `this.activeRun` instance for `runId` and serializes
   * persistence + broadcast so parallel store updates or retries never overwrite each other.
   */
  private async updateRun(
    runId: string,
    mutator: (run: RunState) => RunLogEntry[] | void,
  ): Promise<RunState | null> {
    const current = this.activeRun;
    if (!current || current.runId !== runId) return null;
    const logs = mutator(current) ?? [];
    current.updatedAt = this.now();
    const snapshot = structuredClone(current);
    await this.enqueueCommit(snapshot, logs);
    return current;
  }

  private async finalizeIfIdle(runId: string): Promise<RunState | null> {
    if (this.inFlightStores.size > 0) {
      return this.activeRun?.runId === runId ? this.activeRun : null;
    }
    return this.updateRun(runId, (run) => {
      const nextStatus = this.cancelRequested ? 'cancelled' : finalizeRunStatus(run);
      if (run.status === nextStatus && run.finishedAt !== undefined) {
        return;
      }
      run.status = nextStatus;
      if (run.status !== 'running') {
        run.finishedAt = this.now();
        return [
          this.logEntry(run, {
            step: 'finish',
            level: 'info',
            message: `Run finished with status "${run.status}".`,
          }),
        ];
      }
      return undefined;
    });
  }

  /**
   * Recovers cleanly if the MV3 service worker was terminated mid-run (FR-33, AC-12).
   * Marks in-flight runs as `incomplete` so partial data is never presented as full.
   */
  async recoverIncompleteRun(): Promise<RunState | null> {
    const saved = await this.loadActiveRun();
    if (!saved) {
      this.activeRun = null;
      return null;
    }

    if (saved.status === 'running') {
      const recoveryLogs: RunLogEntry[] = [];
      for (const storeId of ALL_STORE_IDS) {
        const s = saved.stores[storeId];
        if (
          s.status === 'pending' ||
          s.status === 'checking_session' ||
          s.status === 'checking_address' ||
          s.status === 'searching'
        ) {
          s.status = 'failed';
          s.errorMessage =
            'Run interrupted when the background worker stopped. Retry this store or start again.';
          s.updatedAt = this.now();
          recoveryLogs.push(
            this.logEntry(saved, {
              storeId,
              step: 'recover',
              level: 'warn',
              message: 'Store check interrupted by service worker restart.',
            }),
          );
        }
      }
      saved.status = 'incomplete';
      saved.finishedAt = this.now();
      recoveryLogs.push(
        this.logEntry(saved, {
          step: 'recover',
          level: 'warn',
          message: 'Marked previous run incomplete after service worker restart.',
        }),
      );
      await this.commit(saved, recoveryLogs);
      await this.tabTracker.closeAllOwned();
      return this.activeRun;
    }

    this.activeRun = saved;
    return saved;
  }

  async getCurrentRun(): Promise<RunState | null> {
    if (this.activeRun) return this.activeRun;
    return this.recoverIncompleteRun();
  }

  async startRun(request: StartRunRequest): Promise<RunState> {
    const settings = await this.loadSettings();
    const simulationMode = request.simulationMode ?? settings.simulationMode;
    const simulationScenario = request.simulationScenario ?? settings.simulationScenario;

    this.cancelRequested = false;
    this.lookupSessions.clear();
    this.lookupQueues.clear();
    this.queues.clear();
    this.liveBridge.resetTabs?.();
    await this.tabTracker.closeAllOwned();

    const ts = this.now();
    const stores = {} as Record<StoreId, StoreRunState>;
    const enabledStoreIds: StoreId[] = [];

    for (const storeId of ALL_STORE_IDS) {
      const storeSetting = settings.stores[storeId];
      const mode = simulationMode ? 'simulated' : storeSetting.mode;
      if (!storeSetting.enabled) {
        stores[storeId] = {
          storeId,
          status: 'cancelled',
          mode,
          completedItems: 0,
          totalItems: request.items.length,
          errorMessage: 'Disabled in Options',
          updatedAt: ts,
        };
      } else {
        enabledStoreIds.push(storeId);
        stores[storeId] = {
          storeId,
          status: 'pending',
          mode,
          completedItems: 0,
          totalItems: request.items.length,
          updatedAt: ts,
        };
      }
    }

    const run: RunState = {
      runId: makeRunId(ts),
      status: 'running',
      simulationMode,
      simulationScenario,
      address: request.address,
      items: request.items,
      stores,
      results: [],
      verifiedQuotes: {},
      startedAt: ts,
      updatedAt: ts,
      log: [],
    };

    const startLog = this.logEntry(run, {
      step: 'start',
      level: 'info',
      message: `Started ${simulationMode ? 'simulated' : 'live'} comparison for ${request.items.length} item(s) across ${enabledStoreIds.length} store(s).`,
    });

    await this.commit(run, [startLog]);

    // Execute enabled stores in parallel; one store failing never stops others (FR-30, NFR-03).
    // Track in-flight stores so a concurrent retryStore() cannot overwrite sibling results.
    for (const storeId of enabledStoreIds) {
      this.inFlightStores.add(storeId);
    }
    await Promise.allSettled(
      enabledStoreIds.map((storeId) => this.runSingleStore(run.runId, storeId)),
    );

    await this.finalizeIfIdle(run.runId);
    return structuredClone(this.activeRun ?? run);
  }

  async cancelRun(): Promise<RunState | null> {
    this.cancelRequested = true;
    const run = this.activeRun ?? (await this.loadActiveRun());
    if (!run) return null;

    const logs: RunLogEntry[] = [];
    for (const storeId of ALL_STORE_IDS) {
      const s = run.stores[storeId];
      if (
        s.status === 'pending' ||
        s.status === 'checking_session' ||
        s.status === 'checking_address' ||
        s.status === 'searching'
      ) {
        s.status = 'cancelled';
        s.errorMessage = 'Cancelled by you.';
        s.updatedAt = this.now();
        logs.push(
          this.logEntry(run, {
            storeId,
            step: 'cancel',
            level: 'info',
            message: 'Store check cancelled by user.',
          }),
        );
      }
    }

    run.status = 'cancelled';
    run.finishedAt = this.now();
    this.lookupSessions.clear();
    this.lookupQueues.clear();
    this.queues.clear();
    this.liveBridge.resetTabs?.();
    await this.tabTracker.closeAllOwned();
    await this.commit(run, logs);
    return this.activeRun;
  }

  async retryStore(
    storeId: StoreId,
    confirmLocationMatches = false,
  ): Promise<RunState | null> {
    const run = this.activeRun ?? (await this.loadActiveRun());
    if (!run) return null;
    if (this.inFlightStores.has(storeId)) {
      return structuredClone(run);
    }

    this.activeRun = run;
    this.cancelRequested = false;
    this.inFlightStores.add(storeId);
    const runId = run.runId;

    await this.updateRun(runId, (current) => {
      // Clear ONLY this store's previous results so sibling stores remain intact.
      current.results = current.results.filter((r) => r.storeId !== storeId);
      delete current.verifiedQuotes[storeId];
      current.status = 'running';
      current.finishedAt = undefined;
      current.stores[storeId] = {
        ...current.stores[storeId],
        status: 'pending',
        completedItems: 0,
        currentItemName: undefined,
        errorMessage: undefined,
        updatedAt: this.now(),
      };
      return [
        this.logEntry(current, {
          storeId,
          step: 'retry',
          level: 'info',
          message: confirmLocationMatches
            ? 'Retrying store check with user-confirmed label location.'
            : 'Retrying store check.',
        }),
      ];
    });

    await this.runSingleStore(runId, storeId, confirmLocationMatches);
    await this.finalizeIfIdle(runId);
    return this.activeRun ? structuredClone(this.activeRun) : null;
  }

  private async runSingleStore(
    runId: string,
    storeId: StoreId,
    confirmLocationMatches = false,
  ): Promise<void> {
    const initialRun = this.activeRun;
    if (!initialRun || initialRun.runId !== runId) {
      this.inFlightStores.delete(storeId);
      return;
    }

    const queue = this.getQueue(storeId);
    const settings = await this.loadSettings();
    const adapter = this.createAdapter(storeId, {
      simulationMode: initialRun.simulationMode,
      simulationScenario: initialRun.simulationScenario,
      targetPinCode: initialRun.address.pinCode,
      targetAddress: initialRun.address,
      storeMode: settings.stores[storeId].mode,
      hasMembership: settings.stores[storeId].hasMembership,
    });
    const targetAddressPin = initialRun.address.pinCode;
    const runItems = [...initialRun.items];

    const isCancelled = (): boolean => this.cancelRequested || this.activeRun?.runId !== runId;

    try {
      // 1. Check session (login / block / link-only).
      await this.updateRun(runId, (run) => {
        run.stores[storeId].status = 'checking_session';
      });

      const session = await queue.enqueue(() =>
        withReadRetry(() => adapter.getSession(), {
          delayMs: this.retryDelayMs,
        }),
      );

      if (isCancelled()) return;

      if (session.status === 'link_only') {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].status = 'link_only';
          run.stores[storeId].errorMessage = session.message;
          return [
            this.logEntry(run, {
              storeId,
              step: 'session',
              level: 'info',
              message: 'Store is configured as link-only pending Phase 0.',
            }),
          ];
        });
        return;
      }

      if (session.status === 'login_needed') {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].status = 'login_needed';
          run.stores[storeId].errorMessage =
            session.message ?? 'Sign in needed on store website.';
          return [
            this.logEntry(run, {
              storeId,
              step: 'session',
              level: 'warn',
              message: 'Login required before searching.',
            }),
          ];
        });
        return;
      }

      if (session.status === 'blocked') {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].status = 'blocked';
          run.stores[storeId].errorMessage =
            session.message ?? 'CAPTCHA or block detected. Stopped safely.';
          return [
            this.logEntry(run, {
              storeId,
              step: 'session',
              level: 'error',
              message: 'CAPTCHA or anti-bot block encountered; halted immediately.',
            }),
          ];
        });
        return;
      }

      if (session.status === 'not_serviceable') {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].status = 'not_serviceable';
          run.stores[storeId].errorMessage =
            session.message ??
            `${STORE_CATALOG[storeId].displayName} does not deliver to PIN ${targetAddressPin}.`;
          return [
            this.logEntry(run, {
              storeId,
              step: 'session',
              level: 'warn',
              message: `Store does not deliver to PIN ${targetAddressPin}.`,
            }),
          ];
        });
        return;
      }

      // 2. Verify delivery location matches chosen address (FR-03, FR-05, AC-02).
      await this.updateRun(runId, (run) => {
        run.stores[storeId].status = 'checking_address';
      });

      const location = await queue.enqueue(() =>
        withReadRetry(() => adapter.getDeliveryLocation(), {
          delayMs: this.retryDelayMs,
        }),
      );

      if (isCancelled()) return;

      if (location.serviceable === false) {
        const msg =
          location.mismatchReason ??
          `${STORE_CATALOG[storeId].displayName} does not deliver to PIN ${targetAddressPin}.`;
        await this.updateRun(runId, (run) => {
          run.stores[storeId].location = location;
          run.stores[storeId].status = 'not_serviceable';
          run.stores[storeId].errorMessage = msg;
          return [
            this.logEntry(run, {
              storeId,
              step: 'address',
              level: 'warn',
              message: msg,
            }),
          ];
        });
        return;
      }

      const hasConflictingPin =
        Boolean(location.pinCode) && location.pinCode !== targetAddressPin;
      const isNoLocationText = /^(No location detected|No delivery address selected)/i.test(
        location.text,
      );
      const previouslyConfirmed =
        !location.matchesTarget && !hasConflictingPin && !isNoLocationText
          ? await this.isLocationLabelConfirmed(storeId, targetAddressPin, location.text)
          : false;

      if (
        !location.matchesTarget &&
        (confirmLocationMatches || previouslyConfirmed) &&
        !hasConflictingPin &&
        !isNoLocationText
      ) {
        if (confirmLocationMatches) {
          await this.rememberLocationLabel(storeId, targetAddressPin, location.text);
        }
        await this.updateRun(runId, (run) => {
          run.stores[storeId].location = {
            ...location,
            matchesTarget: true,
            mismatchReason: undefined,
            text: `${location.text} (confirmed as PIN ${targetAddressPin})`,
          };
          return [
            this.logEntry(run, {
              storeId,
              step: 'address',
              level: 'info',
              message: previouslyConfirmed
                ? 'Matched previously confirmed store address label for target PIN code.'
                : 'User confirmed store address label matches target PIN code.',
            }),
          ];
        });
      } else if (!location.matchesTarget) {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].location = location;
          run.stores[storeId].status = 'wrong_address';
          run.stores[storeId].errorMessage =
            location.mismatchReason ??
            `Store is set to a different delivery area (${location.pinCode ?? 'unknown'}).`;
          return [
            this.logEntry(run, {
              storeId,
              step: 'address',
              level: 'warn',
              message:
                'Store delivery location does not match selected PIN code; skipped search.',
            }),
          ];
        });
        return;
      } else {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].location = location;
        });
      }

      // 3. Read fee rules and ETA (never guessed — unknown ETA stays null).
      const feeRules = await queue.enqueue(() =>
        withReadRetry(() => adapter.getFeeRules(), {
          delayMs: this.retryDelayMs,
        }),
      );

      if (isCancelled()) return;

      if (!feeRules.isAcceptingOrders) {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].feeRules = feeRules;
          run.stores[storeId].status = 'failed';
          run.stores[storeId].errorMessage =
            feeRules.notAcceptingReason ?? 'Store is currently not accepting orders.';
          return [
            this.logEntry(run, {
              storeId,
              step: 'fees',
              level: 'warn',
              message: 'Store not currently accepting orders.',
            }),
          ];
        });
        return;
      }

      // 4. Search items one at a time with politeness spacing (NFR-05).
      await this.updateRun(runId, (run) => {
        run.stores[storeId].feeRules = feeRules;
        run.stores[storeId].status = 'searching';
      });

      for (const item of runItems) {
        if (isCancelled()) return;
        await this.updateRun(runId, (run) => {
          run.stores[storeId].currentItemName = item.name;
        });

        const retryLogs: RunLogEntry[] = [];
        const result = await this.searchOneItem(adapter, queue, item, (attempt) => {
          retryLogs.push({
            timestamp: this.now(),
            storeId,
            step: 'item',
            level: 'warn',
            message: `"${item.name}": attempt ${attempt} failed — retrying once before marking could not check.`,
          });
        });
        if (isCancelled()) return;

        await this.updateRun(runId, (run) => {
          run.results.push(result);
          const s = run.stores[storeId];
          // Backfill ETA from search results when the homepage didn't expose one.
          if (s.feeRules && s.feeRules.etaMinutes === null) {
            const listingEta = result.listings.find(
              (l) => l.etaMinutes !== null && l.etaMinutes !== undefined,
            )?.etaMinutes;
            if (listingEta !== undefined && listingEta !== null) {
              s.feeRules = {
                ...s.feeRules,
                etaMinutes: listingEta,
                etaLabel: `${listingEta} mins`,
              };
            }
          }
          s.completedItems += 1;
          run.log.push(...retryLogs);
          return [
            ...retryLogs,
            this.logEntry(run, {
              storeId,
              step: 'item',
              level: result.listings.length > 0 ? 'info' : 'warn',
              message:
                result.listings.length > 0
                  ? `"${item.name}": ${result.listings.length} listing(s) (${result.availability}).`
                  : `"${item.name}": 0 listing(s) (${result.availability})${result.reason ? ` — ${result.reason}` : ''}`,
            }),
          ];
        });
      }

      await this.updateRun(runId, (run) => {
        const s = run.stores[storeId];
        s.currentItemName = undefined;
        const storeResults = run.results.filter((r) => r.storeId === storeId);
        const allNotServiceable =
          storeResults.length > 0 &&
          storeResults.every((r) => r.availability === 'not_serviceable');
        if (allNotServiceable) {
          s.status = 'not_serviceable';
          s.errorMessage = `${STORE_CATALOG[storeId].displayName} does not deliver these items to PIN ${targetAddressPin}.`;
          return [
            this.logEntry(run, {
              storeId,
              step: 'search',
              level: 'warn',
              message: `All ${storeResults.length} checked item(s) marked not deliverable to PIN ${targetAddressPin}.`,
            }),
          ];
        }
        s.status = 'done';
        return [
          this.logEntry(run, {
            storeId,
            step: 'search',
            level: 'info',
            message: `Completed ${s.completedItems}/${s.totalItems} item checks.`,
          }),
        ];
      });
    } catch (error) {
      if (isCancelled()) return;
      if (error instanceof StoreBlockedError) {
        await this.updateRun(runId, (run) => {
          run.stores[storeId].status = 'blocked';
          run.stores[storeId].errorMessage = error.message;
          return [
            this.logEntry(run, {
              storeId,
              step: 'search',
              level: 'error',
              message: 'CAPTCHA or block detected mid-search; stopped without retry.',
            }),
          ];
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Unexpected store error.';
      await this.updateRun(runId, (run) => {
        run.stores[storeId].status = 'failed';
        run.stores[storeId].errorMessage = message;
        return [
          this.logEntry(run, {
            storeId,
            step: 'search',
            level: 'error',
            message: `Store failed: ${message}`,
          }),
        ];
      });
    } finally {
      this.inFlightStores.delete(storeId);
    }
  }

  private async searchOneItem(
    adapter: StoreAdapter,
    queue: StoreActionQueue,
    item: RequestedItem,
    onRetry?: (attempt: number, error: unknown) => void,
  ): Promise<ItemSearchResult> {
    try {
      // Try up to 2 times total (initial attempt + 1 retry) before marking "could_not_check".
      const listings = await queue.enqueue(() =>
        withReadRetry(() => adapter.search(item), {
          maxRetries: 1,
          delayMs: this.retryDelayMs,
          onRetry,
        }),
      );

      if (listings.length === 0) {
        return {
          itemId: item.id,
          storeId: adapter.id,
          availability: 'not_found',
          listings: [],
          reason: `No matching product found on ${STORE_CATALOG[adapter.id].displayName}.`,
          checkedAt: this.now(),
        };
      }

      const hasAvailable = listings.some((l) => l.availability === 'available');
      const fallbackAvail = listings[0]?.availability ?? 'not_found';

      return {
        itemId: item.id,
        storeId: adapter.id,
        availability: hasAvailable ? 'available' : fallbackAvail,
        listings,
        reason: hasAvailable ? undefined : listings[0]?.reason,
        checkedAt: this.now(),
      };
    } catch (error) {
      if (error instanceof StoreBlockedError) {
        throw error;
      }
      if (error instanceof Error && error.message.startsWith('NOT_SERVICEABLE:')) {
        return {
          itemId: item.id,
          storeId: adapter.id,
          availability: 'not_serviceable',
          listings: [],
          reason: error.message.replace(/^NOT_SERVICEABLE:\s*/, '').trim(),
          checkedAt: this.now(),
        };
      }
      return {
        itemId: item.id,
        storeId: adapter.id,
        availability: 'could_not_check',
        listings: [],
        reason:
          error instanceof Error
            ? `Could not check: ${error.message}`
            : 'Could not read search results.',
        checkedAt: this.now(),
      };
    }
  }

  /**
   * Verifies a store's cart total on explicit user click (FR-61, FR-62, AC-10).
   * Never clicks checkout or pay (enforced by adapter guards, NFR-08).
   */
  async verifyStoreCart(
    storeId: StoreId,
    lines: CartLine[],
    allowExistingCart: boolean,
  ): Promise<VerifyCartResponse> {
    const run = this.activeRun ?? (await this.loadActiveRun());
    if (!run) {
      throw new Error('No active comparison run to verify.');
    }

    const settings = await this.loadSettings();
    const adapter = this.createAdapter(storeId, {
      simulationMode: run.simulationMode,
      simulationScenario: run.simulationScenario,
      targetPinCode: run.address.pinCode,
      targetAddress: run.address,
      storeMode: settings.stores[storeId].mode,
      hasMembership: settings.stores[storeId].hasMembership,
    });

    const queue = this.getQueue(storeId);
    const session = await queue.enqueue(() => adapter.getSession());
    const existingCount = session.existingCartItemCount ?? 0;

    if (existingCount > 0 && !allowExistingCart) {
      return {
        kind: 'confirm_existing_cart',
        existingCartItemCount: existingCount,
      };
    }

    const quote = await queue.enqueue(() => adapter.verifyCart(lines));
    run.verifiedQuotes[storeId] = quote;
    const log = this.logEntry(run, {
      storeId,
      step: 'verify_cart',
      level: 'info',
      message: `Verified cart bill (${lines.length} line(s)).`,
    });
    await this.commit(run, [log]);

    return {
      kind: 'verified',
      quote,
    };
  }

  /**
   * Runs a quick, read-only live lookup against Zepto (or the first enabled store)
   * using a warm, reused background session + 2-minute cache so EVERY SKU listed
   * in Zepto (not just a hardcoded catalog) appears in the Smart List dropdown.
   */
  async checkItemOptions(
    item: RequestedItem,
    address: Address,
  ): Promise<CheckItemOptionsResponse> {
    if (this.inFlightStores.size > 0) {
      throw new Error(
        'A comparison is running right now. Wait a moment and try searching live options again.',
      );
    }

    const settings = await this.loadSettings();
    // Prefer Blinkit first for live Smart List lookups because Blinkit returns cards in
    // 2–4 seconds on desktop background tabs without Zepto's hidden-tab stall.
    const preferredOrder: StoreId[] = [
      'blinkit',
      'zepto',
      'bigbasket',
      'flipkart',
      'instamart',
      'amazon',
    ];
    const targetStoreId = preferredOrder.find((id) => {
      const st = settings.stores[id];
      return settings.simulationMode ? st.enabled : st.enabled && st.mode === 'live';
    });
    if (!targetStoreId) {
      throw new Error(
        'Enable Zepto (or another grocery app) in Setup to search every live item.',
      );
    }

    const queryText = [item.brand, item.variant, item.name]
      .filter(Boolean)
      .join(' ')
      .trim()
      .toLowerCase();
    const cacheKey = `${targetStoreId}|${settings.simulationMode ? 'sim' : 'live'}|${address.pinCode}|${queryText}`;
    const cached = this.lookupCache.get(cacheKey);
    const LOOKUP_CACHE_TTL_MS = 2 * 60 * 1000;
    if (cached && this.now() - cached.ts < LOOKUP_CACHE_TTL_MS) {
      return cached.response;
    }

    const queue = this.getLookupQueue(targetStoreId);

    const ensureWarmAdapter = async (): Promise<StoreAdapter> => {
      const existing = this.lookupSessions.get(targetStoreId);
      if (
        existing &&
        existing.pinCode === address.pinCode &&
        existing.simulationMode === settings.simulationMode
      ) {
        return existing.adapter;
      }

      const adapter = this.createAdapter(targetStoreId, {
        simulationMode: settings.simulationMode,
        simulationScenario: settings.simulationScenario,
        targetPinCode: address.pinCode,
        targetAddress: address,
        storeMode: settings.stores[targetStoreId].mode,
        hasMembership: settings.stores[targetStoreId].hasMembership,
      });

      // Verify delivery location once per warm (storeId, pinCode) session so prices
      // always match the user's selected PIN code.
      const location = await queue.enqueue(() =>
        withReadRetry(() => adapter.getDeliveryLocation(), {
          delayMs: this.retryDelayMs,
        }),
      );
      if (location.serviceable === false) {
        throw new Error(
          location.mismatchReason ??
            `${STORE_CATALOG[targetStoreId].displayName} does not deliver to PIN ${address.pinCode}.`,
        );
      }
      const hasConflictingPin =
        Boolean(location.pinCode) && location.pinCode !== address.pinCode;
      if (!location.matchesTarget) {
        const confirmed =
          !hasConflictingPin &&
          !/^(No location detected|No delivery address selected)/i.test(location.text)
            ? await this.isLocationLabelConfirmed(
                targetStoreId,
                address.pinCode,
                location.text,
              )
            : false;
        if (!confirmed) {
          throw new Error(
            location.mismatchReason ??
              `${STORE_CATALOG[targetStoreId].displayName} location doesn't match PIN ${address.pinCode} yet.`,
          );
        }
      }

      this.lookupSessions.set(targetStoreId, {
        adapter,
        pinCode: address.pinCode,
        simulationMode: settings.simulationMode,
      });
      return adapter;
    };

    const runSearch = async (): Promise<Awaited<ReturnType<StoreAdapter['search']>>> => {
      const adapter = await ensureWarmAdapter();
      try {
        return await queue.enqueue(() =>
          withReadRetry(() => adapter.search(item), { delayMs: this.retryDelayMs }),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // Recover cleanly once if the user manually closed the background lookup window.
        if (/no tab with id|was closed|invalid tab/i.test(msg)) {
          this.lookupSessions.delete(targetStoreId);
          const fresh = await ensureWarmAdapter();
          return queue.enqueue(() =>
            withReadRetry(() => fresh.search(item), { delayMs: this.retryDelayMs }),
          );
        }
        throw err;
      }
    };

    const LOOKUP_TIMEOUT_MS = 10_000;
    const listings = await Promise.race([
      runSearch(),
      new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                `${STORE_CATALOG[targetStoreId].displayName} took too long to reply. Tap Search again or add the item directly.`,
              ),
            ),
          LOOKUP_TIMEOUT_MS,
        ),
      ),
    ]);

    const seen = new Set<string>();
    const options: CheckItemOptionsResponse['options'] = [];
    // Show available products first while preserving the store's own relevance ranking.
    const sorted = [...listings].sort((a, b) => {
      const aAvail = a.availability === 'available' ? 0 : 1;
      const bAvail = b.availability === 'available' ? 0 : 1;
      return aAvail - bAvail;
    });

    for (const listing of sorted) {
      if (listing.availability === 'not_found') continue;
      const packKey =
        listing.packSize && listing.unit ? `${listing.packSize}${listing.unit}` : '';
      const key = `${listing.title.toLowerCase().trim()}|${packKey}`;
      if (seen.has(key)) continue;
      seen.add(key);

      options.push({
        title: listing.title,
        brand: listing.brand,
        variant: listing.variant,
        packSize: listing.packSize,
        unit: listing.unit,
        packFormat: inferPackFormatFromTitle(listing.title),
        pricePaise: listing.pricePaise,
        mrpPaise: listing.mrpPaise > listing.pricePaise ? listing.mrpPaise : undefined,
        imageUrl: listing.imageUrl,
        availability: listing.availability,
        productUrl: listing.productUrl,
      });
      if (options.length >= 20) break;
    }

    const response: CheckItemOptionsResponse = {
      storeId: targetStoreId,
      options,
      note:
        options.length === 0
          ? `No live options returned by ${STORE_CATALOG[targetStoreId].displayName} right now.`
          : undefined,
    };

    if (options.length > 0) {
      if (this.lookupCache.size >= 60) {
        const oldestKey = this.lookupCache.keys().next().value;
        if (oldestKey !== undefined) this.lookupCache.delete(oldestKey);
      }
      this.lookupCache.set(cacheKey, { ts: this.now(), response });
    }

    return response;
  }

  async openStoreUrl(url: string): Promise<void> {
    await this.tabTracker.openUserFacingTab(url);
  }
}
