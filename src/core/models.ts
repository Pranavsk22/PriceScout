import type { Paise } from './money';

export const ALL_STORE_IDS = [
  'zepto',
  'blinkit',
  'instamart',
  'bigbasket',
  'amazon',
  'flipkart',
] as const;

export type StoreId = (typeof ALL_STORE_IDS)[number];

export type StoreIntegrationMode = 'live' | 'link_only' | 'simulated';

export interface StoreMetadata {
  readonly id: StoreId;
  readonly displayName: string;
  readonly shortName: string;
  readonly baseUrl: string;
  readonly searchUrlTemplate: string;
  readonly hostPatterns: readonly string[];
  readonly accentColor: string;
  readonly phaseNote: string;
}

export const STORE_CATALOG: Readonly<Record<StoreId, StoreMetadata>> = {
  zepto: {
    id: 'zepto',
    displayName: 'Zepto',
    shortName: 'ZEP',
    baseUrl: 'https://www.zepto.com',
    searchUrlTemplate: 'https://www.zepto.com/search?query={query}',
    hostPatterns: [
      'https://*.zeptonow.com/*',
      'https://*.zepto.co.in/*',
      'https://*.zepto.com/*',
    ],
    accentColor: '#7C3AED',
    phaseNote:
      'Phase 2 live adapter (opt-in); official zeptonow/mcp exists as a future option.',
  },
  blinkit: {
    id: 'blinkit',
    displayName: 'Blinkit',
    shortName: 'BLK',
    baseUrl: 'https://blinkit.com',
    searchUrlTemplate: 'https://blinkit.com/s/?q={query}',
    hostPatterns: ['https://*.blinkit.com/*'],
    accentColor: '#CA8A04',
    phaseNote: 'Phase 2 live adapter (opt-in); detects WebMCP page tools first, then DOM.',
  },
  instamart: {
    id: 'instamart',
    displayName: 'Swiggy Instamart',
    shortName: 'INS',
    baseUrl: 'https://www.swiggy.com/instamart',
    searchUrlTemplate: 'https://www.swiggy.com/instamart/search?query={query}',
    hostPatterns: ['https://*.swiggy.com/*', 'https://*.instamart.in/*'],
    accentColor: '#EA580C',
    phaseNote:
      'Phase 4 live adapter (switch dropdown to Live). Swiggy requires signing in on swiggy.com for /instamart/search.',
  },
  bigbasket: {
    id: 'bigbasket',
    displayName: 'BigBasket',
    shortName: 'BB',
    baseUrl: 'https://www.bigbasket.com',
    searchUrlTemplate: 'https://www.bigbasket.com/ps/?q={query}',
    hostPatterns: ['https://*.bigbasket.com/*'],
    accentColor: '#16A34A',
    phaseNote: 'Phase 4 adapter target; verify bot-blocking behaviour in Phase 0.',
  },
  amazon: {
    id: 'amazon',
    displayName: 'Amazon.in',
    shortName: 'AMZ',
    baseUrl: 'https://www.amazon.in/fresh',
    searchUrlTemplate: 'https://www.amazon.in/s?k={query}&i=nowstore',
    hostPatterns: ['https://*.amazon.in/*'],
    accentColor: '#0284C7',
    phaseNote: 'Phase 4 adapter target; confirm Fresh coverage & ToS in Phase 0.',
  },
  flipkart: {
    id: 'flipkart',
    displayName: 'Flipkart',
    shortName: 'FLK',
    baseUrl: 'https://www.flipkart.com/grocery-supermart-store',
    searchUrlTemplate: 'https://www.flipkart.com/search?q={query}&marketplace=GROCERY',
    hostPatterns: ['https://*.flipkart.com/*'],
    accentColor: '#2563EB',
    phaseNote: 'Phase 4 adapter target; confirm desktop Flipkart Minutes in Phase 0.',
  },
};

export type AddressTag = 'Home' | 'Work' | 'Parents' | 'Other';

