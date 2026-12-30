/**
 * Blinkit DOM selectors & WebMCP tool names — kept exclusively in this file (NFR-13).
 *
 * Per https://blinkit.com/llms.txt:
 * - Prefer in-page WebMCP tools via `document.modelContext` (or `navigator.modelContext`) when present.
 * - Strictly NEVER call `request_otp`, `submit_otp`, or `proceed_to_checkout` (SRS FR-22, NFR-08).
 * - Search URL fallback: https://blinkit.com/s/?q=<term>
 * - Product URL pattern: https://blinkit.com/prn/<slug>/prid/<prid>
 */
export const BLINKIT_SELECTORS = {
  baseUrl: 'https://blinkit.com',
  searchUrl: (query: string) => `https://blinkit.com/s/?q=${encodeURIComponent(query)}`,
  productCard:
    'a[href*="/prn/"][href*="/prid/"], [data-test-id="plp-product"], div[role="button"][id]',
  productTitle: '[class*="Product__UpdatedTitle"], [data-test-id="product-title"], img[alt]',
  productImage: 'img',
  addButton: 'button, [role="button"]',
  actionButton: 'button, [role="button"]',
  mainRoot: 'main, #app, body',
  locationHeader:
    '[class*="LocationBar__Container"], [class*="LocationBar__SubtitleContainer"], [class*="LocationBar__Subtitle"], [data-test-id="location-bar"], [class*="LocationBar"]',
  locationInput:
    'input[class*="LocationSearchBox__InputSelect"], input[name="select-locality"], input[placeholder*="search delivery location" i], input[placeholder*="delivery location" i], input[placeholder*="location" i], input[placeholder*="area" i], input[placeholder*="pincode" i]',
  locationSuggestion:
    '[class*="LocationSearchList__LocationListContainer"], [class*="LocationSearchList__LocationItem"], [class*="AddressSearch"], [role="option"], li, [role="button"], button',
  etaBanner: '[class*="Eta"], [class*="LocationBar"], header, main',
  cartUrl: 'https://blinkit.com/',
  cartBadge: '[class*="CartButton"], [data-test-id*="cart" i], header button',
  cartTotal: '[class*="Cart"], [class*="BillDetails"], [role="dialog"], main',
  allowedWebMcpTools: {
    getSession: 'get_session',
    listSavedAddresses: 'list_saved_addresses',
    searchProducts: 'search_products',
    getCart: 'get_cart',
  },
} as const;
