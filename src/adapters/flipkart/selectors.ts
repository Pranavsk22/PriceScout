/**
 * Flipkart Grocery / Supermart DOM selectors — kept exclusively in this file (NFR-13).
 *
 * Verified live (25 Dec 2026, PIN 600063):
 * - /grocery-supermart-store omits 600063; /search?q=...&marketplace=GROCERY renders
 *   div.p0qM3H holding full DOM text "Delivery to 600063"
 * - Unserviceable cards show div.tSXtJx "Not deliverable" even when backend serviceability API returns true
 */
export const FLIPKART_SELECTORS = {
  baseUrl: 'https://www.flipkart.com/grocery-supermart-store',
  locationUrl: 'https://www.flipkart.com/search?q=Tata%20Salt&marketplace=GROCERY',
  serviceabilityUrl: 'https://2.rome.api.flipkart.com/api/3/marketplace/serviceability',
  cartUrl: 'https://www.flipkart.com/viewcart?marketplace=GROCERY',
  searchUrl: (query: string) =>
    `https://www.flipkart.com/search?q=${encodeURIComponent(query)}&marketplace=GROCERY`,
  productCard: 'div[data-id], a[href*="/p/"][href*="marketplace=GROCERY"]',
  productTitle: 'a[title], div[title], img[alt]',
  productImage: 'img',
  sellingPrice: 'div.hZ3P6w, div[class*="Nx9bqj"], div[class*="_30jeq3"]',
  mrpPrice: 'div.kRYCnD, div[class*="yRaY8j"], div[class*="_3I9_wc"], del, s',
  packSize: 'button.dSM5Ub, button, span, div',
  notDeliverableBadge: 'div.tSXtJx',
  addButton: 'button, [role="button"]',
  actionButton: 'button, [role="button"]',
  mainRoot: '#container, main, body',
  locationButton:
    'div.p0qM3H, .J0Wg6e, button[aria-label*="pincode" i], input[placeholder*="pincode" i], header button',
  locationInput:
    'input.gDxKQ1, input[placeholder*="pincode" i], input[placeholder*="Enter Delivery" i]',
  locationSuggestion: '[role="option"], li, button',
  etaBanner: '[class*="delivery" i], header, main',
  cartBadge: 'a[href*="/viewcart"], a[title="Cart"]',
  cartTotal: '[class*="total" i], main',
} as const;