export interface Address {
  id: string;
  label: string;
  tag?: AddressTag;
  /** Optional small street/landmark hint (no door/flat number required). */
  streetHint?: string;
  text: string;
  pinCode: string;
  lat: number;
  lng: number;
  createdAt: number;
  updatedAt: number;
}

export interface StoreLocation {
  label?: string;
  text: string;
  pinCode?: string;
  lat?: number;
  lng?: number;
  /** True when the store's currently active delivery location matches the target address. */
  matchesTarget: boolean;
  /** Explicitly false when the store confirms it does NOT deliver to this PIN code. */
  serviceable?: boolean;
  mismatchReason?: string;
}

export type SessionStatus =
  | 'ready'
  | 'login_needed'
  | 'wrong_address'
  | 'not_serviceable'
  | 'blocked'
  | 'link_only'
  | 'error';

export interface SessionState {
  status: SessionStatus;
  message?: string;
  loggedIn: boolean;
  existingCartItemCount?: number;
}

export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'pc' | 'pack' | 'dozen';

export interface RequestedItem {
  id: string;
  rawText: string;
  name: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  /** Optional pack format (e.g. "Pouch", "Tetra Pack", "Spray", "Cream", "Roll-On"). */
  packFormat?: string;
  /** True once the user explicitly selected an unambiguous product option while drafting. */
  clarified?: boolean;
  quantity: number;
  allowOtherBrands: boolean;
  allowOtherPackSizes: boolean;
}

export type Offer =
  | {
      kind: 'multi_buy';
      buyQty: number;
      freeQty: number;
      label: string;
    }
  | {
      kind: 'bundle_price';
      bundleQty: number;
      bundlePricePaise: Paise;
      label: string;
    }
  | {
      kind: 'note_only';
      noteType: 'coupon' | 'bank' | 'wallet';
      label: string;
    };

export interface CartDiscountRule {
  id: string;
  label: string;
  minSubtotalPaise: Paise;
  discountPaise: Paise;
  /** If false (default), only the single best non-stackable discount applies. */
  stackable?: boolean;
}

export type ListingAvailability =
  'available' | 'not_serviceable' | 'out_of_stock' | 'not_found' | 'could_not_check';

export interface Listing {
  storeId: StoreId;
  productId: string;
  title: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  mrpPaise: Paise;
  pricePaise: Paise;
  /** Membership-only price; applied ONLY when isMemberActive === true (FR-45). */
  membershipPricePaise?: Paise;
  isMemberActive?: boolean;
  availability: ListingAvailability;
  stockLimit?: number;
  etaMinutes?: number | null;
  etaLabel?: string | null;
  offers: Offer[];
  imageUrl?: string;
  productUrl: string;
  /** Human-readable reason for non-available states. */
  reason?: string;
}

export interface FeeRules {
  deliveryFeePaise: Paise;
  freeDeliveryThresholdPaise: Paise | null;
  handlingFeePaise: Paise;
  platformFeePaise: Paise;
  smallCartFeePaise: Paise;
  smallCartThresholdPaise: Paise | null;
  surgeFeePaise: Paise;
  surgeLabel?: string;
  cartDiscounts: CartDiscountRule[];
  etaMinutes: number | null;
  etaLabel: string | null;
  isAcceptingOrders: boolean;
  notAcceptingReason?: string;
}

export type MatchLabel = 'exact' | 'similar' | 'rejected';

export interface MatchEvaluation {
  listing: Listing;
  label: MatchLabel;
  score: number;
  reasons: string[];
  unitPricePaise: Paise | null;
  unitPriceLabel: string | null;
  fromRememberedChoice: boolean;
}

export interface ProductChoice {
  key: string;
  storeId: StoreId;
  productId: string;
  title: string;
  packSize?: number;
  unit?: Unit;
  confirmedAt: number;
}

export interface CartLine {
  itemId: string;
  listing: Listing;
  quantity: number;
}

