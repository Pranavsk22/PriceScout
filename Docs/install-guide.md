# PriceScout — Install Guide (Chrome & Edge)

PriceScout is a personal, local-first Manifest V3 browser extension (not published on the Chrome Web Store). All data stays inside your browser.

## Prerequisites

- Desktop **Google Chrome** or **Microsoft Edge**
- No coding tools required — pre-built downloads are included in this repo.

## 1. Download the ready-to-load extension

### Option A: Direct zip download (recommended)

- **Google Chrome:** [pricescout-chrome.zip](https://github.com/Pranavsk22/PriceScout/raw/main/downloads/pricescout-chrome.zip)
- **Microsoft Edge:** [pricescout-edge.zip](https://github.com/Pranavsk22/PriceScout/raw/main/downloads/pricescout-edge.zip)

Extract the downloaded `.zip` file to a permanent folder (do not delete the folder after loading).

### Option B: Repo "Download ZIP"

Download and extract the GitHub repo zip, then use `PriceScout-main/extension/chrome` (Chrome) or `PriceScout-main/extension/edge` (Edge).

## 2. Load unpacked in developer mode

### Google Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the extracted `pricescout-chrome` folder (or `extension/chrome`) containing `manifest.json`.
5. Pin **PriceScout** from the puzzle-piece toolbar menu.

### Microsoft Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode** (left sidebar).
3. Click **Load unpacked**.
4. Select the extracted `pricescout-edge` folder (or `extension/edge`) containing `manifest.json`.

## 3. First-time setup

1. Click the **PriceScout** toolbar icon → **Expand** to open the full-tab **Workspace** (or use the compact side panel).
2. Click **+ Add / Pin** to enter your 6-digit Indian PIN code (e.g. `600063`), use device location, or search & confirm a pin on the map. PriceScout automatically propagates your chosen PIN across enabled stores.
3. Click the **gear icon** to open **Options**:
   - Turn **Simulation Mode** off when ready to compare real prices.
   - Enable **Zepto** and **Blinkit** (live verified), granting permission only to those store domains after reading the risk notice.
   - Enable **BigBasket**, **Amazon.in**, **Flipkart**, or **Swiggy Instamart** and switch their dropdown to **`Live (Phase 4 beta)`** (for **Swiggy Instamart**, also sign into `swiggy.com` once in Chrome since Swiggy redirects signed-out searches to a login wall).
   - Tick any active memberships (**Zepto Pass**, **Swiggy One**, **Amazon Prime**, etc.). Member prices apply only when a store explicitly displays them.

## 4. Running a comparison

1. Paste or edit your grocery list (1–20 items) and click **Parse list**.
2. Leave **Other brands OK** and **Other sizes OK** unchecked for strict like-with-like comparisons (or enable per item).
3. Click **Compare**.
   - **Zepto note:** If a background Zepto search tab pauses hydration, PriceScout moves it **once** into an unfocused background popup window (without switching your active tab) and closes it automatically when the run finishes.
   - **Unserviceable PINs:** Stores that do not deliver to your chosen PIN (such as Amazon.in Fresh at `600063`/`600020`) are reported clearly as **`No delivery`**.
   - **Saved address label:** If a store shows only `"Home"` with no conflicting PIN code, confirm it once using **Use "Home" & search**. PriceScout remembers only a SHA-256 hash (no flat/street/name text) so future runs skip the prompt.
4. Review **Matches** for exact vs. available pack sizes and total quantities (e.g. `1 L not available — available: 200 ml, 500 ml`). Click **Use & remember** on any **Similar** item you accept.
5. Review **Best**, **Cheapest**, and **Fastest** in **Plans**, or compare side-by-side in **Item Matrix**.
6. _(Optional)_ Click **Verify total** on a winning order to add its items to that store's cart and read the real bill. PriceScout never clicks Checkout or Pay.

## 5. Updating to a newer version

1. Download and extract the latest zip (replacing the files in the same folder you loaded).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Click the **Reload** icon on **PriceScout**.

## 6. Building from source (developers only)

```bash
npm install
npm run build        # Chrome -> .output/chrome-mv3
npm run build:edge   # Edge   -> .output/edge-mv3
```

## 7. Troubleshooting

| Issue                                    | What to do                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `CAPTCHA or anti-bot challenge detected` | PriceScout stopped safely without retrying. Solve it normally yourself or leave that store in `Link only` mode.  |
| `Login required`                         | Sign in on the store website normally, then click **Retry**.                                                     |
| `Wrong area` with conflicting PIN        | Change your saved address inside the store website, then click **Retry**.                                        |
| `Could not check` / 0 valid listings     | Open **Options → Local Diagnostics Log** and follow [adapter-repair-guide.md](adapter-repair-guide.md).          |
| Reset everything                         | Open **Options → Delete all PriceScout data** (clears storage, IndexedDB, history, remembered labels, and logs). |
