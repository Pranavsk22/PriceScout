# PriceScout

Local-first MV3 browser extension for comparing Indian grocery prices (INR), multi-buy offers, automatic cart discounts, fees, and delivery times across **Zepto, Blinkit, Swiggy Instamart, BigBasket, Amazon.in, and Flipkart**.

> **Status:** Phases 0–6 implemented! **Zepto** and **Blinkit** live comparison is verified working; **Swiggy Instamart, BigBasket, Amazon.in Fresh, and Flipkart Grocery** are wired as opt-in `Live (Phase 4 beta)` / `Link only` adapters; Phase 5 **Verify total** (safe add-to-cart + bill reading), history clear, and optional name-only Gemini AI matching are implemented; Phase 6 guides & audit docs are ready. See [phase6-audit.md](Docs/phase6-audit.md) for the final 50-check live sign-off before tagging `v1.0.0`.

## Key principles

- **No backend, no accounts, no analytics.** All data stays in `chrome.storage.local` and IndexedDB.
- **Minimal permissions.** No `cookies` permission, no `<all_urls>`. Optional host permissions are requested per store only after explicit opt-in and risk acknowledgement.
- **Never orders or pays.** Cart verification refuses to interact with checkout/payment controls (`src/adapters/shared/guards.ts`).
- **Strict architecture.** `src/core` is pure TypeScript with zero browser/UI/adapter imports. Store adapters never import sibling adapters, and DOM selectors live only in `selectors.ts` (enforced by ESLint).

## Architecture

```
entrypoints/      Thin WXT entry points (background, sidepanel, options)
src/
  core/           Pure TS: models, money (paise), units, parser, matching, pricing, optimiser, Zod schemas
  adapters/       Shared guards, fake fixture adapter, registry, and 6 link-only store scaffolds
  background/     MV3 run orchestrator with recoverable run state & typed message handler
  content/        Phase 2 content script entry contract
  platform/       Wrappers for storage (chrome.storage.local + IndexedDB), messaging, tabs, permissions, Photon geocoder
  ui/             React + Tailwind CSS v4 side panel, options page, Leaflet map pin modal, optimiser worker
tests/            Vitest unit/property/adapter/orchestrator tests + Playwright build smoke test
```

## Scripts

```bash
npm run dev           # Start WXT dev mode (Chrome)
npm run dev:edge      # Start WXT dev mode (Edge)
npm run build         # Production build -> .output/chrome-mv3/
npm run build:edge    # Production build -> .output/edge-mv3/
npm run typecheck     # wxt prepare && tsc --noEmit
npm run lint          # ESLint with module-boundary & selector-isolation rules
npm run format:check  # Prettier formatting check
npm run test          # Vitest unit, contract, property, and orchestrator tests
npm run test:coverage # Vitest coverage (enforces >= 90% line coverage on src/core)
npm run test:e2e      # Playwright manifest & permission smoke test
```

## Install in developer mode (Chrome / Edge)

1. Run `npm install && npm run build`.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select `.output/chrome-mv3`.
5. Click the **PriceScout** toolbar icon to open the side panel.

## Try Phase 1 Simulation Mode

Simulation Mode is enabled by default so you can exercise the entire end-to-end flow immediately without touching live store accounts:

1. Add a delivery address in the side panel and confirm the pin on the OpenStreetMap map.
2. Pick **Grocery basket**, **SRS Case A** (All Blinkit wins at ₹380), **SRS Case B** (split wins at ₹390, saving ₹60), or **Edge cases** (login needed, CAPTCHA block, wrong address).
3. Click **Compare**, inspect **Match**, **Plans** (Best / Cheapest / Fastest + **Verify total**), and **Matrix**.
4. Open **Options** to manage stores, addresses, defaults (`maxStores`, price tolerance), saved lists, history, diagnostics log, or delete all local data.

## Docs

- [PriceScout_SRS.md](Docs/PriceScout_SRS.md)
- [phase0-feasibility.md](Docs/phase0-feasibility.md)
- [install-guide.md](Docs/install-guide.md)
- [adapter-repair-guide.md](Docs/adapter-repair-guide.md)
- [phase6-audit.md](Docs/phase6-audit.md)