export interface FeeBreakdown {
  deliveryFeePaise: Paise;
  handlingFeePaise: Paise;
  platformFeePaise: Paise;
  smallCartFeePaise: Paise;
  surgeFeePaise: Paise;
  totalFeesPaise: Paise;
  appliedDiscounts: Array<{ label: string; amountPaise: Paise }>;
  totalAutoDiscountPaise: Paise;
}

export interface VerifiedLineQuote {
  itemId: string;
  productId: string;
  unitPricePaise: Paise;
  lineTotalPaise: Paise;
  available: boolean;
  stockLimit?: number;
  note?: string;
}

export interface VerifiedQuote {
  storeId: StoreId;
  lines: VerifiedLineQuote[];
  itemSubtotalPaise: Paise;
  fees: FeeBreakdown;
  totalPaise: Paise;
  etaMinutes: number | null;
  etaLabel: string | null;
  existingCartItemCount: number;
  notes: string[];
  verifiedAt: number;
}

export interface PricedOrderLine {
  itemId: string;
  itemName: string;
  listing: Listing;
  quantity: number;
  unitPricePaise: Paise;
  baseSubtotalPaise: Paise;
  discountPaise: Paise;
  lineTotalPaise: Paise;
  appliedOfferLabel?: string;
  notes: string[];
}

export interface OrderPlan {
  storeId: StoreId;
  lines: PricedOrderLine[];
  itemSubtotalPaise: Paise;
  fees: FeeBreakdown;
  orderTotalPaise: Paise;
  etaMinutes: number | null;
  etaLabel: string | null;
  isVerified: boolean;
  notes: string[];
}

export interface BasketPlan {
  id: string;
  orders: OrderPlan[];
  totalPaise: Paise;
  /** Latest arrival across all orders in the plan; null if any order ETA is unknown. */
  etaMinutes: number | null;
  coveredItemIds: string[];
  missingItemIds: string[];
  isVerified: boolean;
}

export interface OptimiserResult {
  cheapest: BasketPlan | null;
  fastest: BasketPlan | null;
  best: BasketPlan | null;
  bestSingleStore: BasketPlan | null;
  /** Positive means cheapest saves money vs best single store; 0 means same/single-store wins. */
  splitSavingVsSingleStorePaise: Paise | null;
  totalItemsRequested: number;
  maxCoveredCount: number;
  evaluatedPlanCount: number;
  durationMs: number;
  tolerancePaise: Paise;
}

/**
 * Adapter contract (SRS §4.5). Adding a new store means implementing this interface
 * inside `src/adapters/<storeId>/` and registering it in `src/adapters/registry.ts`.
 */
export interface StoreAdapter {
  readonly id: StoreId;
  getSession(): Promise<SessionState>;
  getDeliveryLocation(): Promise<StoreLocation>;
  search(item: RequestedItem): Promise<Listing[]>;
  getFeeRules(): Promise<FeeRules>;
  verifyCart(lines: CartLine[]): Promise<VerifiedQuote>;
  productUrl(listing: Listing): string;
}

export type SimulationScenario = 'default' | 'case_a' | 'case_b' | 'edge_cases' | 'worst_case';

export interface StoreSettings {
  enabled: boolean;
  riskAcceptedAt?: number;
  mode: StoreIntegrationMode;
  /** User-declared membership (e.g. Zepto Pass, Swiggy One, Amazon Prime); applied only when a store shows a member price (FR-45). */
  hasMembership?: boolean;
}

export interface MembershipInfo {
  readonly label: string;
}

export const STORE_MEMBERSHIPS: Readonly<Partial<Record<StoreId, MembershipInfo>>> = {
  zepto: { label: 'Zepto Pass' },
  instamart: { label: 'Swiggy One' },
  bigbasket: { label: 'BB Star' },
  amazon: { label: 'Amazon Prime' },
  flipkart: { label: 'Flipkart VIP / Plus' },
};

