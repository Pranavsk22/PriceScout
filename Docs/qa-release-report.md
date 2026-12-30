# PriceScout QA Release Report (v0.3)

Date: 30 December 2026

## Bugs Fixed in This Release

1. **Zepto `"Home"` location false `wrong_address` prompt**
   - Root cause: When Zepto already had `"Home"` mapped to the target PIN (e.g. `600020`), selecting `600020` and clicking `Confirm & Continue` kept the header text as `"Home"`. Our check required `updated !== prevRawLocation`, causing a false mismatch.
   - Fix: Trusted the completed auto-switch (`store-agent.ts`) whenever `autoSet` succeeds and no conflicting PIN appears, reporting `"Home (switched to PIN <PIN>)"` automatically.

2. **BigBasket `Ferrero Rocher Moments Gift Pack 4.3` falsely rejected**
   - Root causes:
     - `cleanBigBasketTitle` did not strip standalone trailing star-rating decimals like `4.3`.
     - `tokenize()` treated `"pieces"`, `"4"`, and `"bar"` as strict required tokens, dropping `Ferrero Rocher Moments Gift Pack` to `3/5 = 0.60 < 0.65` and rejecting it.
   - Fixes:
     - Stripped standalone trailing `[1-5].\d` ratings in `cleanBigBasketTitle`.
     - Added descriptor/count stop words (`pc`, `pcs`, `piece`, `pieces`, `bar`, `multipack`, `combo`, etc.) and plural synonyms (`chocolates`, `rochers`, `piece`, `pieces`) in `matching.ts` so valid pack/naming variants stay `similar` instead of `rejected`, and feed into `computeNearestPackComparison`.

3. **Store search queries polluted by parenthetical counts**
   - Root cause: Selecting `Ferrero Rocher Chocolate Gift Pack (4 pieces)` passed literal `(4 pieces)` to strict store search pages (e.g. Swiggy Instamart, Flipkart).
   - Fix: Added shared `buildCleanSearchQuery(item)` in `src/adapters/shared/dom-helpers.ts` and wired it into all 6 live adapters (`zepto`, `blinkit`, `instamart`, `bigbasket`, `flipkart`, `amazon`).

4. **Previous session fixes verified together**
   - Dedicated single unfocused background window for store tabs (zero tabs added to the main tab bar).
   - `HIDDEN_TAB_STALL` recovery generalized to Zepto, Blinkit, and Swiggy Instamart.
   - Nearest-weight + remainder pack pricing (`1.2 kg` Atta → `1 kg + 200 g` or `1 kg` alone; `36 g` Dairy Milk → `30 g` over `258 g Silk multipack`).
   - One-click batched setup wizard, inline item disambiguation, universal live store autocomplete (Blinkit-first, 10 s timeout, dedicated lookup queue), calm collapsible item rows, and automatic alternate-day / weekly / monthly basket cadence detection.

## Automated Verification Scope

- **Unit, functional, edge-case, security, and stress tests:** Vitest suite covering parsing, disambiguation, typo normalization, nearest-weight math, fee/offer pricing, optimiser vs brute-force oracle, 20-item 6-store stress run (`< 5 s`), XSS/malformed/NaN/zero-width inputs, NFR-08 checkout/pay guard enforcement, and simulated/DOM adapter suites.
- **Static & build verification:** Prettier (`format:check`), strict TypeScript (`tsc --noEmit`), ESLint, production Chrome & Edge MV3 builds, and Playwright manifest/bundle smoke test.

## Manual Live Browser Checklist (Requires Signed-In User Chrome Session)

Because automated tests run offline against fixtures/happy-dom (and never bypass logins or anti-bot walls), complete this 2-minute live check after reloading `extension/chrome/` or `extension/edge/`:

1. **Welcome Setup:** Click **Save & Enable Selected Apps** → verify Chrome asks permission **once** for ticked stores, and refreshing keeps your setup.
2. **Smart List Search:** Type `Cadbury Dairy Milk` → verify live options load cleanly; type `tata salt` → verify instant match with no spinning hang; click **Edit** on a row → verify collapsed/expanded fields & repeat cadence work.
3. **Compare (`Ferrero Rocher Chocolate Gift Pack (4 pieces) · 50 g`):** Confirm zero tabs appear in your main tab bar, Zepto auto-confirms `"Home"` without nagging, BigBasket lists `Ferrero Rocher Moments Gift Pack` (`58 g`, `₹170`) as **Similar** (not Rejected), and Matrix displays Blinkit `₹179 Exact` beside BigBasket `₹170 · 58 g (No 50 g)`.
4. **Swiggy Instamart check:** Confirm you are signed in on `swiggy.com` if Instamart reports login or empty results.
5. **Security spot-check:** Never click checkout inside PriceScout; verify cart reading only stops at the cart bill screen.
