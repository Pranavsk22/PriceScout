import type {
  Address,
  SimulationScenario,
  StoreAdapter,
  StoreId,
  StoreIntegrationMode,
} from '@/core';
import type { LiveTabBridge } from '@/platform/store-bridge';
import { createAmazonAdapter } from './amazon/adapter';
import { createBigBasketAdapter } from './bigbasket/adapter';
import { createBlinkitAdapter } from './blinkit/adapter';
import { FakeStoreAdapter } from './fake/adapter';
import { createFlipkartAdapter } from './flipkart/adapter';
import { createInstamartAdapter } from './instamart/adapter';
import { createLinkOnlyStoreAdapter } from './shared/linkOnlyAdapter';
import { createZeptoAdapter } from './zepto/adapter';

export interface AdapterFactoryOptions {
  simulationMode: boolean;
  simulationScenario?: SimulationScenario;
  targetPinCode?: string;
  targetAddress?: Address;
  simulationLatencyMs?: number;
  hasMembership?: boolean;
  storeMode?: StoreIntegrationMode;
  liveBridge?: LiveTabBridge;
}

const LINK_ONLY_ADAPTER_FACTORIES: Readonly<Record<StoreId, () => StoreAdapter>> = {
  zepto: () => createLinkOnlyStoreAdapter('zepto'),
  blinkit: () => createLinkOnlyStoreAdapter('blinkit'),
  instamart: createInstamartAdapter,
  bigbasket: createBigBasketAdapter,
  amazon: createAmazonAdapter,
  flipkart: createFlipkartAdapter,
};

/**
 * Central adapter registry (SRS §4.5, NFR-14).
 * All 6 stores support opt-in live adapters when explicitly set to 'live' mode with
 * a `LiveTabBridge` and host permission granted; otherwise they stay safely link-only.
 */
export function resolveStoreAdapter(
  storeId: StoreId,
  options: AdapterFactoryOptions,
): StoreAdapter {
  if (options.simulationMode) {
    return new FakeStoreAdapter(storeId, {
      scenario: options.simulationScenario ?? 'default',
      targetPinCode: options.targetPinCode ?? '560001',
      latencyMs: options.simulationLatencyMs ?? 120,
      hasMembership: options.hasMembership ?? false,
    });
  }

  if (options.storeMode === 'live' && options.liveBridge && options.targetAddress) {
    const liveOpts = {
      bridge: options.liveBridge,
      targetAddress: options.targetAddress,
    };
    switch (storeId) {
      case 'zepto':
        return createZeptoAdapter(liveOpts);
      case 'blinkit':
        return createBlinkitAdapter(liveOpts);
      case 'instamart':
        return createInstamartAdapter(liveOpts);
      case 'bigbasket':
        return createBigBasketAdapter(liveOpts);
      case 'amazon':
        return createAmazonAdapter(liveOpts);
      case 'flipkart':
        return createFlipkartAdapter(liveOpts);
    }
  }

  return LINK_ONLY_ADAPTER_FACTORIES[storeId]();
}