export interface AppSettings {
  maxStores: 1 | 2 | 3;
  bestTolerancePaise: Paise;
  simulationMode: boolean;
  simulationScenario: SimulationScenario;
  stores: Record<StoreId, StoreSettings>;
  /** Optional user-supplied AI key (never sent product prices or PII; off by default). */
  optionalAiKey?: string;
  /** True once the user finishes or dismisses the guided first-run setup card. */
  onboardingCompleted?: boolean;
}

/**
 * Local-only buying frequency pattern for smart list auto-suggestions (zero backend, zero PII).
 */
export interface ItemPurchasePattern {
  key: string;
  name: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  lastQuantity: number;
  quantities: number[];
  timestamps: number[];
  /** Explicit user-selected cadence in days (e.g. 2 = every alternate day, 30 = monthly). */
  customIntervalDays?: number;
}

export type StoreRunStatus =
  | 'pending'
  | 'checking_session'
  | 'checking_address'
  | 'searching'
  | 'done'
  | 'login_needed'
  | 'wrong_address'
  | 'not_serviceable'
  | 'blocked'
  | 'link_only'
  | 'cancelled'
  | 'failed';

export interface StoreRunState {
  storeId: StoreId;
  status: StoreRunStatus;
  mode: StoreIntegrationMode;
  location?: StoreLocation;
  completedItems: number;
  totalItems: number;
  currentItemName?: string;
  feeRules?: FeeRules;
  errorMessage?: string;
  updatedAt: number;
  /** Tab ID created by this extension; only extension-opened tabs are ever closed (FR-32). */
  ownedTabId?: number;
}

export interface ItemSearchResult {
  itemId: string;
  storeId: StoreId;
  availability: ListingAvailability;
  listings: Listing[];
  reason?: string;
  checkedAt: number;
}

export type RunStatus = 'running' | 'completed' | 'cancelled' | 'incomplete' | 'failed';

export interface RunLogEntry {
  timestamp: number;
  storeId?: StoreId;
  step: string;
  level: 'info' | 'warn' | 'error';
  /** Must never include personal data such as full addresses, names, or credentials (NFR-16). */
  message: string;
}

export interface RunState {
  runId: string;
  status: RunStatus;
  simulationMode: boolean;
  simulationScenario: SimulationScenario;
  address: Address;
  items: RequestedItem[];
  stores: Record<StoreId, StoreRunState>;
  results: ItemSearchResult[];
  verifiedQuotes: Partial<Record<StoreId, VerifiedQuote>>;
  ownedWindowId?: number;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  log: RunLogEntry[];
}

export interface SavedList {
  id: string;
  name: string;
  rawText: string;
  items: RequestedItem[];
  updatedAt: number;
}

export interface RunHistoryEntry {
  runId: string;
  timestamp: number;
  addressLabel: string;
  pinCode: string;
  itemCount: number;
  cheapestTotalPaise: Paise | null;
  bestSummary: string;
  simulationMode: boolean;
}

export const DEFAULT_STALE_AFTER_MS = 10 * 60 * 1000; // 10 minutes (FR-64, NFR-05)
export const MAX_ITEMS_TWO_STORES = 20; // SRS §8.4
export const MAX_ITEMS_THREE_STORES = 12; // SRS §8.4
export const DEFAULT_BEST_TOLERANCE_PAISE: Paise = 2000; // INR 20 (P5)

export function createDefaultSettings(): AppSettings {
  const stores = {} as Record<StoreId, StoreSettings>;
  for (const id of ALL_STORE_IDS) {
    stores[id] = {
      enabled: id === 'zepto' || id === 'blinkit' || id === 'instamart',
      mode: 'simulated',
      hasMembership: id === 'zepto' || id === 'instamart' || id === 'amazon',
    };
  }
  return {
    maxStores: 2,
    bestTolerancePaise: DEFAULT_BEST_TOLERANCE_PAISE,
    simulationMode: true,
    simulationScenario: 'default',
    stores,
  };
}
