# Phase 0 — Store Feasibility & Open Decisions

Status: **Public research completed (23 December 2026) · Live signed-in verification pending user action**

This document tracks SRS Phase 0 tasks (`T0.1`–`T0.5`) and open proposals (`P1`–`P5`).
Live store adapters (Phase 2 and Phase 4) are **gated** until at least two stores pass live signed-in checks and the user confirms risk acceptance per SRS §3.1.

## 1. Summary of Public Findings (T0.1 & T0.2 desk research)

> **Important:** Automated access is **not** authorised by any store's standard Terms of Use unless explicitly using an approved interface or page tool published by that store. Under Indian law (Information Technology Act §43/§66, contract law, Copyright Act, DPDP Act), bypassing CAPTCHAs, login walls, or rate limits is out of scope and prohibited.

| Store                | Desktop Grocery Web                                                                                                      | Public Terms / Access Posture                                                                                                         | Official Agent / Page-Tool Options                                                                                                | Phase 0 Recommendation                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Zepto**            | Yes (`zeptonow.com` / `zepto.co.in` — confirm redirect in T0.2)                                                          | Standard ToS restricts automated scraping; personal logged-in tab reads remain unverified                                             | Official MCP repo: `github.com/zeptonow/mcp` (OAuth login with Indian mobile OTP, catalog search, cart, order history)            | Test live in T0.2; evaluate `zeptonow/mcp` for later swap-in                                     |
| **Blinkit**          | Yes (`blinkit.com`)                                                                                                      | Standard ToS restricts scraping; **publishes `blinkit.com/llms.txt`** referencing WebMCP page tools inside the user's browser context | Check `blinkit.com/llms.txt` and `navigator.modelContext` during T0.2 before writing DOM selectors                                | High priority for Phase 2; prefer WebMCP page tools if exposed                                   |
| **Swiggy Instamart** | Yes (`swiggy.com/instamart`; confirm `instamart.in` redirect)                                                            | Standard ToS restricts scraping                                                                                                       | Swiggy Builders Club MCP (`mcp.swiggy.com/im`): free local prototyping (`127.0.0.1`), requires formal approval for production use | Test live in T0.2; keep link-only or local-MCP option documented                                 |
| **BigBasket**        | Yes (`bigbasket.com`)                                                                                                    | Standard ToS restricts automated access; open-source reports (e.g. `guptakeshavp/groceryapp`) note bot-blocking risk                  | None known                                                                                                                        | Test carefully in T0.2 with a real signed-in profile; prepare link-only fallback                 |
| **Amazon.in**        | Yes (`amazon.in/fresh` — scheduled 2-hour/same-day/next-day slots depending on PIN code)                                 | Aggressive bot mitigation & strict ToS on automated scraping and IP/data use                                                          | None for consumer price comparison                                                                                                | Confirm Fresh availability at user's PIN code in T0.2; likely link-only if ToS/WAF blocks        |
| **Flipkart**         | Main site `flipkart.com` exists; **Flipkart Minutes** is primarily mobile-first and availability varies by city/PIN code | Strict ToS & anti-bot WAF                                                                                                             | None known                                                                                                                        | Verify desktop Minutes availability at user's PIN code in T0.2; fallback to Grocery or link-only |

## 2. Existing Tools Review Notes (T0.5)

- **Caromeal — Quick Commerce companion**: Covers Blinkit, Swiggy Instamart, Zepto, BigBasket; reads active sessions for whole-basket comparison and cart fill; shares anonymous pincode prices back to its ecosystem.
- **QuickCart — Grocery Price Comparison**: Focuses on Blinkit, Zepto, BigBasket with inline product-page overlays and variant matching.
- **PriceScout differentiation**: Fully local (no backend, no data sharing), fee- and offer-aware split-basket optimiser across up to 3 stores, explicit Verified vs Estimated totals, strict opt-in risk consent per store, honest fail-closed errors.

## 3. Manual Live Verification Checklist (T0.2–T0.4 — User Required)

Run these checks with your own logged-in Chrome/Edge profile at your actual delivery address before enabling live adapters:

- [ ] **T0.2a Serviceability & desktop UX**: Open each of the 6 stores on desktop at your PIN code. Record whether grocery search, price, MRP, ETA, and saved address selector work on desktop (especially Flipkart Minutes & Amazon Fresh).
- [ ] **T0.2b Blinkit page tools**: Open `https://blinkit.com/llms.txt` and check DevTools console for `navigator.modelContext` on `blinkit.com`.
- [ ] **T0.3 Unfocused window loading**: Move a store tab into a separate unfocused Chrome window and verify whether lazy-loaded prices/ETAs still populate.
- [ ] **T0.4 Fees, offers & website vs app parity**: Compare 5 items on each store's desktop website vs phone app (selling price, delivery fee, handling fee, small-cart fee, surge fee, multi-buy offers, membership price).
- [ ] **T0.5 Reference check**: Optionally try Caromeal and QuickCart to observe UX patterns and edge cases.

## 4. Store Decision Matrix (fill after T0.2–T0.4)

