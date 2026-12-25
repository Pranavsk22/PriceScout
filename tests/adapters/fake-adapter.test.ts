import { describe, expect, it } from 'vitest';
import { FakeStoreAdapter } from '@/adapters/fake/adapter';
import { parseGroceryLine } from '@/core';
import { runSharedAdapterSuite } from './shared-suite';

runSharedAdapterSuite(
  'FakeStoreAdapter (zepto)',
  () => new FakeStoreAdapter('zepto', { scenario: 'default', targetPinCode: '560001' }),
  { expectListings: true },
);

runSharedAdapterSuite(
  'FakeStoreAdapter (blinkit)',
  () => new FakeStoreAdapter('blinkit', { scenario: 'default', targetPinCode: '560001' }),
  { expectListings: true },
);

describe('FakeStoreAdapter cart verification', () => {
  it('detects price drift between search and cart verification (FR-63)', async () => {
    const adapter = new FakeStoreAdapter('zepto', {
      scenario: 'default',
      targetPinCode: '560001',
    });
    const listings = await adapter.search(parseGroceryLine('Amul Taaza Toned Milk 1L')!);
    const milk1L = listings.find((l) => l.productId === 'zep-amul-taaza-1l')!;
    const quote = await adapter.verifyCart([
      { itemId: 'milk-1', listing: milk1L, quantity: 1 },
    ]);

    expect(quote.existingCartItemCount).toBe(2);
    expect(quote.lines[0]?.unitPricePaise).toBe(milk1L.pricePaise + 400);
    expect(quote.notes.some((n) => n.includes('price changed'))).toBe(true);
  });

  it('activates membership pricing only when membership is enabled (FR-45)', async () => {
    const query = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const nonMember = new FakeStoreAdapter('instamart', { hasMembership: false });
    const member = new FakeStoreAdapter('instamart', { hasMembership: true });

    const nonMemberHit = (await nonMember.search(query))[0]!;
    const memberHit = (await member.search(query))[0]!;

    expect(nonMemberHit.isMemberActive).toBeFalsy();
    expect(memberHit.isMemberActive).toBe(true);
    expect(memberHit.membershipPricePaise).toBeLessThan(memberHit.pricePaise);
  });
});
