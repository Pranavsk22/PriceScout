# SRS: PriceScout, a Price and Delivery Comparison Agent

Draft v0.3 · 30 December 2026 · Browser extension · “PriceScout” is a working name

## 0. Decisions

### 0.1 Confirmed

| # | Decision |
| --- | --- |
| D1 | The product is a browser extension |
| D2 | No ordering and no payment |
| D3 | India only, prices in INR |
| D4 | Groceries first |
| D5 | You log in to each store yourself |
| D6 | One development language (TypeScript in this draft), with readable, scalable, maintainable code |

### 0.2 Proposed, please confirm

| # | Proposal | Why |
| --- | --- | --- |
| P1 | Desktop Chrome and Edge first | Chrome on phones does not run extensions |
| P2 | Pre-built ZIPs for no-code users, installed as unpacked extension (no `npm` or terminal needed) | Anyone can download, extract, and load PriceScout in minutes |
| P3 | “Verify total” may add the winning items to your carts, only when you click it | Some fees and offers are only visible in the cart |
| P4 | By default, split across at most 2 apps | Each extra order means another delivery to receive |
| P5 | “Best plan” = the fastest plan costing at most INR 20 more than the cheapest | Turns “cheapest and quickest” into a clear rule |

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification defines what the PriceScout extension must do, how well, how it is built in phases, and how we decide it is finished.

### 1.2 Problem statement

Grocery prices, offers, fees and delivery times differ between apps and change often. One app may be cheapest for some items and expensive for others. Finding the best combination by hand means searching every item on every app, adding each app’s fees and comparing arrival times.

### 1.3 Product vision

Enter a grocery list and a delivery address, click Compare, and learn **which apps to order which items from, what it costs in total, and when everything arrives**.

### 1.4 Goals and success measures

| ID | Goal | Measure for v1 |
| --- | --- | --- |
| G1 | Save time | 5 items compared within 90 seconds, 10 within 3 minutes |
| G2 | Accurate prices | At least 95% match the store page when checked within 2 minutes |
| G3 | Like with like | At least 90% of Exact matches correct on a 100-query test set |
| G4 | Honest results | No guessed prices or delivery times |
| G5 | Cover the stores | All 6 show a result or a clear reason |
| G6 | Right combination | The optimiser finds the lowest-cost plan for the data collected, checked against brute force |

### 1.5 Definitions

| Term | Meaning |
| --- | --- |
| Store | Zepto, BigBasket, Amazon.in, Blinkit, Swiggy Instamart or Flipkart |
| Adapter | The code that knows how to use one store’s website |
| Content script | Extension code that runs inside a store’s web page |
| Service worker | The extension’s background code that coordinates a comparison |
| Listing | One product offer on one store |
| Plan | Which items to buy from which store |
| Landed cost | Items plus fees, minus discounts applied automatically |
| ETA | Delivery time quoted by the store |

## 2. Scope

### 2.1 In scope (v1)

- A browser extension with a side panel and a spacious full-tab workspace.
- Pre-built Chrome and Edge ZIP packages so no-code users never need developer tools.
- A calm, one-time Welcome Setup wizard (area/PIN once, all ticked stores enabled in one single permission prompt, preferences preserved across refreshes and clearing website cache/cookies).
- Saved delivery locations with live area autocomplete (no door/flat number required).
- An intelligent **Smart Grocery List** (1 to 20 items) with:
  - Instant as-you-type autocomplete and typo/voice-to-text correction (e.g. `odoma` → `Odomos`).
  - Live store catalog search for **any** product listed on supported stores (with a fast timeout so it never hangs).
  - Inline exact-item clarification while drafting (e.g. `500 ml Pouch` vs `1 L Tetra Pack`, `100 ml Spray` vs `100 g Cream`).
  - Automatic buying-frequency suggestions and basket cadence detection (**alternate-day**, **weekly**, **every 2 weeks**, or **monthly** shop).
- Live checks of the six stores’ websites for serviceability, stock, price, offers, fees and ETA.
- Product offers, multi-buy offers and automatic cart discounts.
- The cheapest plan, the fastest plan and the best plan, including split orders.
- Links to the products, and an optional cart fill to verify totals.
- Saved lists, remembered product choices and local history.

### 2.2 Out of scope (v1)

