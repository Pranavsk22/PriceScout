# PriceScout — Adapter Repair Guide

Store websites change their DOM markup without notice. PriceScout isolates every store's DOM selectors in `src/adapters/<storeId>/selectors.ts` (enforced by ESLint, NFR-13) and fails closed instead of guessing prices or ETAs.

## 1. Diagnose from Local Diagnostics Log

Open **Options → Local Diagnostics Log**. Entries include zero personal data and pinpoint the exact stage that failed:

- `explicit=0, cards=0, addBtns=0` — Card selector moved, or the page stalled/showed a skeleton screen.
  - Check `ready=`, `vis=`, and `bodyLen=` in the same log line. If `vis=hidden` and `bodyLen=0`, the store's SPA pauses hydration when inactive (already handled via `withWokenTab` in `src/platform/live-tab-bridge.ts`).
- `cards>0, title=0` — Title element moved or an ad image `alt` polluted card text.
- `cards>0, price=0` — Selling price/MRP markup changed (e.g. split currency spans like `<span>₹</span><span>21</span>` or a new discount badge format).
- `Store is set to PIN XXXXXX, not YYYYYY` — The store header selector worked; switch your saved address in the store itself.

## 2. Inspect the live page

1. Open the failing store's search URL in Chrome/Edge DevTools (`F12`).
2. Check:
   - Card container (`a[href*=...]`, `div[role="button"][id]`, `data-testid`, `data-asin`, etc.)
   - Price node vs struck-through MRP node vs promo/discount badge (`₹X OFF`, `Save ₹X`, `% OFF`, `Z-Coins`)
   - Pack size text and `ADD` / quantity stepper / `Sold out` label
   - Header location button & ETA badge (or card-level ETA if the search header omits it)
   - Cart badge & cart bill labels (`Item Total`, `Delivery fee`, `Handling fee`, `To Pay`)

## 3. Update only that store's folder

- **Selectors:** `src/adapters/<storeId>/selectors.ts` (ONLY place allowed for CSS selectors)
- **Parsing / promo stripping / dedup:** `src/adapters/<storeId>/parser.ts`
- **Query phrase order / URL:** `src/adapters/<storeId>/adapter.ts`

Never import a sibling adapter or `@/platform/*` from inside `src/adapters/<storeId>/`.

## 4. Add a regression test & verify

1. Add the sanitized HTML/card snapshot (strip any names, emails, street addresses, or flat numbers!) to `tests/adapters/store-agent-dom.test.ts` or `tests/adapters/phase4-adapters.test.ts`.
2. Run:

```bash
npm run format:check
npm run typecheck
npm run lint
npm run test:coverage
npm run build
npm run build:edge
npm run test:e2e
```

3. Reload the extension in `chrome://extensions` (or `edge://extensions`) and re-run a 1–6 item comparison.

## Store-specific notes

- **Zepto (`zepto`):** `www.zeptonow.com` redirects to `www.zepto.com`. Splits `₹` and digits inside `span.cptQT7` / `span.cx3iWL`, puts contiguous `₹1` + `OFF` badges in the same price row, fires 150–300+ Partytown requests on full reload, and freezes cold `/search` loads at `bodyLen=0` when inactive.
- **Blinkit (`blinkit`):** Search cards are `div[role="button"][id]` with numeric `prid`s (no `<a>` wrapper). Search headers omit ETA; `11 MINS` appears inside each card. Phrase order `"Maggi masala Noodles"` ranks better than `"Maggi Noodles masala"`.
- **Swiggy Instamart (`instamart`):** Phase 4 beta — verify live `data-testid` card selectors, cart drawer labels, and location modal at your PIN code.
- **BigBasket (`bigbasket`):** Phase 4 beta — watch closely for WAF/CAPTCHA blocks; stop immediately and switch to `Link only` if challenged.
- **Amazon.in Fresh (`amazon`):** Phase 4 beta — check `#GLUXZipUpdateInput` guest PIN updates and `i=nowstore` coverage at your PIN code.
- **Flipkart Grocery (`flipkart`):** Phase 4 beta — targets desktop `marketplace=GROCERY`. Flipkart Minutes is mobile-first and may be unavailable on desktop.