| Store            | Decision (`go` / `link-only` / `no-go`) | Website vs App Parity | Where Fees Appear | Notes                                                                                                                                                                         |
| ---------------- | --------------------------------------- | --------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zepto            | **Go (live verified)**                  | Verify in T6.1        | Cart drawer       | Redirects `zeptonow.com` → `www.zepto.com`; split `₹` spans + hidden-tab wake handled (`6/6` live verified at `600063`)                                                       |
| Blinkit          | **Go (live verified)**                  | Verify in T6.1        | Cart drawer       | Cards are `div[role="button"][id]`; card-level ETA (`11 MINS`); `6/6` live verified at `600063`                                                                               |
| Swiggy Instamart | **Go (live verified)**                  | Verify in T6.1        | Cart page         | `/instamart` homepage hits timeout login wall; auto-PIN works on `swiggy.com/` (`input#location` → `div._2BgUI`) and `/instamart/search` runs as guest (`8 MINS` at `600063`) |
| BigBasket        | **Go (live verified)**                  | Verify in T6.1        | Basket page       | Two `<header>` elements (2nd holds `headlessui-menu-button-`); `/ps/?q=...` guest cards with `"5 MINS"` ETA and `"Notify Me"` OOS at `600063`                                 |
| Amazon.in        | **Not serviceable at `600063`**         | N/A at `600063`       | Cart summary      | `#nav-global-location-popover-link` has trailing `\u200c`; `.glow-toaster` shows `"Fresh is not available for this location."` — reported as `No delivery`                    |
| Flipkart         | **Not serviceable at `600063`**         | N/A at `600063`       | Viewcart page     | `/search?marketplace=GROCERY` exposes `div.p0qM3H` PIN modal (`input.gDxKQ1` + `Enter`); 6/6 cards render `div.tSXtJx` `"Not deliverable"` — reported as `No delivery`        |

_(25 December 2026 live remote-debugging inspection for PIN `600063` confirmed zero visible CAPTCHAs across all 6 stores: Zepto, Blinkit, Swiggy Instamart, and BigBasket are serviceable; Amazon.in Fresh and Flipkart Grocery are explicitly detected and reported as `not_serviceable` / `"No delivery"`.)_

## 5. Proposed Decisions (P1–P5) — Confirmed (23 December 2026)

| #   | Proposal                                                          | Current Default Implemented                                                  | Confirmed?    |
| --- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------- |
| P1  | Desktop Chrome and Edge first                                     | Chrome/Edge MV3 build via WXT (plus full-tab workspace view)                 | **Confirmed** |
| P2  | Personal developer-mode install, not published                    | Unpacked MV3 build (`.output/chrome-mv3`)                                    | **Confirmed** |
| P3  | "Verify total" adds winning items to carts only on explicit click | Implemented with existing-cart confirmation modal; never clicks checkout/pay | **Confirmed** |
| P4  | Split across at most 2 stores by default                          | Configurable 1–3, defaults to `2`                                            | **Confirmed** |
| P5  | "Best plan" = fastest plan within INR 20 of cheapest              | Configurable paise tolerance, defaults to `2000` (INR 20)                    | **Confirmed** |

### User memberships & risk acceptance (23 December 2026)

- **Active memberships reported:** Zepto Pass, Swiggy One, Amazon Prime (enabled by default in Options; membership prices still apply only when a store explicitly displays them — FR-45).
- **Risk acceptance:** User explicitly accepted the account and Terms of Use risk of automating enabled store websites (SRS §3.1).
- **Address UX request:** Added direct 6-digit PIN code lookup and explicit opt-in device geolocation (`navigator.geolocation`) alongside map-pin confirmation.
- **Website vs extension layout:** Standalone hosted websites cannot read logged-in third-party store tabs due to browser same-origin rules. Added a **full-tab responsive workspace page** (`workspace.html`) inside the extension for desktop screen space with zero hosting and direct session access; an optional hosted web frontend + companion extension bridge remains possible later.

## 6. Gate Check

- **User PIN code:** `600063` (Perungalathur / Peerkankaranai, Tambaram region, Chennai — dark-store coverage varies street-by-street; confirm live serviceability on your exact saved address).
- **Public technical findings confirmed (23 December 2026):**
  - **Blinkit (`blinkit.com/llms.txt`):** Uses page-bound WebMCP tools (`document.modelContext` / `navigator.modelContext`) with session tiers (`needs_location`, `exploring`, `ordering`), snake_case JSON parameters, search URL `/s/?q=...`, and product URL `/prn/<slug>/prid/<prid>`. PriceScout strictly forbids `request_otp`, `submit_otp`, and `proceed_to_checkout`.
  - **Zepto (`zeptonow.com` / `zepto.co.in` / `zepto.com`):** Client-rendered SPA, search URL `/search?query=...`, product card pattern `a[data-testid="product-card"]`, image `alt` + `₹` price/MRP + pack size + `ADD` vs sold-out state.
  - **Browser inspection note:** Live remote-debugging browser inspection could not connect because Chrome remote debugging (`chrome://inspect/#remote-debugging`) was disabled on this machine.
- **Completed:** P1–P5 confirmed, memberships recorded (Zepto Pass, Swiggy One, Amazon Prime), risk acceptance recorded, Phase 2 on-demand live adapter architecture (`store-agent.js`, Zepto & Blinkit adapters, DOM/location/block helpers, 100-query benchmark) implemented.
- **Live check to run next:** Load `.output/chrome-mv3` in Chrome/Edge, turn **Simulation Mode OFF** in Options, enable **Zepto** and/or **Blinkit** (granting per-site permission), verify your `600063` saved address on both sites, and run a 1-item live test. If a store selector moves or fails, update only `src/adapters/<store>/selectors.ts`.
