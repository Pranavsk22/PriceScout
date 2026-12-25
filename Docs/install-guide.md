# PriceScout — Install Guide (Chrome & Edge)

PriceScout is a personal, local-first Manifest V3 browser extension (not published on the Chrome Web Store). All data stays inside your browser.

## Prerequisites

- Desktop **Google Chrome** or **Microsoft Edge**
- Node.js 22+ and npm (only needed to build from source)

## 1. Build the extension

```bash
npm install
npm run build        # Chrome -> .output/chrome-mv3
npm run build:edge   # Edge   -> .output/edge-mv3
```

## 2. Load unpacked in developer mode

### Google Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select `.output/chrome-mv3`.
5. Pin **PriceScout** from the puzzle-piece toolbar menu.

### Microsoft Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode** (left sidebar).
3. Click **Load unpacked**.
4. Select `.output/edge-mv3`.

## 3. First-time setup

1. Click the **PriceScout** toolbar icon → **Expand** to open the full-tab **Workspace** (or use the compact side panel).
2. Click **+ Add / Pin** to enter your 6-digit Indian PIN code (e.g. `600063`), use device location, or search & confirm a pin on the map.
3. Click the **gear icon** to open **Options**:
   - Turn **Simulation Mode** off when ready to compare real prices.
   - Enable **Zepto** and **Blinkit** (live verified), granting permission only to those store domains after reading the risk notice.
   - Optionally enable **Swiggy Instamart**, **BigBasket**, **Amazon.in**, or **Flipkart** in `Live (Phase 4 beta)` or `Link only` mode.
   - Tick any active memberships (**Zepto Pass**, **Swiggy One**, **Amazon Prime**, etc.). Member prices apply only when a store explicitly displays them.

## 4. Running a comparison

1. Paste or edit your grocery list (1–20 items) and click **Parse list**.
2. Leave **Other brands OK** and **Other sizes OK** unchecked for strict like-with-like comparisons (or enable per item).
3. Click **Compare**.
   - **Zepto note:** Cold-loading `/search` in an inactive tab freezes Zepto's Next.js app until visible. PriceScout automatically wakes the Zepto tab briefly to render results and immediately switches right back to Workspace.
   - **Saved address label:** If a store shows only `"Home"` with no conflicting PIN code, confirm it once using **Use "Home" & search**. PriceScout remembers only a SHA-256 hash (no flat/street/name text) so future runs skip the prompt.
4. Review **Matches** for any **Similar** items (click **Use & remember** once to include them in **Plans** and future runs).
5. Review **Best**, **Cheapest**, and **Fastest** in **Plans**, or compare side-by-side in **Item Matrix**.
6. _(Optional)_ Click **Verify total** on a winning order to add its items to that store's cart and read the real bill. PriceScout never clicks Checkout or Pay.

## 5. Updating after code changes

1. Run `npm run build` (or `npm run build:edge`).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Click the **Reload** icon on **PriceScout**.

## 6. Troubleshooting

| Issue                                    | What to do                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `CAPTCHA or anti-bot challenge detected` | PriceScout stopped safely without retrying. Solve it normally yourself or leave that store in `Link only` mode.  |
| `Login required`                         | Sign in on the store website normally, then click **Retry**.                                                     |
| `Wrong area` with conflicting PIN        | Change your saved address inside the store website, then click **Retry**.                                        |
| `Could not check` / 0 valid listings     | Open **Options → Local Diagnostics Log** and follow [adapter-repair-guide.md](adapter-repair-guide.md).          |
| Reset everything                         | Open **Options → Delete all PriceScout data** (clears storage, IndexedDB, history, remembered labels, and logs). |
