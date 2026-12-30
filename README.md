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

## Quick install (no coding required — Chrome & Edge)

You do **not** need Node.js, `npm install`, or any terminal commands.

### Option 1: Direct extension zip (fastest)

1. Download the pre-built extension zip for your browser:
   - **Google Chrome:** [Download pricescout-chrome.zip](https://github.com/Pranavsk22/PriceScout/raw/main/downloads/pricescout-chrome.zip)
   - **Microsoft Edge:** [Download pricescout-edge.zip](https://github.com/Pranavsk22/PriceScout/raw/main/downloads/pricescout-edge.zip)
2. Right-click the downloaded `.zip` file → **Extract All…** (Windows) or double-click (Mac).
3. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
4. Turn on **Developer mode**.
5. Click **Load unpacked** and select the extracted folder (the folder that contains `manifest.json`).
6. Pin **PriceScout** from the extensions toolbar icon and open it!

### Option 2: GitHub "Download ZIP"

1. Click the green **Code** button on this page → **Download ZIP**, then extract it.
2. Open `chrome://extensions` (or `edge://extensions`) → turn on **Developer mode** → click **Load unpacked**.
3. Select `PriceScout-main/extension/chrome` (for Chrome) or `PriceScout-main/extension/edge` (for Edge).

> **Tip:** See [install-guide.md](Docs/install-guide.md) for first-time setup (entering your PIN code once, enabling live stores, and signing into Swiggy if you want Instamart).

## For developers (build from source)

```bash
npm install
npm run build         # Production build -> .output/chrome-mv3/
npm run build:edge    # Production build -> .output/edge-mv3/
npm run typecheck     # wxt prepare && tsc --noEmit
npm run lint          # ESLint with module-boundary & selector-isolation rules
npm run format:check  # Prettier formatting check
npm run test          # Vitest unit, contract, property, and orchestrator tests
npm run test:coverage # Vitest coverage (enforces >= 90% line coverage on src/core)
npm run test:e2e      # Playwright manifest & permission smoke test
```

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
