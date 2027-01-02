/**
 * Swiggy Instamart DOM selectors — kept exclusively in this file (NFR-13).
 *
 * Verified live (25 Dec 2026, PIN 600063):
 * - Location URL: https://www.swiggy.com/ (avoids /instamart timeout login wall)
 * - Search URL: https://www.swiggy.com/instamart/search?query=<term> (guest-accessible)
 */
export const INSTAMART_SELECTORS = {
  baseUrl: 'https://www.swiggy.com/instamart',
  locationUrl: 'https://www.swiggy.com/',
  cartUrl: 'https://www.swiggy.com/instamart/cart',
  searchUrl: (query: string) =>
    `https://www.swiggy.com/instamart/search?query=${encodeURIComponent(query)}`,
  productCard:
    '[data-testid="product-card"], [data-testid="default_container_ux4"], [data-testid="ItemWidgetContainer"], a[href*="/instamart/item/"]',
  productTitleExact: 'div.sc-gEvEer.iPErou._1lbNR',
  productTitle:
    'div.sc-gEvEer.iPErou._1lbNR, [data-testid="product-title"], [data-testid="item-name"], [class*="novMV" i]',
  productImage: 'img',
  sellingPrice:
    'div.sc-gEvEer.iQcBUp._2jn41, [class*="_2jn41"], [data-testid="item-offer-price"], [data-testid="product-card-price"], [data-testid*="offer-price" i]',
  mrpPrice:
    'del, s, [data-testid="item-mrp-price"], [data-testid="product-card-mrp"], [data-testid*="mrp" i]',
  packSize: '[data-testid="item-quantity"], [data-testid*="pack" i]',
  soldOutBadge: 'div.sc-gEvEer.ePxHTM.GOJ8s',
  addButton:
    'button[aria-label*="add" i], [data-testid="button-add"], button, [role="button"]',
  actionButton: 'button, [role="button"]',
  mainRoot: 'main, #root, body',
  locationButton:
    '[data-testid="location-header"], [data-testid*="address" i], [data-testid*="location" i], ._3odgy, ._1tcx6, header button, header [role="button"]',
  locationInput:
    'input#location, input[placeholder*="Enter your delivery location" i], input[placeholder*="search for area" i], input[placeholder*="location" i], input[placeholder*="address" i], input[placeholder*="pincode" i]',
  locationSuggestion: 'div._2BgUI, [role="option"], [data-testid*="location" i], li, button',
  etaBanner: 'div._2zIRo._3CyJz, [data-testid*="sla" i], [data-testid*="eta" i], header, main',
  cartBadge: '[data-testid*="cart" i], a[href*="/cart"], button[aria-label*="cart" i]',
  cartTotal: '[data-testid*="to-pay" i], [data-testid*="grand-total" i], main',
} as const;
