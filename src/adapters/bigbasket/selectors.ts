/**
 * BigBasket DOM selectors — kept exclusively in this file (NFR-13).
 *
 * Verified live (25 Dec 2026, PIN 600063):
 * - Two <header> elements exist; the 2nd holds button[id^="headlessui-menu-button-"]
 * - Search URL: https://www.bigbasket.com/ps/?q=<term>
 * - Product URL: https://www.bigbasket.com/pd/<sku_id>/<slug>/
 */
export const BIGBASKET_SELECTORS = {
  baseUrl: 'https://www.bigbasket.com',
  cartUrl: 'https://www.bigbasket.com/basket/',
  searchUrl: (query: string) => `https://www.bigbasket.com/ps/?q=${encodeURIComponent(query)}`,
  productCard:
    'li:has(a[href*="/pd/"]), [class*="SKUDeck___StyledDiv"], [class*="ProductCardstyles__CardWrapper"], div[qa="product"], a[href*="/pd/"]',
  productBrand: '[class*="BrandName"]',
  // BigBasket nests an inner h3.line-clamp-2 inside an outer h3 wrapper that also holds PackSelector.
  productTitle: 'a[href*="/pd/"] h3, h3 h3, h3.line-clamp-2, [class*="ProductName"], h3',
  productImage: 'img',
  sellingPrice:
    'span[class*="hpkXHR"], [class*="Pricing___StyledLabel-"], [class*="discounts-price"], [qa="price"]',
  mrpPrice:
    'span[class*="Pricing___StyledLabel2"], [class*="Pricing___StyledLabel2-"], [class*="mp-price"], del, s',
  packSize:
    'span[class*="PackSelector"], [class*="PackSelector"], [class*="pack-size"], [qa="pack-size"]',
  addButton: 'button[qa="add"], button, [role="button"]',
  actionButton: 'button, [role="button"]',
  mainRoot: 'main, #__next, body',
  locationButton:
    'button[id^="headlessui-menu-button-"], [class*="Address___Styled"], [data-testid*="location" i], [aria-label*="delivery" i], header button',
  locationInput:
    'input[placeholder*="Search for area or street name" i], input[placeholder*="search for area" i], input[placeholder*="pincode" i], input[placeholder*="location" i]',
  locationSuggestion: '[role="menu"] li, [role="option"], ul li, button',
  etaBanner:
    '.text-slimyGreen-800, [class*="slimyGreen"], [class*="Slot"], [class*="Delivery"], [class*="Eta"], header, main',
  cartBadge: 'a[href*="/basket"], a[href*="/cart"], button[aria-label*="basket" i]',
  cartTotal: '[qa="total"], [class*="OrderSummary"], main',
} as const;
