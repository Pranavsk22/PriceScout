/**
 * Zepto DOM selectors — kept exclusively in this file (NFR-13).
 *
 * Confirmed public patterns:
 * - Primary domain: https://www.zepto.com (zeptonow.com redirects here)
 * - Search URL: https://www.zepto.com/search?query=<term>
 * - Product cards: a[href*="/pn/"] (or a[data-testid="product-card"])
 *   with split price spans ("₹" + "21"), line-through MRP ("₹" + "22"),
 *   and contiguous "₹1" + "OFF" discount badges.
 *
 * Note: Re-verify secondary selectors (location header, ETA badge, cart summary)
 * against a signed-in tab in Phase 0 T0.2 whenever Zepto deploys a frontend change.
 */
export const ZEPTO_SELECTORS = {
  baseUrl: 'https://www.zepto.com',
  searchUrl: (query: string) =>
    `https://www.zepto.com/search?query=${encodeURIComponent(query)}`,
  searchLink: 'a[href="/search"], a[href*="/search"]',
  searchInput: 'input[role="combobox"], input[placeholder*="search" i]',
  searchOption: '[role="listbox"] [role="option"], [role="option"]',
  resultsHeading: 'h1, h2, main h1, main h2',
  productCard: 'a[data-testid="product-card"], a[href*="/pn/"]',
  productTitle: '[data-testid="product-card-name"], img[alt]',
  productImage: 'img',
  sellingPrice: '[data-testid="product-card-price"]',
  mrpPrice: 'del, s, [data-testid="product-card-mrp"]',
  packSize: '[data-testid="product-card-quantity"], span',
  addButton: 'button',
  actionButton: 'button, [role="button"]',
  mainRoot: 'main, body',
  locationButton:
    'header button[aria-haspopup="dialog"], button[class*="location-eta__button"], [data-testid="user-address"], [data-testid*="address" i], [data-testid*="location" i], [aria-label*="address" i], [aria-label*="location" i], header button, header [role="button"], button',
  locationInput:
    'input[placeholder*="Search a new address" i], input[placeholder*="address" i], input[placeholder*="location" i], input[placeholder*="area" i], input[placeholder*="street" i], input[placeholder*="locality" i], input[placeholder*="pincode" i], input[placeholder*="pin" i], input[aria-label*="location" i], [role="dialog"] input[type="search"], [role="dialog"] input[type="text"], [role="dialog"] input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])',
  locationSuggestion:
    '[role="dialog"] .cGWaaV, [role="dialog"] .cIArQh, [role="dialog"] div[data-size="small"], [role="dialog"] span.line-clamp-2, [role="dialog"] [tabindex="0"], [role="dialog"] div[class*="cursor-pointer"], [data-testid*="address-search-item" i], [role="option"], li, button, [role="button"]',
  locationConfirm: 'button[aria-label="Confirm Action"], button[aria-label*="confirm" i]',
  headerRoot: 'header',
  etaBanner: '[data-testid="delivery-eta"], [aria-label*="min" i], header, main',
  cartLink: 'a[href*="/cart"], button[aria-label*="cart" i]',
  cartUrl: 'https://www.zepto.com/?cart=open',
  cartBadge: 'a[href*="/cart"], button[aria-label*="cart" i], [data-testid*="cart" i]',
  cartTotal: '[data-testid="cart-total"], [data-testid="to-pay"], main, body',
} as const;
