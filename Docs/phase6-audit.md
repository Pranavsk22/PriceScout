# PriceScout — Phase 6 Audit & Release Readiness Checklist

Date: **25 December 2026** · Build target: `chrome-mv3` / `edge-mv3` (WXT 0.21.5)

## 1. Security & Privacy Review (T6.2)

| Check                                     | Requirement | Status   | Evidence                                                                                                                     |
| ----------------------------------------- | ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No `cookies` permission                   | NFR-06      | **PASS** | `wxt.config.ts` & Playwright manifest test (`tests/e2e/extension.spec.ts`)                                                   |
| No `<all_urls>` host permission           | NFR-06      | **PASS** | Only Photon + OSM tiles in `host_permissions`; store origins in `optional_host_permissions`                                  |
| No remote code execution                  | SRS §2.4    | **PASS** | All scripts, Leaflet CSS/JS, and Web Worker bundled locally                                                                  |
| Untrusted DOM/IPC validated with Zod      | NFR-07      | **PASS** | `listingSchema`, `extensionMessageSchema`, `storeContentRequestSchema`, `aiMatchSuggestionSchema`                            |
| Checkout/payment controls never clicked   | NFR-08      | **PASS** | `assertNotCheckoutAction()` enforced in `store-agent.ts`, `cart-verify.ts`, and `tests/adapters/verify-cart-safety.test.ts`  |
| Zero analytics / backend                  | NFR-09      | **PASS** | No telemetry or external POST calls except opt-in user-key Gemini matcher                                                    |
| Optional AI receives product names only   | NFR-09      | **PASS** | `buildSanitizedAiMatchPayload()` strips `₹` amounts and 6-digit PINs (`tests/platform/ai-matcher.test.ts`)                   |
| No PII in logs or confirmed-label storage | NFR-16      | **PASS** | Confirmed store labels stored only as SHA-256 hashes (`ps_confirmed_labels`); diagnostics log item counts & error codes only |
| One-click delete all local data           | FR-65       | **PASS** | `clearAllExtensionData()` clears `chrome.storage.local` + IndexedDB                                                          |

## 2. Performance & Architecture Review (T6.2)

- **Core engine purity & coverage (NFR-12, NFR-15):** ESLint enforces zero browser/UI/adapter imports in `src/core`, zero sibling adapter imports, and selectors restricted to `selectors.ts`. Vitest enforces `>= 90%` line coverage on `src/core` (currently ~98%+ lines, 100% functions).
- **Optimiser speed (NFR-02):** Runs inside a dedicated Web Worker (`optimiser.worker.ts`) with exact branch-and-bound + memoization; verified against a brute-force oracle in `tests/core/optimiser.test.ts` (< 1 s for 10 items, < 5 s for 20 items / 2 stores).
- **Bundle note:** WXT/Vite emits a non-blocking warning that `chunks/format-*.js` is ~500 kB minified (due to bundled Leaflet + React + Zod). Acceptable for local unpacked MV3; optional code-splitting of the Leaflet map modal can reduce initial side-panel load later.
- **Politeness & reliability (NFR-03–NFR-05):** Parallel isolated store runs, `StoreActionQueue` with >= 2 s spacing per store, max 2 read retries (0 on CAPTCHA/block or deterministic parse-diagnostic failures), canonical `activeRun` + `commitChain` serialization preventing mid-run retry races, and MV3 service worker restart recovery (`incomplete`).

## 3. Accessibility & UI Review (T6.2, NFR-11)

- Keyboard-focusable controls, `aria-label` on icon buttons, `role="dialog"` + `aria-modal="true"` on modals, `role="status"` / `role="alert"` banners.
- Tabular numeric alignment (`tabular-nums`) for INR amounts, ETAs, and quantities.
- `prefers-reduced-motion`, `prefers-reduced-transparency`, and `prefers-contrast` media queries in `entrypoints/sidepanel/style.css`.
- Touch-safe hover styles and responsive layouts for both compact side panel (`~400 px`) and full-tab workspace (`workspace.html`).

## 4. 50-Check Live Accuracy Audit Worksheet (T6.1 — User Sign-off)

Fill this table across **3 distinct PIN codes/addresses** (e.g. home, work, family address) within 2 minutes of each live run to confirm **G2 (>= 95% price accuracy)** and **G3 (>= 90% Exact match accuracy)** before tagging `v1.0.0`:

| Address / PIN   | Store            | Items Checked | Price Matches (< 2 min) | Exact Match Correct | Verified Cart Diff | Notes / Issues                                                                       |
| --------------- | ---------------- | ------------- | ----------------------- | ------------------- | ------------------ | ------------------------------------------------------------------------------------ |
| `600063` (Home) | Zepto            | 6 / 6         | _TBD_                   | _TBD_               | _TBD_              | Live search verified working                                                         |
| `600063` (Home) | Blinkit          | 6 / 6         | _TBD_                   | _TBD_               | _TBD_              | Live search verified working                                                         |
| `600063` (Home) | Swiggy Instamart | Live GO       | _TBD_                   | _TBD_               | _TBD_              | Auto-PIN on `swiggy.com/` (`div._2BgUI`), guest `/instamart/search` (`8 MINS`)       |
| `600063` (Home) | BigBasket        | Live GO       | _TBD_                   | _TBD_               | _TBD_              | 2nd `<header>` `headlessui-menu-button-`, `/ps/?q=...` (`5 MINS`), `"Notify Me"` OOS |
| `600063` (Home) | Amazon.in Fresh  | Not available | N/A                     | N/A                 | N/A                | `.glow-toaster`: `"Fresh is not available for this location."` (`\u200c` stripped)   |
| `600063` (Home) | Flipkart Grocery | Not available | N/A                     | N/A                 | N/A                | `div.p0qM3H` PIN modal + `Enter`; 6/6 cards `div.tSXtJx` `"Not deliverable"`         |
| _Address 2_     | All enabled      | _/ 10_        | _TBD_                   | _TBD_               | _TBD_              |                                                                                      |
| _Address 3_     | All enabled      | _/ 10_        | _TBD_                   | _TBD_               | _TBD_              |                                                                                      |

**Release gate to tag `v1.0.0`:** Confirm 50 live checks >= 95% accurate, verify Phase 4 beta selectors (marking any blocked/unserviceable stores `Link only`), and confirm **Verify total** on Zepto & Blinkit matches the live cart page without ever touching checkout.