- Placing orders, payment, order tracking and refunds.
- Mobile apps and mobile browsers.
- A backend server or user accounts of our own.
- Publishing on the Chrome Web Store.
- Bypassing CAPTCHAs, bot detection or login walls.
- Background price tracking and alerts.
- Adding coupons, bank or wallet offers into totals.
- Electronics, fashion and restaurant food.

### 2.3 Assumptions

- You have accounts on the stores you enable, with your delivery address saved in each.
- Each store offers a usable desktop website for groceries. Phase 0 must confirm this, especially for Flipkart Minutes and Amazon’s quick delivery.
- `instamart.in` refers to Swiggy Instamart.

### 2.4 Constraints

- Store websites change without notice.
- Price, stock and ETA depend on address, time and account.
- Website prices and offers may differ from the phone app.
- The browser can stop an extension’s service worker when idle, so run progress must be saved.
- Extensions cannot load code from remote servers.

## 3. Store access and feasibility

The extension reads each store’s website in your own browser, using your own login. This works the same way for all six stores, but **it is not permission from the store**. Nothing below has been tested with a signed-in account.

| Store | What needs checking in Phase 0 |
| --- | --- |
| Zepto | Website search and cart from a content script. An official [agent interface](https://github.com/zeptonow/mcp) exists as a later option |
| Blinkit | Website search and cart. Blinkit publishes [guidance for page tools](https://blinkit.com/llms.txt) that may be more stable than reading the page |
| Swiggy Instamart | Website search and cart. The [official agent interface](https://mcp.swiggy.com/builders/docs/start/developer/) needs approval beyond local development |
| BigBasket | Whether it blocks automated reading; [one open-source project reports](https://github.com/guptakeshavp/groceryapp) that it blocks automated browsers |
| Amazon.in | Which grocery service covers your address on the website, and how its terms treat extensions |
| Flipkart | Whether Flipkart Minutes works on the desktop website at your address |

### 3.1 Rules the extension follows

- It acts only when you click, and never browses in the background on a schedule.
- It makes one request at a time per store, with pauses.
- It stops at any CAPTCHA, block or login prompt and tells you.
- Each store is off until you enable it and accept that automation may breach its terms and could affect your account.
- Where a store’s terms clearly forbid it, the store becomes link only: the extension opens its search page and you read the price.
- Sharing or publishing the extension requires a fresh legal review and probably written permission.

### 3.2 Similar tools

Comparison extensions already exist, such as [Caromeal’s companion](https://chromewebstore.google.com/detail/caromeal-%E2%80%94-quick-commerce/jokjflefepmoknfjadnanldckibachmi) and [QuickCart](https://socket.dev/chrome/package/nigmohokpaenofoilgfjejohjlpolhdp). Try them in Phase 0. This project concentrates on fee-aware split baskets, verified totals and your own control of data.

## 4. Proposed solution

### 4.1 Overview

There is no server. The side panel takes your list and address. The service worker opens the enabled stores in a separate background window, and each content script searches and reads results. Pure TypeScript modules match products, calculate costs and pick the plan.

### 4.2 Architecture

```
Side panel (React)  <----messages---->  Service worker (orchestrator)
  address, list, results                   |          |
        |                                  |          +-- browser storage
  Optimiser (web worker)                   |
                                   Store tabs, one per store
                                   content script + adapter

core: models, matching, pricing, optimiser (no browser code)
```

### 4.3 Technology

| Area | Choice |
| --- | --- |
| Language | TypeScript in strict mode, everywhere |
| Extension format | Manifest V3 |
| Build tool | WXT (Vite based) |
| Interface | React and Tailwind CSS in a side panel, plus an options page |
| Map | Leaflet bundled with the extension, OpenStreetMap tiles |
| Address search | A geocoder that permits type-ahead, such as Photon |
| Validation | Zod for all data read from pages and messages |
| Storage | `chrome.storage.local` and IndexedDB |
| Testing | Vitest; Playwright with saved store pages |

### 4.4 Code organisation

```
src/
  core/          domain models, matching, pricing, optimiser
  adapters/
    zepto/       adapter.ts, selectors.ts, parser.ts, fixtures/
    blinkit/     same layout for every store
  background/    run orchestration and recovery
  content/       content script entry points
  ui/            side panel and options
  platform/      wrappers for tabs, storage and messaging
tests/
```

The one rule that keeps this maintainable: `core` imports nothing from the other folders. Adapters depend on `core`, never on each other.

### 4.5 Adapter contract

```ts
interface StoreAdapter {
  readonly id: StoreId;
  getSession(): Promise<SessionState>;
  getDeliveryLocation(): Promise<StoreLocation>;
  search(item: RequestedItem): Promise<Listing[]>;
  getFeeRules(): Promise<FeeRules>;
  verifyCart(lines: CartLine[]): Promise<VerifiedQuote>;
  productUrl(listing: Listing): string;
}
```

Adding a store means writing one adapter folder and registering it.

### 4.6 Core data model

| Entity | Key fields |
| --- | --- |
| Address | label, text, PIN code, latitude, longitude |
| RequestedItem | name, brand, variant, pack size, unit, quantity, flexibility settings |
| Listing | store, product id, title, brand, pack size, MRP, price, offers, stock, URL |
| ProductChoice | your confirmed product per item per store, reused next time |
| FeeRules | delivery, handling, small-cart and surge fees, free-delivery threshold, cart discounts |
| Plan | item lines per store, fees, total, arrival time, estimated or verified |
| Run | address, items, status per store and item, timestamps |

### 4.7 Role of AI

v1 works without an AI model: rules parse the list and match products, and you confirm unclear matches once. You may optionally add your own LLM API key to improve matching. The model never supplies prices, fees or totals.

## 5. Users and use cases

### 5.1 Primary user

An everyday household shopper in India — **including older adults (60+) and non-technical, no-code users** — who buys groceries across several apps and wants clear, calm guidance on the lowest total and fastest delivery without digging through technical settings or checking every website by hand.

### 5.2 User stories

| ID | As a shopper, I want to... | So that... |
| --- | --- | --- |
| US1 | paste my whole grocery list | I don’t search item by item |
| US2 | give my address once | every store is checked for the right place |
| US3 | be told which items to buy where | I pay the least overall |
| US4 | know which option arrives soonest | I can choose speed when it matters |
| US5 | see offers and fees counted | a low item price doesn’t mislead me |
| US6 | have my product choices remembered | the next comparison is faster |
| US7 | get the winning items into carts | I only have to check out |

### 5.3 Main flow

1. Download the ready-to-use ZIP for Chrome or Edge, unzip it, and load it once (no coding or terminal commands).
2. Complete the **one-time Welcome Setup**: pick your area/PIN code and click **Save & Enable Selected Apps** (one single browser permission prompt for all ticked apps). Your choices stay saved even after browser refreshes or clearing website cache.
3. Build your **Smart Grocery List**: type any item name (instant suggestions for everyday staples, plus fast live store options for any item such as chocolates, snacks, or home care), or paste a list. If an item could mean more than one pack or format (like Pouch vs Tetra Pack), tap the exact option right away.
4. Click **Compare**. The status bar shows which kind of shop you are running (**alternate-day**, **weekly**, **fortnightly**, or **monthly**) alongside each store’s progress.
5. Read the **Best**, **Cheapest**, and **Fastest** plans in plain INR totals.
6. Optionally click **Verify total** to check real cart bills, then order directly on the store yourself.

**Alternate flows:** login needed (sign in, then retry that store); store set to another address (auto-switched to your PIN where supported, or confirm once); item unavailable everywhere (shown as not covered, with reasons); live search slow (stops cleanly after 10 seconds with a **Search again** button instead of spinning forever).

## 6. Feature summary

Priority: M = must, S = should, C = could.

| ID | Feature | Priority |
| --- | --- | --- |
| F1 | Address entry with map pin | M |
| F2 | Grocery list entry and saved lists | M |
| F3 | Store enable and login status | M |
| F4 | Automated search across stores with progress | M |
| F5 | Product matching with remembered choices | M |
| F6 | Offer and fee aware pricing | M |
| F7 | Basket optimiser with split orders | M |
| F8 | Cheapest, fastest and best plans | M |
| F9 | Product links | M |
| F10 | Cart fill to verify totals | S |
| F11 | History and price age | S |
| F12 | Optional AI-assisted matching | C |

## 7. Functional requirements

### 7.1 Address

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-01 | Enter an address by typing or PIN code and confirm it with a map pin | M |
| FR-02 | Save, label, edit and delete addresses | M |
| FR-03 | Before searching a store, read the delivery location it is currently using and compare it with the chosen address | M |
| FR-04 | If they differ, select the matching saved address on the store, or ask you to. Never add or edit a store address | M |
| FR-05 | Show the address each store actually used. Never compare results from a different delivery area | M |

### 7.2 Smart Grocery List

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-10 | Accept 1 to 20 items via the smart search box, suggested staples, or collapsible bulk paste | M |
| FR-11 | Parse each line into name, brand, variant, pack size, unit, pack format and quantity, all editable inside an expandable **Edit** drawer to keep each row calm and uncluttered | M |
| FR-12 | Per item, choose whether other brands or pack sizes are acceptable (both off by default) | M |
| FR-13 | Save lists and reuse them locally | S |
| FR-14 | Offer instant local autocomplete plus voice-to-text / spelling correction (e.g. `odoma` → `Odomos`, `hudson` → `Hatsun`), without misclassifying items such as `Cadbury Dairy Milk` as plain milk | M |
| FR-15 | Search live store catalogs (preferring the fastest enabled store with a 10 s timeout and 2-minute cache) for items not in the local catalog, and allow manual **Search live** for any item | M |
| FR-16 | Detect ambiguous items while drafting (missing size, Pouch vs Tetra Pack, Spray vs Cream) and present crisp one-tap options that lock the exact item before comparing | M |
| FR-17 | Learn buying patterns locally (quantity and repeat interval) and automatically identify whether the current basket is an **alternate-day**, **weekly**, **every 2 weeks**, **monthly**, or **mixed** shop in the list header and status bar | S |

### 7.3 Stores & One-Time Setup

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-20 | Guide first-time users with a plain-English 2-step Welcome Setup that enables all ticked stores in **one** batched permission request; keep individual opt-in toggles in Options. Preferences persist in `chrome.storage.local` + IndexedDB even across browser restarts or clearing website cache/cookies | M |
| FR-21 | Show each store as ready, login needed, wrong address, link only or failed | M |
| FR-22 | Login happens on the store’s own page. The extension never asks for or reads passwords, OTPs or cookies | M |

### 7.4 Search and matching

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-30 | Search enabled stores in parallel in a separate window, without taking over your active tab | M |
| FR-31 | Show live progress per store and allow cancel and per-store retry | M |
| FR-32 | Close only the tabs the extension opened | M |
| FR-33 | Resume or cleanly fail a run if the service worker restarts | M |
| FR-34 | Mark every item at every store as Available, Not serviceable, Out of stock, Not found or Could not check | M |
| FR-35 | Show only orderable offers in plans; list the rest with reasons | M |
| FR-36 | Label candidates Exact, Similar (with the difference) or Rejected | M |
| FR-37 | Remember your confirmed product per store and reuse it | M |
| FR-38 | Show unit price per 100 g, 100 ml or piece | M |

### 7.5 Offers, fees and delivery

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-40 | Read MRP and selling price | M |
| FR-41 | Apply multi-buy offers such as buy 2 get 1 at the correct quantities | M |
| FR-42 | Apply automatic cart discounts and free-delivery thresholds per store | M |
| FR-43 | Include delivery, handling, platform, small-cart and surge fees | M |
| FR-44 | Show coupon and bank offers as notes, never subtracted from totals | S |
| FR-45 | Use membership prices only when your account shows them | M |
| FR-46 | Read the ETA for each store; show unknown rather than guessing | M |
| FR-47 | Mark every total Estimated or Verified | M |

### 7.6 Plans and results

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-50 | Compute the cheapest plan across all allowed store combinations, fees and offers included | M |
| FR-51 | Compute the fastest plan that covers the list | M |
| FR-52 | Compute the best plan using the rule in section 8.3 | M |
| FR-53 | Show the best single store and the saving or loss from splitting | M |
| FR-54 | For each plan show items per store, subtotal, fees, total and arrival per order | M |
| FR-55 | If no plan covers everything, show the largest coverage and name the missing items | M |
| FR-56 | Let you change the maximum number of stores (1 to 3), exclude a store or swap a product, and recalculate without searching again | M |

### 7.7 Verify, history and data

| ID | Requirement | Pri |
| --- | --- | --- |
| FR-60 | Open any chosen product on its store | M |
| FR-61 | On your click, add a plan’s items to those stores’ carts and read the real bill. Never click checkout or pay | S |
| FR-62 | If a cart already has items, ask before continuing and explain that they affect fees | S |
| FR-63 | If the verified total changes the winner, say so and show the new plan | S |
| FR-64 | Keep history locally, show the age of results and mark them stale after 10 minutes | S |
| FR-65 | Delete all extension data with one confirmed action | M |

## 8. Choosing the combination

### 8.1 Why picking the cheapest item on each app is not enough

Illustrative figures: each app charges INR 10 handling, plus INR 30 delivery on orders under INR 199.

| Case | Items 1-3: Zepto / Blinkit | Items 4-5: Zepto / Blinkit | All Zepto | All Blinkit | Split (1-3 Zepto, 4-5 Blinkit) | Winner |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 / 230 | 180 / 140 | 390 | 380 | 390 | All Blinkit |
| B | 200 / 300 | 260 / 140 | 470 | 450 | 390 | Split |

In both cases each group is cheaper on a different app, but splitting wins only in case B. The optimiser must therefore price whole carts.

### 8.2 Calculation

```
order total = item prices after item and multi-buy offers
            - automatic cart discount
            + delivery + handling + platform + small-cart + surge fees
plan total  = sum of order totals
plan arrival = the latest arrival among its orders
```

Money is stored as whole paise.

### 8.3 Plan selection

- **Cheapest:** lowest plan total; ties go to the earlier arrival.
- **Fastest:** earliest arrival covering all items; ties go to the lower total.
- **Best:** among plans within INR 20 of the cheapest (adjustable), the earliest arrival.
- Plans with an unknown ETA cannot be Fastest or Best, but can be Cheapest.
- Fees are calculated on each order’s own subtotal.

### 8.4 Algorithm

1. For each item and store, keep the acceptable listings.
2. Try every combination of up to N stores (default 2).
3. Within each combination, try every assignment of items and price each resulting cart.
4. Keep the cheapest, fastest and best plans.

With 6 stores, 2-store plans for 10 items need about 15,000 assignments, which is trivial. Up to 20 items are allowed with 2 stores, and up to 12 with 3. The search runs in a web worker so the screen stays responsive.

## 9. Interface requirements

Design principle: **calm, elderly-friendly, and plain English** — no jargon (avoid “MV3”, “Phase 4”, “host permission”, or “simulation fixtures”), readable typography, clear contrast, and progressive disclosure so users only see advanced controls when they tap **Edit**.

| Screen | Contents |
| --- | --- |
| Welcome Setup | 2 calm steps (area/PIN + pre-ticked apps) with one primary button and zero technical jargon |
| Smart List | Saved area pills, instant + live search box, up to 4 frequency suggestions, calm 1-row item cards (`− / +` qty, **Edit**, remove), basket cadence badge, and Compare button |
| Status | Concise run summary showing PIN, item count, and **alternate-day / weekly / monthly** cadence; clean store cards showing **Retry** only when actionable |
| Confirm matches | Candidate products with image, size, pack format, and price |
| Results | Best, Cheapest and Fastest cards; items grouped by store; totals, fees, arrival; Verify total |
| Item table | Every item against every store, including reasons for gaps |
| Options | One-click enable-all button, store toggles, saved addresses, defaults, optional AI key, delete data |

Example result line: **Order 1-3 from Zepto and 4-5 from Blinkit. Total INR 390 (estimated), saving INR 60 over the best single app.**

## 10. Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-01 | Speed | Meets goal G1 on a normal home connection |
| NFR-02 | Speed | Optimiser takes under 1 s for 10 items and under 5 s for 20 |
| NFR-03 | Reliability | One store failing never stops the others |
| NFR-04 | Reliability | At most 2 retries for reads; none after a block or CAPTCHA |
| NFR-05 | Politeness | One action at a time per store, at least 2 s apart; results cached 10 minutes |
| NFR-06 | Security | Site permissions limited to the stores, map and address services; no cookie permission |
| NFR-07 | Security | All page data is validated and treated as untrusted; store text is never run as code or instructions |
| NFR-08 | Security | Checkout and payment controls are never clicked, and tests enforce this |
| NFR-09 | Privacy | Data stays in the browser. No analytics. The optional AI receives product names only |
| NFR-10 | Usability | A non-technical or 60+ user can install from the pre-built ZIP, finish one-time setup, and run a comparison within 3 minutes without terminal commands or digging through settings |
| NFR-11 | Accessibility | Keyboard use, labelled controls, plain-English labels, low button density per row, readable sizes, and WCAG 2.1 AA contrast |
| NFR-12 | Readability | One language, shared lint and format rules, meaningful names, no `any` |
| NFR-13 | Maintainability | Selectors live only in each adapter’s selectors file |
| NFR-14 | Scalability | A new store needs no change to core or results screens |
| NFR-15 | Testing | At least 90% line coverage for core; a shared test suite every adapter must pass |
| NFR-16 | Diagnostics | A local log per run naming the store, step and failure, with no personal data |

## 11. Errors and edge cases

| Case | Behaviour |
| --- | --- |
| Not logged in | Offer Log in, then retry that store |
| CAPTCHA or block | Stop that store and report it |
| Website layout changed | Report Could not check; never show a doubtful number |
| Store does not deliver there | Exclude it and state why |
| Stock limit below requested quantity | Do not count the item as covered at that store |
| Price changes between search and cart | Show both and recalculate |
| You close an extension tab | Mark the store cancelled and offer retry |
| Browser restarts mid-run | Mark the run incomplete; never show it as a full comparison |
| Store closed or surge pricing | Show the stated ETA and fee, or exclude if not accepting orders |

## 12. Delivery plan by phase

Each phase ends with a working demo. Size is relative: S, M or L.

### Phase 0: Feasibility (S)

- **T0.1** Read each store’s terms and record what is allowed, unclear or forbidden.
- **T0.2** With a throwaway extension, test search, price, ETA and address reading on all six websites.
- **T0.3** Test whether pages load correctly in an unfocused window.
- **T0.4** Record where fees and offers appear, and compare website prices with the phone app.
- **T0.5** Try the similar tools in section 3.2.

**Definition of done:** a go, link-only or no-go decision per store with evidence; P1 to P5 confirmed. **Gate:** at least two stores must work.

### Phase 1: Skeleton (M)

- **T1.1** Project setup: WXT, strict TypeScript, lint rules for module boundaries, tests, CI.
- **T1.2** Side panel, options page and typed messaging.
- **T1.3** Address entry, map pin, saved addresses.
- **T1.4** List parsing and editable rows.
- **T1.5** Orchestrator with recoverable run state and a fake adapter.

**Definition of done:** a simulated run works end to end; FR-01, FR-02, FR-10 to FR-12 and FR-33 pass.

### Phase 2: First two stores and matching (L)

- **T2.1** Zepto adapter: session, address, search, fee rules, fixtures.
- **T2.2** Blinkit adapter: the same.
- **T2.3** Normalisation, matching, confirm-match screen, remembered choices.
- **T2.4** Shared adapter test suite and the 100-query matching set.

**Definition of done:** a live 5-item search works on both; FR-03 to FR-05, FR-20 to FR-22 and FR-30 to FR-38 pass; G3 met.

### Phase 3: Optimiser and results (M), first usable release

- **T3.1** Fee and offer model, including thresholds and multi-buy.
- **T3.2** Optimiser in a web worker, checked against brute force on random baskets.
- **T3.3** Results screen, item table, controls for stores and swaps.

**Definition of done:** FR-40 to FR-56 pass; cases A and B give the expected winners; G6 met.

### Phase 4: Remaining stores (L)

- **T4.1** Swiggy Instamart adapter.
- **T4.2** BigBasket adapter.
- **T4.3** Amazon.in grocery adapter.
- **T4.4** Flipkart grocery adapter.
- Each includes address, search, fees, block detection, fixtures and the shared tests, or a link-only card.

**Definition of done:** all six show a result or a clear reason (G5).

### Phase 5: Verify and convenience (M)

- **T5.1** Cart fill and bill reading, one store at a time.
- **T5.2** Saved lists, history, stale markers.
- **T5.3** Optional AI matching with your own key.

**Definition of done:** FR-13 and FR-60 to FR-65 pass; a test proves checkout is never clicked.

### Phase 6: Hardening and release (S)

- **T6.1** Accuracy audit of 50 live checks across at least 3 addresses.
- **T6.2** Performance, security and accessibility review.
- **T6.3** Install guide and adapter repair guide; tag version 1.0.

**Definition of done:** all Must requirements and section 14 pass, and no serious defects are open.

## 13. Definition of done for every task

1. Code is reviewed and merged.
2. Tests are written and pass in CI.
3. Lint and type checks pass, including module boundary rules.
4. Loading, empty and error states are handled.
5. No personal data appears in code, saved pages or logs.
6. Linked requirements are verified and documents updated.

## 14. Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01 | A confirmed address | I click Compare | Every store result shows the address it used, matching mine |
| AC-02 | A store is set to another area | The run reaches it | Its address is corrected or I am asked; no wrong-area price is used |
| AC-03 | Prices and fees as in case A | Plans are computed | All Blinkit at INR 380 is cheapest |
| AC-04 | Prices and fees as in case B | Plans are computed | Items 1-3 Zepto and 4-5 Blinkit at INR 390 is cheapest |
| AC-05 | Cheapest is INR 390 in 30 minutes; another plan is INR 405 in 12 minutes | Tolerance is INR 20 | The INR 405 plan is Best and the INR 390 plan is Cheapest |
| AC-06 | A buy 2 get 1 offer and I need 3 | The item is priced | I pay for 2 |
| AC-07 | One store is out of stock for an item | Plans are computed | That item is never assigned there |
| AC-08 | A store shows a CAPTCHA | The adapter meets it | It stops, and other stores finish |
| AC-09 | A store offers only a different pack size | Flexibility is off | It is shown as Similar and not used |
| AC-10 | A plan is shown | I click Verify total | Items are added to carts, the bill is read and nothing is ordered |
| AC-11 | I confirmed a product earlier | I search it again | The same product is matched without asking, if still sold |
| AC-12 | The service worker is stopped mid-run | It restarts | The run resumes or is clearly marked incomplete |
| AC-13 | A new user completes Welcome Setup | They click Save & Enable Selected Apps | All ticked stores request permission in one single browser prompt, and preferences remain saved across refreshes and website cache clears |
| AC-14 | A user enters `Amul Taaza milk` or `odoma spray` | They view the Smart List row | Inline options clarify Pouch vs Tetra Pack / Spray vs Cream and fix voice typos before comparing |
| AC-15 | A user searches `Cadbury Dairy Milk` | The Smart List suggests options | It is never misclassified as plain milk, and live store lookup completes quickly or times out cleanly within 10 s |
| AC-16 | A list contains mostly milk/curd vs eggs/produce vs atta/oil | List header and Status bar render | PriceScout labels it **Alternate-day shop**, **Weekly shop**, **Monthly restock**, or **mixed** automatically |

## 15. Test strategy

| Level | What |
| --- | --- |
| Unit | Parsing, matching, offers, fees, optimiser |
| Property | Optimiser against brute force on random baskets |
| Adapter | Shared suite on saved store pages with personal data removed |
| End to end | Extension loaded in a test browser with fake store pages |
| Live check | Manual, low volume, before each release and after breakages |

## 16. Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Website changes break an adapter | High | Medium | Isolated selectors, fail closed, repair guide |
| Store terms or blocking prevent access | High | High | Phase 0 gate, link-only mode, low request rate |
| Account restricted by a store | Low to medium | High | Opt in per store, stop on challenges |
| Website differs from phone app prices | Unknown | Medium | Check in Phase 0 and label results as website prices |
| Estimated fees pick the wrong winner | Medium | High | Verify total before you order |
| Wrong product matched | Medium | High | Strict rules, your confirmation, visible sizes |
| Desktop-only limits daily use | Medium | Medium | Confirm P1 before building |

## 17. Traceability

| Goal | Requirements | Phase | Acceptance |
| --- | --- | --- | --- |
| G1 Save time | FR-30, FR-37, NFR-01 | 2, 6 | AC-11 |
| G2 Accuracy | FR-40 to FR-47, FR-61 | 3, 5 | AC-06, AC-10 |
| G3 Like with like | FR-36 to FR-38 | 2 | AC-09 |
| G4 Honesty | FR-05, FR-34, FR-46, FR-47 | 2, 3 | AC-02, AC-08 |
| G5 Coverage | FR-20, FR-21, FR-35 | 2, 4 | AC-07, AC-08 |
| G6 Right combination | FR-50 to FR-56 | 3 | AC-03, AC-04, AC-05 |

## 18. Open questions

1. Are proposals P1 to P5 right?
2. Which of the six stores do you already use, and do you have any memberships?
3. Do you accept the account and terms risk of automating the store websites?

## 19. Future ideas

Official store interfaces in place of page reading where approved, Firefox support, recurring lists, coupon and bank offers, more categories, and publication after legal review.
