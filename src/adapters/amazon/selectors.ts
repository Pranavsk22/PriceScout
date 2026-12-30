/**
 * Amazon.in Fresh / Grocery DOM selectors — kept exclusively in this file (NFR-13).
 *
 * Verified live (25 Dec 2026, PIN 600063):
 * - /fresh redirects to /alm/storefront?almBrandId=ctnow
 * - Location text may include trailing zero-width non-joiner (\u200c)
 * - Unserviceable message: .glow-toaster "Fresh is not available for this location."
 */
export const AMAZON_SELECTORS = {
  baseUrl: 'https://www.amazon.in/fresh',
  cartUrl: 'https://www.amazon.in/gp/cart/view.html',
  searchUrl: (query: string) =>
    `https://www.amazon.in/s?k=${encodeURIComponent(query)}&i=nowstore`,
  productCard: 'div[data-component-type="s-search-result"][data-asin]',
  productTitle: 'h2 a span, h2 span',
  productLink: 'h2 a, a.a-link-normal[href*="/dp/"]',
  productImage: 'img.s-image, img',
  sellingPrice: '.a-price:not(.a-text-price) .a-offscreen',
  mrpPrice: '.a-price.a-text-price .a-offscreen, .a-text-strike',
  packSize: '[data-cy="price-recipe"], h2 span',
  addButton: 'button[name*="submit.addToCart"], button.a-button-text, button',
  actionButton: 'button, input[type="submit"], [role="button"]',
  mainRoot: '#search, main, body',
  locationButton: '#nav-global-location-popover-link, #glow-ingress-block',
  locationInput: '#GLUXZipUpdateInput, input[aria-label*="pincode" i]',
  locationApply:
    '#GLUXZipUpdate input[type="submit"], #GLUXZipUpdate input.a-button-input, span[data-action="glow-toaster-action"] input, #GLUXZipUpdate button',
  locationDone:
    'button[name="glowDoneButton"], #GLUXConfirmClose, span[data-action="GLUXConfirmAction"] input, .a-popover-footer button, .a-popover-footer input[type="submit"]',
  locationConfirmValue: '#GLUXZipConfirmationValue',
  locationSuggestion: '#GLUXZipUpdate, [role="option"]',
  unserviceableBanner:
    '.glow-toaster, #glow-toaster-body, #search h2, main h2, .s-no-outline h2',
  etaBanner: '[data-cy="delivery-recipe"], .s-align-children-center, #glow-ingress-block',
  cartBadge: '#nav-cart-count, #nav-cart',
  cartTotal: '#sc-subtotal-amount-activecart, #sc-subtotal-amount-buybox, main',
} as const;
