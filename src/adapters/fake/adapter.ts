import {
  STORE_CATALOG,
  computeFeeBreakdown,
  computeLinePrice,
  normalizeText,
  type CartLine,
  type FeeRules,
  type Listing,
  type RequestedItem,
  type SessionState,
  type SimulationScenario,
  type StoreAdapter,
  type StoreId,
  type StoreLocation,
  type VerifiedLineQuote,
  type VerifiedQuote,
} from '@/core';
import { StoreBlockedError } from '../shared/guards';
import {
  buildListingFromFixture,
  getFakeStoreConfig,
  type FakeStoreScenarioConfig,
} from './fixtures';

export interface FakeAdapterOptions {
  scenario?: SimulationScenario;
  targetPinCode?: string;
  latencyMs?: number;
  /** User-declared membership eligibility; only affects listings exposing membershipPricePaise (FR-45). */
  hasMembership?: boolean;
  overrideConfig?: Partial<FakeStoreScenarioConfig>;
}

/**
 * Simulated StoreAdapter used in Phase 1 end-to-end runs and automated contract testing.
 * Implements the exact SRS §4.5 StoreAdapter contract without touching live store sites.
 */
export class FakeStoreAdapter implements StoreAdapter {
  readonly id: StoreId;
  private readonly config: FakeStoreScenarioConfig;
  private readonly latencyMs: number;
  private readonly hasMembership: boolean;

  constructor(storeId: StoreId, options: FakeAdapterOptions = {}) {
    this.id = storeId;
    this.latencyMs = options.latencyMs ?? 0;
    this.hasMembership = options.hasMembership ?? false;
    const baseConfig = getFakeStoreConfig(
      storeId,
      options.scenario ?? 'default',
      options.targetPinCode ?? '560001',
    );
    this.config = { ...baseConfig, ...options.overrideConfig };
  }

  private async wait(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
  }

  async getSession(): Promise<SessionState> {
    await this.wait();
    if (this.config.sessionStatus === 'login_needed') {
      return {
        status: 'login_needed',
        loggedIn: false,
        message: 'Sign in on the store website, then retry.',
      };
    }
    if (this.config.sessionStatus === 'blocked') {
      return {
        status: 'blocked',
        loggedIn: true,
        message: 'CAPTCHA or anti-bot challenge detected (simulated). Stopped safely.',
      };
    }
    return {
      status: 'ready',
      loggedIn: true,
      existingCartItemCount: this.config.existingCartItemCount,
    };
  }

  async getDeliveryLocation(): Promise<StoreLocation> {
    await this.wait();
    return {
      label: this.config.locationLabel,
      text: this.config.locationText,
      pinCode: this.config.pinCode,
      matchesTarget: this.config.locationMatches,
      mismatchReason: this.config.locationMatches
        ? undefined
        : `Store is set to ${this.config.pinCode}, not your selected address.`,
    };
  }

  async search(item: RequestedItem): Promise<Listing[]> {
    await this.wait();
    if (this.config.sessionStatus === 'blocked') {
      throw new StoreBlockedError(this.id, 'CAPTCHA detected (simulated)');
    }

    const queryNorm = normalizeText(
      [item.brand, item.variant, item.name].filter(Boolean).join(' '),
    );
    const queryWords = queryNorm.split(' ').filter((w) => w.length > 0);

    const hits: Listing[] = [];
    for (const entry of this.config.catalog) {
      const entryNorm = normalizeText(entry.title);
      const tokenMatch = entry.matchTokens.some((tok) =>
        queryNorm.includes(normalizeText(tok)),
      );
      const wordMatch = queryWords.some(
        (word) => word.length >= 3 && entryNorm.includes(word),
      );
      if (tokenMatch || wordMatch) {
        const listing = buildListingFromFixture(
          this.id,
          entry,
          this.config.feeRules.etaMinutes,
        );
        if (this.hasMembership && listing.membershipPricePaise !== undefined) {
          listing.isMemberActive = true;
        }
        hits.push(listing);
      }
    }

    return hits;
  }

  async getFeeRules(): Promise<FeeRules> {
    await this.wait();
    return this.config.feeRules;
  }

  async verifyCart(lines: CartLine[]): Promise<VerifiedQuote> {
    await this.wait();
    if (this.config.sessionStatus === 'blocked') {
      throw new StoreBlockedError(this.id, 'CAPTCHA detected during cart check');
    }

    const notes: string[] = [];
    const verifiedLines: VerifiedLineQuote[] = lines.map((line) => {
      const drift = this.config.verifyPriceDriftPaise?.[line.listing.productId] ?? 0;
      const adjustedListing: Listing =
        drift !== 0
          ? { ...line.listing, pricePaise: Math.max(0, line.listing.pricePaise + drift) }
          : line.listing;
      const priced = computeLinePrice(adjustedListing, line.quantity);
      if (drift !== 0) {
        notes.push(
          `${line.listing.title} price changed by ${drift > 0 ? '+' : ''}₹${(drift / 100).toFixed(2)} since search.`,
        );
      }
      return {
        itemId: line.itemId,
        productId: line.listing.productId,
        unitPricePaise: priced.unitPricePaise,
        lineTotalPaise: priced.lineTotalPaise,
        available: line.listing.availability === 'available',
        stockLimit: line.listing.stockLimit,
        note: priced.appliedOfferLabel,
      };
    });

    const itemSubtotalPaise = verifiedLines.reduce((sum, l) => sum + l.lineTotalPaise, 0);
    const fees = computeFeeBreakdown(itemSubtotalPaise, this.config.feeRules);
    const totalPaise = itemSubtotalPaise - fees.totalAutoDiscountPaise + fees.totalFeesPaise;

    return {
      storeId: this.id,
      lines: verifiedLines,
      itemSubtotalPaise,
      fees,
      totalPaise,
      etaMinutes: this.config.feeRules.etaMinutes,
      etaLabel: this.config.feeRules.etaLabel,
      existingCartItemCount: this.config.existingCartItemCount,
      notes,
      verifiedAt: Date.now(),
    };
  }

  productUrl(listing: Listing): string {
    if (
      listing.productUrl.startsWith('http://') ||
      listing.productUrl.startsWith('https://')
    ) {
      return listing.productUrl;
    }
    return `${STORE_CATALOG[this.id].baseUrl}/pn/${encodeURIComponent(listing.productId)}`;
  }
}
