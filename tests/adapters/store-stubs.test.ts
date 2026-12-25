import { describe, expect, it } from 'vitest';
import { createAmazonAdapter } from '@/adapters/amazon/adapter';
import { createBigBasketAdapter } from '@/adapters/bigbasket/adapter';
import { createBlinkitAdapter } from '@/adapters/blinkit/adapter';
import { createFlipkartAdapter } from '@/adapters/flipkart/adapter';
import { createInstamartAdapter } from '@/adapters/instamart/adapter';
import { createZeptoAdapter } from '@/adapters/zepto/adapter';
import { runSharedAdapterSuite } from './shared-suite';

runSharedAdapterSuite('Zepto scaffold (link-only)', createZeptoAdapter);
runSharedAdapterSuite('Blinkit scaffold (link-only)', createBlinkitAdapter);
runSharedAdapterSuite('Instamart scaffold (link-only)', createInstamartAdapter);
runSharedAdapterSuite('BigBasket scaffold (link-only)', createBigBasketAdapter);
runSharedAdapterSuite('Amazon scaffold (link-only)', createAmazonAdapter);
runSharedAdapterSuite('Flipkart scaffold (link-only)', createFlipkartAdapter);

describe('Phase 0 safety gate on link-only adapters', () => {
  it('refuses cart writes while in link-only mode', async () => {
    const adapter = createZeptoAdapter();
    await expect(adapter.verifyCart([])).rejects.toThrow(/link-only/i);
  });
});
