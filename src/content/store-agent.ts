import { parseAmazonCards, type RawAmazonCard } from '@/adapters/amazon/parser';
import { AMAZON_SELECTORS } from '@/adapters/amazon/selectors';
import { parseBigBasketCards, type RawBigBasketCard } from '@/adapters/bigbasket/parser';
import { BIGBASKET_SELECTORS } from '@/adapters/bigbasket/selectors';
import { parseBlinkitCards, type RawBlinkitCard } from '@/adapters/blinkit/parser';
import { BLINKIT_SELECTORS } from '@/adapters/blinkit/selectors';
import { parseFlipkartCards, type RawFlipkartCard } from '@/adapters/flipkart/parser';
import { FLIPKART_SELECTORS } from '@/adapters/flipkart/selectors';
import { parseInstamartCards, type RawInstamartCard } from '@/adapters/instamart/parser';
import { INSTAMART_SELECTORS } from '@/adapters/instamart/selectors';
import type { AddToCartResult, RawCartBillSnapshot } from '@/adapters/shared/bridge-types';
import {
  detectBlockInterstitial,
  detectLoginWall,
  doesLocationMatchTarget,
  extractPinCode,
  parseEtaMinutes,
  parseInrToPaise,
  parsePackFromText,
  stripZeroWidth,
} from '@/adapters/shared/dom-helpers';
import { assertNotCheckoutAction } from '@/adapters/shared/guards';
import { parseZeptoCards, type RawZeptoCard } from '@/adapters/zepto/parser';
import { ZEPTO_SELECTORS } from '@/adapters/zepto/selectors';
import type { FeeRules, Listing, SessionState, StoreId, StoreLocation } from '@/core';
import {
  storeContentRequestSchema,
  type StoreContentRequest,
  type StoreContentResponse,
} from '@/platform/store-bridge';

const LISTENER_FLAG = '__PRICESCOUT_STORE_AGENT_READY__';
const NO_LOCATION_SET_PATTERN =
  /\b(select\s+location|set\s+location|provide\s+your\s+delivery\s+location|choose\s+location|detect\s+my\s+location|add\s+address|enter\s+(?:your\s+)?(?:pin|location|address))\b/i;

// Exclude category navigation bars like Zepto's "All Home Toys Fresh Electronics Mobiles..."
const CATEGORY_NAV_PATTERN = /\b(electronics|mobiles|beauty|fashion|toys|appliances)\b/i;

const AMAZON_UNSERVICEABLE_PATTERN =
  /fresh\s+is\s+not\s+available\s+for\s+(?:this|your)\s+location|no\s+results\s+for\s+your\s+search\s+query\s+in\s+amazon\s+fresh|not\s+(?:currently\s+)?(?:deliver(?:ing|able)|available)\s+.*amazon\s+fresh/i;

function detectAmazonUnserviceable(): string | null {
  const banners = document.querySelectorAll(AMAZON_SELECTORS.unserviceableBanner);
  for (const el of banners) {
    const text = cleanText(el.textContent, 240);
    if (AMAZON_UNSERVICEABLE_PATTERN.test(text)) {
      return text;
    }
  }
  const sample = pageBodySample().slice(0, 3000);
  if (AMAZON_UNSERVICEABLE_PATTERN.test(sample)) {
    return 'Fresh is not available for this location.';
  }
  return null;
}

// Promotional / savings / unit-price labels whose ₹ value must NEVER be read as selling price.
// Allow no space between digits and text (e.g. "₹1OFF" or "₹1.1KOFF" when spans concatenate).
const NON_PRICE_CONTEXT_PATTERN =
  /(?:^|\b|\d|k)(?:off|save|saving|saved|discount|cashback|z-?coins?|coins?|coupon|reward|bonus|earn)\b|\bfree\s+delivery\b|\bper\s+\d*\s*(?:g|gm|kg|ml|l|pc)\b|\/\s*\d*\s*(?:g|gm|kg|ml|l|pc|unit|pack)/i;

const TRAILING_DISCOUNT_SIBLING_PATTERN =
  /^(?:off|discount|cashback|saved|saving|coins?|z-?coins?|bonus|reward|extra|\/\s*\d*\s*[a-z]+|per\s+\d*\s*[a-z]+)$/i;

const LEADING_DISCOUNT_SIBLING_PATTERN =
  /^(?:save|saving|flat|extra|upto|up\s+to|earn|get|cashback|discount|off|saved)$/i;

const SINGLE_PRICE_PATTERN = /^₹\s*[\d,]+(?:\.\d{1,2})?$/;

const ACTION_BUTTON_TEXT_PATTERN =
  /^(add|add to cart|out of stock|sold out|notify(?: me)?|decrease quantity|increase quantity|-\s*\d+\s*\+)$/i;

function cleanText(raw: string | null | undefined, maxLen = 180): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Joins visible descendant text nodes with single spaces so sibling inline/block elements
 * (e.g. BigBasket's <h3><span>Amul</span><span>Taaza...</span></h3>) never glue together.
 */
function extractSpacedText(el: Element | null | undefined, maxLen = 180): string {
  if (!el) return '';
  const parts: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const parentTag = node.parentElement?.tagName.toLowerCase();
    if (parentTag !== 'script' && parentTag !== 'style' && parentTag !== 'svg') {
      const val = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
      if (val.length > 0) parts.push(val);
    }
    node = walker.nextNode();
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function readableElementText(el: Element, maxLen = 200, separator = ' · '): string {
  const inner = (el as HTMLElement).innerText;
  if (inner && inner.trim().length > 0) {
    return inner
      .split(/\n+/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 0)
      .join(separator)
      .slice(0, maxLen);
  }
  return cleanText(el.textContent, maxLen);
}

function pageBodySample(): string {
  return (document.body?.innerText ?? '').slice(0, 5000);
}

function waitForValue<T>(
  read: () => T | null,
  timeoutMs = 8_500,
  intervalMs = 300,
): Promise<T | null> {
  const first = read();
  if (first !== null) return Promise.resolve(first);

  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const timer = window.setInterval(() => {
      const value = read();
      if (value !== null || Date.now() >= deadline) {
        window.clearInterval(timer);
        resolve(value);
      }
    }, intervalMs);
  });
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  );
  if (descriptor?.set) {
    descriptor.set.call(input, value);
  } else {
    input.value = value;
  }
  try {
    input.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: value.length > 0 ? 'insertText' : 'deleteContentBackward',
        data: value.length > 0 ? value : null,
      }),
    );
  } catch {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function readZeptoLocationText(): string {
  const exactTrigger = document.querySelector(
    'button[class*="location-eta__button"]',
  ) as HTMLElement | null;
  if (exactTrigger) {
    const exactText = readElementLocationText(exactTrigger);
    if (exactText && exactText.length >= 2 && !CATEGORY_NAV_PATTERN.test(exactText)) {
      return exactText;
    }
  }
  const dialogBtns = document.querySelectorAll('header button[aria-haspopup="dialog"]');
  for (const btn of dialogBtns) {
    const text = readElementLocationText(btn);
    if (
      text &&
      text.length >= 2 &&
      !CATEGORY_NAV_PATTERN.test(text) &&
      !/\b(cart|login|sign\s*in|profile|account|menu)\b/i.test(text)
    ) {
      return text;
    }
  }

  const candidates = document.querySelectorAll(ZEPTO_SELECTORS.locationButton);
  let fallbackShortLabel = '';
  let fallbackHeaderBtn = '';

  for (const el of candidates) {
    if (el.closest('nav')) continue;
    const aria = cleanText(el.getAttribute('aria-label'), 180);
    const selfText = readableElementText(el, 180);
    const parentText = el.parentElement ? readableElementText(el.parentElement, 220) : '';

    if (CATEGORY_NAV_PATTERN.test(selfText) || CATEGORY_NAV_PATTERN.test(parentText)) {
      continue;
    }

    for (const candidate of [selfText, aria, parentText]) {
      if (!candidate || candidate.length < 4) continue;
      if (/\b[1-9]\d{5}\b/.test(candidate)) {
        return candidate;
      }
    }

    if (
      parentText.length > selfText.length &&
      parentText.length <= 200 &&
      /\b(deliver(?:ing)?\s+to|delivery\s+in|select\s+location|set\s+location|mins?|minutes?)\b/i.test(
        parentText,
      )
    ) {
      if (!fallbackShortLabel || parentText.length > fallbackShortLabel.length) {
        fallbackShortLabel = parentText;
      }
    } else if (
      el.closest('header') &&
      selfText.length >= 3 &&
      selfText.length <= 120 &&
      /\b(select\s+location|set\s+location|deliver(?:ing)?\s+to|home|work|office)\b/i.test(
        selfText,
      )
    ) {
      if (!fallbackShortLabel) {
        fallbackShortLabel = selfText;
      }
    } else if (
      !fallbackHeaderBtn &&
      el.closest('header') &&
      selfText.length >= 3 &&
      selfText.length <= 80 &&
      !/\b(cart|login|sign\s*in|profile|account|menu|search|back|close|super\s*saver|cafe)\b/i.test(
        selfText,
      )
    ) {
      fallbackHeaderBtn = selfText;
    }
  }

  if (fallbackShortLabel) return fallbackShortLabel;
  if (fallbackHeaderBtn) return fallbackHeaderBtn;

  const header = document.querySelector(ZEPTO_SELECTORS.headerRoot);
  if (header) {
    const headerText = readableElementText(header, 220);
    if (
      !CATEGORY_NAV_PATTERN.test(headerText) &&
      (/\b[1-9]\d{5}\b/.test(headerText) ||
        NO_LOCATION_SET_PATTERN.test(headerText) ||
        /delivery\s+in|deliver(?:ing)?\s+to/i.test(headerText))
    ) {
      return headerText;
    }
  }
  return '';
}

function readBlinkitLocationText(): string {
  const el = document.querySelector(BLINKIT_SELECTORS.locationHeader);
  if (!el) return '';
  const raw = readableElementText(el, 260);
  const cutIdx = raw.search(
    /Welcome to blinkit|Please provide your|Detect my location|Search\s+"/i,
  );
  const trimmed = cutIdx > 0 ? raw.slice(0, cutIdx).trim() : raw;
  return trimmed.slice(0, 180);
}

function readElementLocationText(el: Element): string {
  const spaced = stripZeroWidth(extractSpacedText(el, 180));
  const tc = stripZeroWidth(cleanText(el.textContent, 180));
  if (/\b[1-9]\d{5}\b/.test(spaced)) return spaced;
  if (/\b[1-9]\d{5}\b/.test(tc)) return tc;
  return spaced || tc;
}

function getGenericStoreSelectors(storeId: Exclude<StoreId, 'zepto' | 'blinkit'>) {
  switch (storeId) {
    case 'instamart':
      return INSTAMART_SELECTORS;
    case 'bigbasket':
      return BIGBASKET_SELECTORS;
    case 'amazon':
      return AMAZON_SELECTORS;
    case 'flipkart':
      return FLIPKART_SELECTORS;
  }
}

function readLocationTextForStore(storeId: StoreId): string {
  if (storeId === 'zepto') return readZeptoLocationText();
  if (storeId === 'blinkit') return readBlinkitLocationText();
  const selectors = getGenericStoreSelectors(storeId);
  const candidates = document.querySelectorAll(selectors.locationButton);
  let fallbackLabeled = '';
  let fallbackFirst = '';

  for (const el of candidates) {
    if (el.closest('nav')) continue;
    const text = readElementLocationText(el);
    if (!text || text.length < 3 || CATEGORY_NAV_PATTERN.test(text)) continue;
    if (/\b[1-9]\d{5}\b/.test(text)) {
      return text;
    }
    if (
      !fallbackLabeled &&
      (NO_LOCATION_SET_PATTERN.test(text) ||
        /\b(delivery\s+in|deliver(?:ing)?\s+to|location|pincode)\b/i.test(text))
    ) {
      fallbackLabeled = text;
    } else if (!fallbackFirst && el.tagName.toLowerCase() !== 'input') {
      fallbackFirst = text;
    }
  }

  if (storeId === 'instamart') {
    const input = document.querySelector(
      INSTAMART_SELECTORS.locationInput,
    ) as HTMLInputElement | null;
    const val = stripZeroWidth(cleanText(input?.value, 180));
    if (val && /\b[1-9]\d{5}\b/.test(val)) {
      return val;
    }
  }

  return fallbackLabeled || fallbackFirst;
}

function findLocationTrigger(storeId: StoreId): HTMLElement | null {
  if (storeId === 'zepto') {
    const exactLocBtn = document.querySelector(
      'button[class*="location-eta__button"]',
    ) as HTMLElement | null;
    if (exactLocBtn) return exactLocBtn;
    const dialogBtns = document.querySelectorAll('header button[aria-haspopup="dialog"]');
    for (const btn of dialogBtns) {
      const label = cleanText(
        `${btn.textContent ?? ''} ${btn.getAttribute('aria-label') ?? ''}`,
        120,
      );
      if (!/\b(cart|login|sign\s*in|profile|account|menu)\b/i.test(label)) {
        return btn as HTMLElement;
      }
    }
  }
  if (storeId === 'blinkit') {
    const bar = document.querySelector(
      '[class*="LocationBar__Container"], [class*="LocationBar__Subtitle"], [data-test-id="location-bar"]',
    ) as HTMLElement | null;
    if (bar) return bar;
  }
  if (storeId === 'flipkart') {
    const fkTextTrigger = document.querySelector('div.p0qM3H') as HTMLElement | null;
    if (fkTextTrigger) return fkTextTrigger;
    const fkWrapTrigger = document.querySelector('.J0Wg6e') as HTMLElement | null;
    if (fkWrapTrigger) return fkWrapTrigger;
  }

  const triggerSelector =
    storeId === 'zepto'
      ? ZEPTO_SELECTORS.locationButton
      : storeId === 'blinkit'
        ? BLINKIT_SELECTORS.locationHeader
        : getGenericStoreSelectors(storeId).locationButton;

  const triggers = [...document.querySelectorAll(triggerSelector)];
  let chosenTrigger: HTMLElement | null = null;
  let fallbackPinTrigger: HTMLElement | null = null;
  let fallbackDeliverTrigger: HTMLElement | null = null;
  let fallbackSavedLabelTrigger: HTMLElement | null = null;

  for (const el of triggers) {
    if (el.closest('nav')) continue;
    const text = stripZeroWidth(cleanText(el.textContent, 160));
    if (!text || CATEGORY_NAV_PATTERN.test(text)) continue;
    if (NO_LOCATION_SET_PATTERN.test(text)) {
      chosenTrigger = el as HTMLElement;
      break;
    }
    if (!fallbackPinTrigger && /\b[1-9]\d{5}\b/.test(text)) {
      fallbackPinTrigger = el as HTMLElement;
    } else if (
      !fallbackDeliverTrigger &&
      /\b(deliver(?:y|ing)?\s+to|delivery\s+in|pincode)\b/i.test(text)
    ) {
      fallbackDeliverTrigger = el as HTMLElement;
    } else if (
      storeId === 'zepto' &&
      !fallbackSavedLabelTrigger &&
      el.closest('header') &&
      text.length <= 48 &&
      /^(home|work|office|other)(?:\b|\s)/i.test(text) &&
      !/\b(cart|login|sign\s*in|profile|account|menu|toys|fresh)\b/i.test(text)
    ) {
      fallbackSavedLabelTrigger = el as HTMLElement;
    }
  }

  return (
    chosenTrigger ?? fallbackPinTrigger ?? fallbackDeliverTrigger ?? fallbackSavedLabelTrigger
  );
}

function submitFormOrEnter(input: HTMLInputElement): void {
  input.focus();
  const enterInit: KeyboardEventInit = {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  // Always dispatch Enter key events first because React inputs may bind onKeyDown instead of form onSubmit.
  input.dispatchEvent(new KeyboardEvent('keydown', enterInit));
  input.dispatchEvent(new KeyboardEvent('keypress', enterInit));
  input.dispatchEvent(new KeyboardEvent('keyup', enterInit));

  const form = input.closest('form');
  if (form) {
    if (typeof form.requestSubmit === 'function') {
      try {
        form.requestSubmit();
        return;
      } catch {
        // Fall through to submit event.
      }
    }
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }
}

/**
 * Fallback for Flipkart Grocery when the popover refuses to open or ignores synthetic Enter.
 * Fires the exact same public serviceability request the page itself sends (credentials: include,
 * never reads cookies or bypasses login/CAPTCHA) and verifies the returned pincode matches.
 */
async function applyFlipkartPinViaApi(targetPinCode: string): Promise<boolean> {
  if (!/^\d{6}$/.test(targetPinCode) || typeof fetch !== 'function') return false;
  try {
    const res = await fetch(FLIPKART_SELECTORS.serviceabilityUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': 'application/json',
        'x-user-agent': `${navigator.userAgent} FKUA/website/42/website/Desktop`,
      },
      body: JSON.stringify({
        locationContext: { pincode: targetPinCode },
        marketplaceContext: { marketplace: 'GROCERY' },
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as {
      RESPONSE?: { pincode?: string };
      STATUS_CODE?: number;
    };
    return json.STATUS_CODE === 200 && String(json.RESPONSE?.pincode ?? '') === targetPinCode;
  } catch {
    return false;
  }
}

const SUGGESTION_BROAD_TOKENS = new Set([
  'india',
  'tamil',
  'nadu',
  'karnataka',
  'maharashtra',
  'telangana',
  'kerala',
  'chennai',
  'bengaluru',
  'bangalore',
  'mumbai',
  'delhi',
  'hyderabad',
  'kolkata',
  'pune',
  'ahmedabad',
  'jaipur',
  'kochi',
  'noida',
  'gurgaon',
  'gurugram',
  'road',
  'street',
  'floor',
  'block',
  'phase',
  'stage',
  'nagar',
  'colony',
  'avenue',
  'layout',
  'sector',
  'home',
  'work',
  'office',
  'other',
  'near',
  'opp',
  'building',
  'park',
]);

function extractSpecificLocalityTokens(addressText: string | undefined): string[] {
  if (!addressText) return [];
  return [
    ...new Set(
      addressText
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(
          (tok) => tok.length >= 4 && !/^\d+$/.test(tok) && !SUGGESTION_BROAD_TOKENS.has(tok),
        ),
    ),
  ];
}

function findBestLocationSuggestion(
  storeId: StoreId,
  input: HTMLInputElement,
  suggestionSelector: string,
  targetPinCode: string,
  targetAddressText?: string,
): HTMLElement | null {
  const rawOptions = [...document.querySelectorAll(suggestionSelector)];
  const localityTokens = extractSpecificLocalityTokens(targetAddressText);
  const collectMatching = (elements: Element[]) => {
    const pinHits: Array<{ el: HTMLElement; text: string }> = [];
    const locHits: Array<{ el: HTMLElement; text: string }> = [];
    for (const opt of elements) {
      if (opt === input || opt.contains(input)) continue;
      if (opt.closest('nav, header, footer')) continue;
      const aria = cleanText(opt.getAttribute('aria-label'), 80);
      if (/\b(close|back|clear|cancel)\b/i.test(aria)) continue;
      const text = stripZeroWidth(extractSpacedText(opt, 220));
      if (text.length < 6 || text.length > 220) continue;
      if (
        /\b(use current location|detect my location|enable location|add new address|search a new address|saved address)\b/i.test(
          text,
        )
      ) {
        continue;
      }
      if (text.includes(targetPinCode)) {
        pinHits.push({ el: opt as HTMLElement, text });
      } else if (
        localityTokens.length > 0 &&
        // Never match bare single-word saved-address labels like "Home"
        /[,\s]/.test(text) &&
        localityTokens.some((tok) => text.toLowerCase().includes(tok))
      ) {
        locHits.push({ el: opt as HTMLElement, text });
      }
    }
    return { pinHits, locHits };
  };

  let { pinHits: pinMatching, locHits: localityMatching } = collectMatching(rawOptions);
  // Live Zepto renders autocomplete predictions as plain nested <div>s with no ARIA role or hashed class guarantee.
  if (storeId === 'zepto' && pinMatching.length === 0) {
    const dialogPlainNodes = [
      ...document.querySelectorAll(
        '[role="dialog"] div, [role="dialog"] span, [role="dialog"] p',
      ),
    ];
    const dialogMatches = collectMatching(dialogPlainNodes);
    if (dialogMatches.pinHits.length > 0) {
      pinMatching = dialogMatches.pinHits;
    } else if (localityMatching.length === 0) {
      localityMatching = dialogMatches.locHits;
    }
  }

  const matching = pinMatching.length > 0 ? pinMatching : localityMatching;
  if (matching.length === 0) return null;

  // Prefer leaf/deepest matching row items so we never click a modal wrapper that contains multiple rows.
  const deepest = matching.filter(
    ({ el }) => !matching.some((other) => other.el !== el && el.contains(other.el)),
  );
  const candidates = deepest.length > 0 ? deepest : matching;

  if (storeId === 'blinkit') {
    const namedRow = candidates.find(({ text }) => /[a-z]{3,}/i.test(text));
    if (namedRow) return namedRow.el;
  }

  return candidates[0]!.el;
}

type AutoLocationStepFailure = 'no_trigger' | 'no_input' | 'no_suggestion' | 'confirm_missing';

const AUTO_LOCATION_FAILURE_COPY: Readonly<Record<AutoLocationStepFailure, string>> = {
  no_trigger: 'could not find location button',
  no_input: 'could not find PIN search box',
  no_suggestion: 'no matching location suggestion appeared',
  confirm_missing: 'could not click Confirm & Continue',
};

async function tryAutoSelectLocationDetailed(
  storeId: StoreId,
  targetPinCode: string,
  targetAddressText?: string,
): Promise<{ ok: boolean; reason?: AutoLocationStepFailure }> {
  if (!/^\d{6}$/.test(targetPinCode)) return { ok: false, reason: 'no_input' };

  const selectors = getStoreSelectors(storeId);
  const inputSelector = selectors.locationInput;
  const suggestionSelector = selectors.locationSuggestion;

  let input = document.querySelector(inputSelector) as HTMLInputElement | null;
  let clickedTrigger = false;

  if (!input) {
    const trigger = findLocationTrigger(storeId);
    if (!trigger) {
      return { ok: false, reason: 'no_trigger' };
    }
    assertNotCheckoutAction(trigger.textContent ?? 'location');
    trigger.click();
    clickedTrigger = true;
    input = await waitForValue(
      () => document.querySelector(inputSelector) as HTMLInputElement | null,
      storeId === 'amazon' ? 3_500 : 2_500,
      200,
    );
  }

  if (!input) {
    return { ok: false, reason: clickedTrigger ? 'no_input' : 'no_trigger' };
  }

  // Clear any pre-filled PIN (e.g. Flipkart input.gDxKQ1 holds "600063") before typing the new PIN.
  input.focus();
  setReactInputValue(input, '');
  await new Promise((resolve) => setTimeout(resolve, 40));
  setReactInputValue(input, targetPinCode);
  input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0' }));
  await new Promise((resolve) => setTimeout(resolve, 100));

  const matchEl = await waitForValue(
    () =>
      findBestLocationSuggestion(
        storeId,
        input,
        suggestionSelector,
        targetPinCode,
        targetAddressText,
      ),
    storeId === 'amazon' || storeId === 'flipkart' ? 600 : 3_500,
    200,
  );

  if (!matchEl) {
    if (storeId === 'amazon') {
      const applyBtn = document.querySelector(
        AMAZON_SELECTORS.locationApply,
      ) as HTMLElement | null;
      if (applyBtn) {
        assertNotCheckoutAction(applyBtn);
        applyBtn.click();
      } else {
        submitFormOrEnter(input);
      }
      // Wait for Amazon's second confirmation step (#GLUXZipConfirmationValue / Done button).
      const doneBtn = await waitForValue(
        () => {
          const btn = document.querySelector(
            AMAZON_SELECTORS.locationDone,
          ) as HTMLElement | null;
          if (btn && (btn as HTMLButtonElement).offsetParent !== null) return btn;
          const confirmed = cleanText(
            document.querySelector(AMAZON_SELECTORS.locationConfirmValue)?.textContent,
            40,
          );
          if (confirmed.includes(targetPinCode)) {
            return btn ?? (document.querySelector('#GLUXConfirmClose') as HTMLElement | null);
          }
          return null;
        },
        3_000,
        200,
      );
      if (doneBtn) {
        assertNotCheckoutAction(doneBtn);
        doneBtn.click();
        await new Promise((resolve) => setTimeout(resolve, 900));
      } else {
        // Fallback: submit the PIN input directly if Apply didn't advance the modal.
        submitFormOrEnter(input);
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      return { ok: true };
    }
    if (storeId === 'flipkart') {
      submitFormOrEnter(input);
      await new Promise((resolve) => setTimeout(resolve, 800));
      return { ok: true };
    }
    return { ok: false, reason: 'no_suggestion' };
  }
  assertNotCheckoutAction(matchEl.textContent ?? '');
  matchEl.click();

  // Zepto opens a separate "Location Information" map overlay whose "Confirm & Continue"
  // button (aria-label="Confirm Action") may take several seconds to mount & enable.
  const findEnabledConfirmButton = (): HTMLElement | null => {
    const isEnabled = (el: Element): boolean =>
      !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';
    if (storeId === 'zepto') {
      const directConfirm = document.querySelector(
        ZEPTO_SELECTORS.locationConfirm,
      ) as HTMLElement | null;
      if (directConfirm && isEnabled(directConfirm)) return directConfirm;
    }
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (!isEnabled(btn)) continue;
      const label = cleanText(btn.textContent, 60);
      const aria = cleanText(btn.getAttribute('aria-label'), 60);
      if (
        /^(confirm(\s*&\s*continue|\s+location|\s+address)?|use this location|done)$/i.test(
          label,
        ) ||
        /^confirm\s+action$/i.test(aria)
      ) {
        return btn as HTMLElement;
      }
    }
    return null;
  };

  const confirmBtn = await waitForValue(
    findEnabledConfirmButton,
    storeId === 'zepto' ? 9_000 : 1_500,
    250,
  );

  if (confirmBtn) {
    assertNotCheckoutAction(
      confirmBtn.textContent ?? confirmBtn.getAttribute('aria-label') ?? '',
    );
    confirmBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (storeId === 'zepto') {
      // Retry once if the map overlay stayed open while zmaps finished binding its handler.
      const stillOpen = findEnabledConfirmButton();
      if (stillOpen) {
        assertNotCheckoutAction(
          stillOpen.textContent ?? stillOpen.getAttribute('aria-label') ?? '',
        );
        stillOpen.click();
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
  } else if (storeId === 'zepto') {
    return { ok: false, reason: 'confirm_missing' };
  } else {
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  return { ok: true };
}

/**
 * Automatically fills a guest location / PIN-code prompt across supported stores using the
 * user's provided PIN code (never touches login, OTP, saved account addresses, or checkout).
 */
export async function tryAutoSelectLocation(
  storeId: StoreId,
  targetPinCode: string,
  targetAddressText?: string,
): Promise<boolean> {
  const result = await tryAutoSelectLocationDetailed(
    storeId,
    targetPinCode,
    targetAddressText,
  );
  return result.ok;
}

function detectBlinkitWebMcpAvailable(): boolean {
  const docAny = document as unknown as {
    modelContext?: { registerTool?: unknown; callTool?: unknown };
  };
  const navAny = navigator as unknown as {
    modelContext?: { registerTool?: unknown; callTool?: unknown };
  };
  return Boolean(docAny.modelContext || navAny.modelContext);
}

function countActionTextNodes(container: Element, limit = 3): number {
  let count = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const val = (node.nodeValue ?? '').trim();
    if (val.length >= 3 && val.length <= 16 && ACTION_BUTTON_TEXT_PATTERN.test(val)) {
      count += 1;
      if (count >= limit) return count;
    }
    node = walker.nextNode();
  }
  return count;
}

function findSemanticProductCards(rootSelector: string): Element[] {
  const root = document.querySelector(rootSelector) ?? document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seenCards = new Set<Element>();
  const cards: Element[] = [];
  const MAX_CARDS = 40;

  let textNode = walker.nextNode();
  while (textNode && cards.length < MAX_CARDS) {
    const raw = (textNode.nodeValue ?? '').trim();
    if (raw.length >= 3 && raw.length <= 16 && ACTION_BUTTON_TEXT_PATTERN.test(raw)) {
      const parentEl = textNode.parentElement;
      if (parentEl && !parentEl.closest('header, nav, footer, aside, script, style')) {
        let current: Element | null = parentEl.parentElement;
        let bestCard: Element | null = null;
        for (let depth = 0; depth < 6 && current && current !== document.body; depth += 1) {
          if (current.closest('header, nav, footer')) break;
          const text = cleanText(current.textContent, 500);
          if (text.length > 480) break;
          const actionCount = countActionTextNodes(current, 3);
          if (actionCount > 2) break;
          const hasPrice = /₹\s*[\d,]+/.test(text);
          const hasImg = current.querySelector('img') !== null;
          if (hasPrice && hasImg && text.length >= 12) {
            bestCard = current;
          } else if (hasPrice && text.length >= 15 && !bestCard) {
            bestCard = current;
          }
          current = current.parentElement;
        }
        if (bestCard && !seenCards.has(bestCard)) {
          seenCards.add(bestCard);
          cards.push(bestCard);
        }
      }
    }
    textNode = walker.nextNode();
  }

  return cards;
}

/**
 * Checks whether a price DOM element belongs to a discount / savings / unit-price badge
 * such as "₹1 OFF", "₹1.1K OFF", "SAVE ₹20", "Earn ₹5", or "₹8 / 100 ml".
 * Safely ignores multi-price row wrappers that hold selling price + MRP + discount badge together.
 */
function isDiscountOrUnitPriceContext(el: Element, cardRoot: Element): boolean {
  const selfText = cleanText(el.textContent, 80);
  if (NON_PRICE_CONTEXT_PATTERN.test(selfText)) {
    return true;
  }

  const nextText = cleanText(el.nextElementSibling?.textContent, 32);
  if (nextText && TRAILING_DISCOUNT_SIBLING_PATTERN.test(nextText)) {
    return true;
  }

  const prevText = cleanText(el.previousElementSibling?.textContent, 32);
  if (prevText && LEADING_DISCOUNT_SIBLING_PATTERN.test(prevText)) {
    return true;
  }

  let cursor: Element | null = el.parentElement;
  for (let depth = 0; depth < 2 && cursor && cursor !== cardRoot; depth += 1) {
    const text = cleanText(cursor.textContent, 80);
    const rupeeCount = (text.match(/₹/g) ?? []).length;
    // Strip percentage discounts (e.g. "16% OFF") so Instamart selling prices like "₹42" are kept.
    const textWithoutPctOff = text.replace(/\b\d+(?:\.\d+)?\s*%\s*off\b/gi, ' ');
    // Only treat an ancestor as a discount-badge wrapper when it holds at most one ₹ amount;
    // otherwise it may be a shared price row containing ₹21 + ₹22 + ₹1 OFF together.
    if (
      rupeeCount <= 1 &&
      text.length <= 48 &&
      NON_PRICE_CONTEXT_PATTERN.test(textWithoutPctOff)
    ) {
      return true;
    }
    cursor = cursor.parentElement;
  }
  return false;
}

function isElementStrikethrough(el: Element, cardRoot: Element): boolean {
  let cursor: Element | null = el;
  for (let depth = 0; depth < 2 && cursor && cursor !== cardRoot; depth += 1) {
    const tag = cursor.tagName.toLowerCase();
    const style = window.getComputedStyle(cursor);
    if (tag === 'del' || tag === 's' || style.textDecorationLine.includes('line-through')) {
      return true;
    }
    cursor = cursor.parentElement;
  }
  return false;
}

/**
 * Extracts genuine selling price and struck-through MRP from a product card while:
 * - handling split sibling text nodes (e.g. Zepto's <span><span>₹</span><span>21</span></span>), and
 * - skipping discount badges (e.g. Zepto's <span>₹1</span><span>OFF</span> or <span>₹1.1K</span><span>OFF</span>).
 */
export function extractCardPrices(card: Element): {
  sellingPriceText?: string;
  mrpText?: string;
} {
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_ELEMENT);
  let selling: string | undefined;
  let mrp: string | undefined;

  let node = walker.nextNode();
  while (node) {
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag !== 'script' && tag !== 'style' && tag !== 'svg') {
      const text = cleanText(el.textContent, 32);
      if (SINGLE_PRICE_PATTERN.test(text)) {
        // Pick only the innermost element matching a single price (so split ₹ + 21 spans match on their wrapper, not on a bigger ancestor).
        let childHasPrice = false;
        for (const child of el.children) {
          if (SINGLE_PRICE_PATTERN.test(cleanText(child.textContent, 32))) {
            childHasPrice = true;
            break;
          }
        }
        if (!childHasPrice && !isDiscountOrUnitPriceContext(el, card)) {
          if (isElementStrikethrough(el, card)) {
            if (!mrp) mrp = text;
          } else if (!selling) {
            selling = text;
          }
        }
      }
    }
    node = walker.nextNode();
  }

  return { sellingPriceText: selling, mrpText: mrp };
}

const BAD_IMAGE_ALT_PATTERN =
  /^(product|image|item|offer|badge|icon|ad|sponsored|banner)$|\.(?:png|jpe?g|webp|svg|gif)$/i;

function pickProductImage(
  node: Element,
  selector: string,
): {
  img: HTMLImageElement | null;
  alt: string | undefined;
} {
  const imgs = [...node.querySelectorAll(selector)] as HTMLImageElement[];
  for (const img of imgs) {
    const rawAlt = cleanText(img.alt, 180);
    if (rawAlt.length >= 3 && !BAD_IMAGE_ALT_PATTERN.test(rawAlt)) {
      return { img, alt: rawAlt };
    }
  }
  const fallback = imgs.find((i) => !/\.svg$|icon/i.test(i.alt ?? '')) ?? imgs[0] ?? null;
  return { img: fallback, alt: undefined };
}

function extractCardTextLines(card: Element): string[] {
  const inner = (card as HTMLElement).innerText;
  if (inner && inner.trim().length > 0) {
    return inner
      .split(/\n+/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 0);
  }
  // Background/unfocused windows can occasionally yield empty innerText; fall back to text nodes.
  const out: string[] = [];
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && out.length < 40) {
    const val = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
    if (val.length > 0) out.push(val);
    node = walker.nextNode();
  }
  return out;
}

function inferCardTitle(card: Element, imgAlt: string | undefined): string | undefined {
  // Prefer visible card text over img[alt] because Blinkit sometimes truncates img[alt]
  // and Zepto sponsored cards include non-title images like "Ad icon.png".
  const lines = extractCardTextLines(card).filter((line) => line.length >= 3);

  for (const line of lines) {
    if (ACTION_BUTTON_TEXT_PATTERN.test(line)) continue;
    // Skip bare numbers, split currency digits ("121", "80", "1,499"), symbols, and rating counts ("64.9k").
    if (!/[a-z]/i.test(line)) continue;
    if (/^\(?[\d,.]+\s*[km]?\)?$/i.test(line)) continue;
    if (/^(?:₹\s*[\d,.]+k?|\d+\s*%\s*off|off|save|extra|flat|mrp|\s|[·|\-/])+$/i.test(line)) {
      continue;
    }
    if (NON_PRICE_CONTEXT_PATTERN.test(line) && line.length <= 32) continue;
    if (/^\d+\s*%\s*off$/i.test(line)) continue;
    if (/^\d+\s*(mins?|minutes?|hrs?)$/i.test(line)) continue;
    if (/^\d+(?:\.\d+)?\s*\([\d.]+k?m?\)$/i.test(line)) continue;
    if (
      /^(ad|sponsored|bestseller|new|buy again|no maida|0% maida|flat \d+% cashback)$/i.test(
        line,
      )
    ) {
      continue;
    }
    if (/^\d+(?:\.\d+)?\s*(g|gm|gms|kg|ml|l|ltr|pc|pcs|pack|dozen)$/i.test(line)) continue;
    if (BAD_IMAGE_ALT_PATTERN.test(line)) continue;
    return line.slice(0, 180);
  }
  if (imgAlt && imgAlt.trim().length >= 3 && !BAD_IMAGE_ALT_PATTERN.test(imgAlt.trim())) {
    return imgAlt.trim();
  }
  return undefined;
}

function inferPackLine(card: Element): string | undefined {
  const lines = extractCardTextLines(card).filter((line) => line.length <= 40);
  let fallbackCountLine: string | undefined;

  for (const line of lines) {
    const parsed = parsePackFromText(line);
    if (!parsed) continue;
    // Prefer weight/volume lines (e.g. "50 g") over title count hints like "(4 Pieces)".
    if (
      parsed.unit === 'g' ||
      parsed.unit === 'kg' ||
      parsed.unit === 'ml' ||
      parsed.unit === 'l'
    ) {
      return line;
    }
    if (!fallbackCountLine) {
      fallbackCountLine = line;
    }
  }
  return fallbackCountLine;
}

function isCardOutOfStock(card: Element): boolean {
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const val = (node.nodeValue ?? '').trim();
    if (
      val.length >= 5 &&
      val.length <= 25 &&
      /\b(sold out|out of stock|notify)\b/i.test(val)
    ) {
      return true;
    }
    node = walker.nextNode();
  }
  return false;
}

export function readZeptoCardsFromDom(): RawZeptoCard[] {
  const explicit = [...document.querySelectorAll(ZEPTO_SELECTORS.productCard)];
  const nodes =
    explicit.length > 0 ? explicit : findSemanticProductCards(ZEPTO_SELECTORS.mainRoot);
  const out: RawZeptoCard[] = [];

  for (const node of nodes.slice(0, 40)) {
    const anchor =
      node instanceof HTMLAnchorElement
        ? node
        : (node.closest('a') ?? node.querySelector('a'));
    const { img, alt: imgAlt } = pickProductImage(node, ZEPTO_SELECTORS.productImage);
    const titleEl = node.querySelector(ZEPTO_SELECTORS.productTitle);
    const priceEl = node.querySelector(ZEPTO_SELECTORS.sellingPrice);
    const mrpEl = node.querySelector(ZEPTO_SELECTORS.mrpPrice);
    const packEl = node.querySelector(ZEPTO_SELECTORS.packSize);
    const inferredPrices = extractCardPrices(node);
    const title =
      titleEl?.textContent?.trim() || inferCardTitle(node, imgAlt) || imgAlt || undefined;
    const packText =
      (packEl?.textContent?.trim() && parsePackFromText(packEl.textContent)
        ? packEl.textContent.trim()
        : undefined) ?? inferPackLine(node);

    const explicitPriceText =
      priceEl && !isDiscountOrUnitPriceContext(priceEl, node)
        ? priceEl.textContent?.trim()
        : undefined;

    out.push({
      href: anchor?.getAttribute('href') ?? window.location.href,
      title,
      imageAlt: imgAlt,
      imageUrl: img?.src || undefined,
      sellingPriceText: explicitPriceText || inferredPrices.sellingPriceText || undefined,
      mrpText: mrpEl?.textContent?.trim() || inferredPrices.mrpText || undefined,
      packText,
      cardText: readableElementText(node, 400, ' '),
      isOutOfStock: isCardOutOfStock(node),
      offerTexts: [],
    });
  }

  return out;
}

export function readBlinkitCardsFromDom(): RawBlinkitCard[] {
  const explicit = [...document.querySelectorAll(BLINKIT_SELECTORS.productCard)].filter(
    (el) => {
      // Guard div[role="button"][id] matches so only numeric Blinkit product cards are kept.
      if (
        el.matches('div[role="button"][id]') &&
        !el.matches('a, [data-test-id="plp-product"]')
      ) {
        return /^\d{3,}$/.test(el.id);
      }
      return true;
    },
  );
  const nodes =
    explicit.length > 0 ? explicit : findSemanticProductCards(BLINKIT_SELECTORS.mainRoot);
  const out: RawBlinkitCard[] = [];

  for (const node of nodes.slice(0, 40)) {
    const anchor =
      node instanceof HTMLAnchorElement
        ? node
        : (node.closest('a') ?? node.querySelector('a'));
    const { img, alt: imgAlt } = pickProductImage(node, BLINKIT_SELECTORS.productImage);
    const titleEl = node.querySelector(BLINKIT_SELECTORS.productTitle);
    const inferredPrices = extractCardPrices(node);
    const title =
      titleEl?.textContent?.trim() || inferCardTitle(node, imgAlt) || imgAlt || undefined;
    const idHost = node.closest('[id]');
    const numericId =
      node.id && /^\d{3,}$/.test(node.id)
        ? node.id
        : idHost?.id && /^\d{3,}$/.test(idHost.id)
          ? idHost.id
          : undefined;
    const href =
      anchor?.getAttribute('href') ??
      (numericId
        ? `${BLINKIT_SELECTORS.baseUrl}/prn/item/prid/${numericId}`
        : window.location.href);

    out.push({
      href,
      productId: numericId,
      title,
      imageAlt: imgAlt,
      imageUrl: img?.src || undefined,
      sellingPriceText: inferredPrices.sellingPriceText,
      mrpText: inferredPrices.mrpText,
      packText: inferPackLine(node),
      cardText: readableElementText(node, 400, ' '),
      isOutOfStock: isCardOutOfStock(node),
      offerTexts: [],
    });
  }

  return out;
}

function getStoreDisplayName(storeId: StoreId): string {
  switch (storeId) {
    case 'zepto':
      return 'Zepto';
    case 'blinkit':
      return 'Blinkit';
    case 'instamart':
      return 'Swiggy Instamart';
    case 'bigbasket':
      return 'BigBasket';
    case 'amazon':
      return 'Amazon.in';
    case 'flipkart':
      return 'Flipkart';
  }
}

function getStoreSelectors(storeId: StoreId) {
  switch (storeId) {
    case 'zepto':
      return ZEPTO_SELECTORS;
    case 'blinkit':
      return BLINKIT_SELECTORS;
    case 'instamart':
      return INSTAMART_SELECTORS;
    case 'bigbasket':
      return BIGBASKET_SELECTORS;
    case 'amazon':
      return AMAZON_SELECTORS;
    case 'flipkart':
      return FLIPKART_SELECTORS;
  }
}

function readExistingCartItemCount(storeId: StoreId): number {
  const selectors = getStoreSelectors(storeId);
  const el = document.querySelector(selectors.cartBadge);
  if (!el) return 0;
  const text = cleanText(el.textContent, 60);
  if (/\bempty\b/i.test(text)) return 0;
  const match = text.match(/\b(\d{1,2})\s*(?:items?|in cart)?\b/i);
  if (!match?.[1]) return 0;
  const count = Number.parseInt(match[1], 10);
  return Number.isFinite(count) && count >= 0 && count <= 99 ? count : 0;
}

function extractDistinctLinkIds(container: Element, pattern: RegExp): string[] {
  const ids = new Set<string>();
  const links = container.querySelectorAll('a[href]');
  for (const a of links) {
    const match = (a.getAttribute('href') ?? '').match(pattern);
    if (match?.[1]) ids.add(match[1]);
  }
  return [...ids];
}

function liftCardContainer(
  el: Element,
  idPattern: RegExp,
  requirePriceOrBadge: (text: string, node: Element) => boolean,
): Element {
  let current: Element | null = el;
  for (let depth = 0; depth < 6 && current && current !== document.body; depth += 1) {
    if (current.closest('header, nav, footer')) break;
    const text = cleanText(current.textContent, 600);
    if (text.length > 560) break;
    if (extractDistinctLinkIds(current, idPattern).length > 1) break;
    if (requirePriceOrBadge(text, current)) {
      return current;
    }
    current = current.parentElement;
  }
  return el;
}

function hasVerifiedInstamartSoldOutBadge(container: Element): boolean {
  const badges = container.querySelectorAll(INSTAMART_SELECTORS.soldOutBadge);
  for (const badge of badges) {
    if (/\b(sold\s*out|out\s*of\s*stock|notify)\b/i.test(cleanText(badge.textContent, 40))) {
      return true;
    }
  }
  return false;
}

function hasCssBeforeRupee(el: Element): boolean {
  try {
    const content = window.getComputedStyle(el, '::before').content;
    return Boolean(content && (content.includes('₹') || /\\?20b9/i.test(content)));
  } catch {
    return false;
  }
}

function collectInstamartCardsByPriceFallback(): Element[] {
  const root = document.querySelector(INSTAMART_SELECTORS.mainRoot) ?? document.body;
  const priceAnchors: Element[] = [...root.querySelectorAll(INSTAMART_SELECTORS.sellingPrice)];
  if (priceAnchors.length === 0) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && priceAnchors.length < 80) {
      const val = (node.nodeValue ?? '').trim();
      if (val.includes('₹')) {
        const parent = node.parentElement;
        if (parent && !parent.closest('header, nav, footer, aside, script, style')) {
          const nearText = cleanText(parent.textContent, 24);
          const wrapText = cleanText(parent.parentElement?.textContent, 32);
          if (/₹\s*[\d,]+/.test(nearText) || /₹\s*[\d,]+/.test(wrapText)) {
            priceAnchors.push(parent);
          }
        }
      }
      node = walker.nextNode();
    }
  }
  if (priceAnchors.length === 0) {
    // Live Instamart injects "₹" solely via CSS ::before { content: "\20B9"; }.
    for (const el of root.querySelectorAll('div, span')) {
      if (el.children.length > 0 || priceAnchors.length >= 80) continue;
      if (el.closest('header, nav, footer, aside')) continue;
      const raw = cleanText(el.textContent, 20);
      if (/^\d[\d,]*(?:\.\d{1,2})?$/.test(raw) && hasCssBeforeRupee(el)) {
        priceAnchors.push(el);
      }
    }
  }

  const seen = new Set<Element>();
  const out: Element[] = [];
  for (const anchor of priceAnchors) {
    if (anchor.closest('header, nav, footer, aside')) continue;
    let current: Element | null = anchor.parentElement;
    let best: Element | null = null;
    for (let depth = 0; depth < 7 && current && current !== document.body; depth += 1) {
      if (current.closest('header, nav, footer')) break;
      const text = cleanText(current.textContent, 780);
      if (text.length > 760) break;
      if (
        /\b(free\s+delivery|orders?\s+above|minimum\s+order|apply\s+coupon)\b/i.test(text) &&
        text.length < 120
      ) {
        break;
      }
      const hasAlphaTitle = /[a-z]{3,}/i.test(text.replace(/₹\s*[\d,.]+/g, ' '));
      const hasImg = current.querySelector('img') !== null;
      if (hasAlphaTitle && hasImg && text.length >= 16) {
        best = current;
        break;
      }
      if (hasAlphaTitle && text.length >= 24 && !best) {
        best = current;
      }
      current = current.parentElement;
    }
    if (best && !seen.has(best)) {
      seen.add(best);
      out.push(best);
    }
  }
  return out;
}

function collectInstamartCards(): Element[] {
  const explicit = [...document.querySelectorAll(INSTAMART_SELECTORS.productCard)];
  if (explicit.length > 0) return explicit;
  const titles = [...document.querySelectorAll(INSTAMART_SELECTORS.productTitleExact)];
  if (titles.length > 0) {
    const seen = new Set<Element>();
    const out: Element[] = [];
    for (const titleEl of titles) {
      let current: Element | null = titleEl.parentElement;
      let pricedWithImg: Element | null = null;
      let pricedOnly: Element | null = null;
      let soldOutOnly: Element | null = null;
      for (let depth = 0; depth < 8 && current && current !== document.body; depth += 1) {
        if (current.closest('header, nav, footer')) break;
        const text = cleanText(current.textContent, 780);
        if (text.length > 760) break;
        if (current.querySelectorAll(INSTAMART_SELECTORS.productTitleExact).length > 1) break;
        const hasPrice =
          /₹\s*[\d,]+/.test(text) ||
          current.querySelector(INSTAMART_SELECTORS.sellingPrice) !== null;
        if (hasPrice) {
          if (current.querySelector('img')) {
            pricedWithImg = current;
            break;
          }
          if (!pricedOnly) pricedOnly = current;
        } else if (!soldOutOnly && hasVerifiedInstamartSoldOutBadge(current)) {
          soldOutOnly = current;
        }
        current = current.parentElement;
      }
      const best = pricedWithImg ?? pricedOnly ?? soldOutOnly;
      if (best && !seen.has(best)) {
        seen.add(best);
        out.push(best);
      }
    }
    if (out.length > 0) return out;
  }
  const byPrice = collectInstamartCardsByPriceFallback();
  if (byPrice.length > 0) return byPrice;
  return findSemanticProductCards(INSTAMART_SELECTORS.mainRoot);
}

function collectDeduplicatedProductCards(
  storeId: 'bigbasket' | 'flipkart',
  rawNodes: Element[],
): Element[] {
  const idPattern = storeId === 'bigbasket' ? /\/pd\/(\d+)/i : /\/p\/([a-zA-Z0-9]+)/i;
  const hasPayload = (text: string, node: Element) =>
    /₹\s*[\d,]+/.test(text) ||
    (storeId === 'flipkart' &&
      node.querySelector(FLIPKART_SELECTORS.notDeliverableBadge) !== null);
  const seen = new Set<Element>();
  const out: Element[] = [];

  for (const raw of rawNodes) {
    if (raw.closest('header, nav, footer')) continue;
    // Skip outer container wrappers that hold multiple distinct products.
    if (extractDistinctLinkIds(raw, idPattern).length > 1) continue;
    const lifted =
      raw.tagName.toLowerCase() === 'a' || !hasPayload(cleanText(raw.textContent, 560), raw)
        ? liftCardContainer(raw, idPattern, hasPayload)
        : raw;
    if (seen.has(lifted)) continue;
    seen.add(lifted);
    out.push(lifted);
  }
  return out;
}

export function readGenericStoreCardsFromDom(storeId: StoreId) {
  const selectors = getStoreSelectors(storeId);
  let nodes: Element[];
  if (storeId === 'instamart') {
    nodes = collectInstamartCards();
  } else {
    const explicit = [...document.querySelectorAll(selectors.productCard)];
    if (storeId === 'bigbasket' || storeId === 'flipkart') {
      const deduped = collectDeduplicatedProductCards(storeId, explicit);
      nodes = deduped.length > 0 ? deduped : findSemanticProductCards(selectors.mainRoot);
    } else {
      nodes = explicit.length > 0 ? explicit : findSemanticProductCards(selectors.mainRoot);
    }
  }

  const out: Array<RawInstamartCard & RawBigBasketCard & RawAmazonCard & RawFlipkartCard> = [];

  for (const node of nodes.slice(0, 40)) {
    const anchor =
      node instanceof HTMLAnchorElement
        ? node
        : (node.closest('a') ??
          node.querySelector('a[href*="/pd/"], a[href*="/p/"], a[href*="/dp/"], a'));
    const { img, alt: imgAlt } = pickProductImage(node, 'img');
    const inferredPrices = extractCardPrices(node);
    const asin = node.getAttribute('data-asin') || undefined;
    const dataId = node.getAttribute('data-id') || undefined;
    const rawInner = readableElementText(node, 480, ' ');
    const rawSpaced = extractSpacedText(node, 480);
    // In background/hidden tabs Instamart's innerText can drop price siblings while textContent retains text.
    const cardText =
      storeId === 'instamart' &&
      (!/₹\s*[\d,]/.test(rawInner) || rawInner.length < rawSpaced.length * 0.7)
        ? rawSpaced
        : rawInner;

    let title: string | undefined;
    let sellingPriceText = inferredPrices.sellingPriceText;
    let mrpText = inferredPrices.mrpText;
    let packText = inferPackLine(node);
    let isOutOfStock = isCardOutOfStock(node);
    let isNotDeliverable = false;

    if (storeId === 'instamart') {
      title =
        extractSpacedText(node.querySelector(INSTAMART_SELECTORS.productTitleExact), 180) ||
        inferCardTitle(node, imgAlt) ||
        imgAlt ||
        undefined;
      const sellingPriceEl = node.querySelector(INSTAMART_SELECTORS.sellingPrice);
      if (!sellingPriceText) {
        const sp = cleanText(sellingPriceEl?.textContent, 24);
        const spMatch = sp.match(/₹?\s*[\d,]+(?:\.\d{1,2})?/);
        if (spMatch?.[0] && /\d/.test(spMatch[0])) {
          sellingPriceText = spMatch[0].trim().startsWith('₹')
            ? spMatch[0].trim()
            : `₹${spMatch[0].trim()}`;
        } else {
          // Fallback for renamed classes where "₹" is rendered only via CSS ::before.
          for (const el of node.querySelectorAll('div, span')) {
            if (el.children.length > 0) continue;
            const raw = cleanText(el.textContent, 20);
            if (
              /^\d[\d,]*(?:\.\d{1,2})?$/.test(raw) &&
              hasCssBeforeRupee(el) &&
              !isElementStrikethrough(el, node)
            ) {
              sellingPriceText = `₹${raw}`;
              break;
            }
          }
        }
      }
      // Live Instamart MRP siblings also render "₹" via CSS ::before and may carry aria-hidden.
      if (!mrpText) {
        const strikeEls = node.querySelectorAll('del, s, [style*="line-through"], div, span');
        for (const el of strikeEls) {
          if (el.children.length > 1) continue;
          if (sellingPriceEl && (el === sellingPriceEl || sellingPriceEl.contains(el)))
            continue;
          const raw = cleanText(el.textContent, 24);
          if (!/^₹?\s*[\d,]+(?:\.\d{1,2})?$/.test(raw)) continue;
          if (isElementStrikethrough(el, node)) {
            const num = raw.replace(/^₹\s*/, '').trim();
            if (num && /\d/.test(num)) {
              mrpText = `₹${num}`;
              break;
            }
          }
        }
      }
      if (!packText) {
        const fallbackPack = parsePackFromText(rawSpaced);
        if (fallbackPack) {
          packText = `${fallbackPack.packSize} ${fallbackPack.unit}`;
        }
      }
      if (hasVerifiedInstamartSoldOutBadge(node)) {
        isOutOfStock = true;
      }
    } else if (storeId === 'bigbasket') {
      const brandEl = node.querySelector(BIGBASKET_SELECTORS.productBrand);
      const titleEl = node.querySelector(BIGBASKET_SELECTORS.productTitle);
      const brand = extractSpacedText(brandEl, 60);
      let name = '';
      if (titleEl) {
        const clone = titleEl.cloneNode(true) as Element;
        for (const extra of clone.querySelectorAll(
          `${BIGBASKET_SELECTORS.packSize}, [class*="Rating" i], [class*="Review" i]`,
        )) {
          extra.remove();
        }
        name = extractSpacedText(clone, 180);
      }
      // Remove leading glued brand or ratings before combining cleanly with a space.
      if (brand && name) {
        const normBrand = brand.toLowerCase();
        const normName = name.toLowerCase();
        title = normName.startsWith(normBrand)
          ? name.slice(0, brand.length).trim() +
            (name.slice(brand.length).startsWith(' ') ? '' : ' ') +
            name.slice(brand.length).trim()
          : `${brand} ${name}`;
      } else {
        title = name || inferCardTitle(node, imgAlt) || imgAlt || undefined;
      }
      const sp = cleanText(
        node.querySelector(BIGBASKET_SELECTORS.sellingPrice)?.textContent,
        24,
      );
      const mp = cleanText(node.querySelector(BIGBASKET_SELECTORS.mrpPrice)?.textContent, 24);
      const pk = extractSpacedText(node.querySelector(BIGBASKET_SELECTORS.packSize), 40);
      if (sp && /\d/.test(sp)) sellingPriceText = sp;
      if (mp && /\d/.test(mp)) mrpText = mp;
      if (pk && parsePackFromText(pk)) packText = pk;
    } else if (storeId === 'flipkart') {
      const attrTitle = cleanText(
        node.querySelector('a[title], div[title]')?.getAttribute('title'),
        180,
      );
      title = attrTitle || inferCardTitle(node, imgAlt) || imgAlt || undefined;
      const sp = cleanText(
        node.querySelector(FLIPKART_SELECTORS.sellingPrice)?.textContent,
        24,
      );
      const mp = cleanText(node.querySelector(FLIPKART_SELECTORS.mrpPrice)?.textContent, 24);
      const pk = extractSpacedText(node.querySelector(FLIPKART_SELECTORS.packSize), 40);
      if (sp && /\d/.test(sp)) sellingPriceText = sp.startsWith('₹') ? sp : `₹${sp}`;
      if (mp && /\d/.test(mp)) mrpText = mp.startsWith('₹') ? mp : `₹${mp}`;
      if (pk && parsePackFromText(pk)) packText = pk;
      const badge = cleanText(
        node.querySelector(FLIPKART_SELECTORS.notDeliverableBadge)?.textContent,
        60,
      );
      const disabledPack = node.querySelector('button.dSM5Ub:disabled') !== null;
      const hasAddBtn = [...node.querySelectorAll('button, [role="button"]')].some((b) =>
        /^add(\s+item|\s+to\s+cart)?$/i.test(cleanText(b.textContent, 24)),
      );
      if (
        /not\s+deliverable/i.test(badge) ||
        /\bnot\s+deliverable\b/i.test(cardText) ||
        (disabledPack && !hasAddBtn)
      ) {
        isNotDeliverable = true;
      }
    } else if (storeId === 'amazon') {
      const titleEl = node.querySelector(AMAZON_SELECTORS.productTitle);
      title =
        extractSpacedText(titleEl, 180) || inferCardTitle(node, imgAlt) || imgAlt || undefined;
      const sp = cleanText(node.querySelector(AMAZON_SELECTORS.sellingPrice)?.textContent, 24);
      const mp = cleanText(node.querySelector(AMAZON_SELECTORS.mrpPrice)?.textContent, 24);
      if (sp && /\d/.test(sp)) sellingPriceText = sp;
      if (mp && /\d/.test(mp)) mrpText = mp;
    }

    out.push({
      href: anchor?.getAttribute('href') ?? window.location.href,
      asin,
      productId: asin ?? dataId,
      title,
      imageAlt: imgAlt,
      imageUrl: img?.src || undefined,
      sellingPriceText,
      mrpText,
      packText,
      cardText,
      isOutOfStock,
      isNotDeliverable,
      offerTexts: [],
    });
  }

  return out;
}

function readEtaMinutes(storeId: StoreId): number | null {
  const selector = getStoreSelectors(storeId).etaBanner;
  const elements = document.querySelectorAll(selector);
  for (const el of elements) {
    const eta = parseEtaMinutes((el.textContent ?? '').slice(0, 1500));
    if (eta !== null) return eta;
  }
  return parseEtaMinutes(pageBodySample().slice(0, 2500));
}

function handleGetSession(storeId: StoreId): SessionState {
  const sample = pageBodySample();
  if (detectBlockInterstitial(document.title, sample)) {
    return {
      status: 'blocked',
      loggedIn: false,
      message: 'CAPTCHA or anti-bot challenge detected on the store page. Stopped safely.',
    };
  }
  if (detectLoginWall(sample)) {
    return {
      status: 'login_needed',
      loggedIn: false,
      message: 'Please sign in on the store website, then click Retry.',
    };
  }

  const webMcpNote =
    storeId === 'blinkit' && detectBlinkitWebMcpAvailable()
      ? ' (Blinkit WebMCP page context detected)'
      : '';
  const existingCartItemCount = readExistingCartItemCount(storeId);
  return {
    status: 'ready',
    loggedIn: true,
    existingCartItemCount,
    message: `Page ready${webMcpNote}.`,
  };
}

export async function handleGetLocation(
  storeId: StoreId,
  targetPinCode: string,
  targetAddressText: string,
  wakeAttempted = false,
): Promise<StoreLocation> {
  const storeName = getStoreDisplayName(storeId);
  const startedAt = Date.now();
  // Prefer a hydrated header value containing a 6-digit PIN; only accept a short label
  // (like "Home") after ~2.2 s so late SPA hydration gets time to reveal the PIN first.
  const polledLocation = await waitForValue<string | 'HIDDEN_TAB_STALL'>(() => {
    const val = readLocationTextForStore(storeId);
    if (!val) {
      // Swiggy homepage renders input#location immediately with no location header — don't stall.
      if (storeId === 'instamart') {
        const input = document.querySelector(
          INSTAMART_SELECTORS.locationInput,
        ) as HTMLInputElement | null;
        if (input && !input.value.trim()) return '';
      }
      // Background tabs can freeze Next.js/React completely blank on Zepto & Instamart.
      if (
        !wakeAttempted &&
        (storeId === 'zepto' || storeId === 'instamart') &&
        document.visibilityState === 'hidden' &&
        (document.body?.innerText ?? '').trim().length < 200 &&
        Date.now() - startedAt >= 1_500
      ) {
        return 'HIDDEN_TAB_STALL';
      }
      return null;
    }
    if (/\b[1-9]\d{5}\b/.test(val)) return val;
    if (Date.now() - startedAt >= 2_200) return val;
    return null;
  }, 5_000);

  if (polledLocation === 'HIDDEN_TAB_STALL') {
    throw new Error('HIDDEN_TAB_STALL');
  }

  let rawLocation: string | null = polledLocation;
  if (!rawLocation) {
    rawLocation = readLocationTextForStore(storeId) || null;
  }

  const initialComparison = rawLocation
    ? doesLocationMatchTarget(rawLocation, targetPinCode, targetAddressText)
    : null;
  const hasConflictingPin = Boolean(
    initialComparison?.detectedPin && initialComparison.detectedPin !== targetPinCode,
  );

  // Auto-populate the user's PIN code whenever location is unset, conflicts, or doesn't
  // match the requested target PIN across all stores (including Zepto "Home" -> 600020).
  let autoSwitchedLabelWithoutPin = false;
  let autoFailReason: AutoLocationStepFailure | undefined;
  const prevRawLocation = rawLocation;
  const shouldAutoSet =
    !rawLocation ||
    NO_LOCATION_SET_PATTERN.test(rawLocation) ||
    hasConflictingPin ||
    !initialComparison?.matches;

  if (shouldAutoSet) {
    const autoResult = await tryAutoSelectLocationDetailed(
      storeId,
      targetPinCode,
      targetAddressText,
    );
    autoFailReason = autoResult.reason;
    if (autoResult.ok) {
      const autoWaitStartedAt = Date.now();
      const updated = await waitForValue(
        () => {
          const val = readLocationTextForStore(storeId);
          if (val && !NO_LOCATION_SET_PATTERN.test(val) && val.includes(targetPinCode)) {
            return val;
          }
          if (storeId === 'amazon') {
            const confirmVal = cleanText(
              document.querySelector(AMAZON_SELECTORS.locationConfirmValue)?.textContent,
              60,
            );
            if (confirmVal.includes(targetPinCode)) {
              return `Deliver to ${confirmVal}`;
            }
          }
          if (!val || NO_LOCATION_SET_PATTERN.test(val)) return null;
          if (storeId === 'zepto' && !extractPinCode(val)) {
            // Wait briefly for the saved label (e.g. "Home") to swap to the confirmed neighborhood.
            if (val !== prevRawLocation || Date.now() - autoWaitStartedAt >= 2_200) {
              return val;
            }
          }
          return null;
        },
        storeId === 'amazon' ? 5_500 : 4_500,
      );
      if (updated) {
        rawLocation = updated;
        if (
          storeId === 'zepto' &&
          !updated.includes(targetPinCode) &&
          !extractPinCode(updated)
        ) {
          autoSwitchedLabelWithoutPin = true;
        }
      } else {
        const fallback = readLocationTextForStore(storeId);
        if (fallback && !NO_LOCATION_SET_PATTERN.test(fallback)) {
          rawLocation = fallback;
        }
        if (storeId === 'zepto' && !extractPinCode(rawLocation ?? '')) {
          autoSwitchedLabelWithoutPin = true;
        }
      }
    }

    // If Flipkart's UI popover didn't open or ignored synthetic Enter, use Flipkart's own
    // public serviceability POST endpoint so the session switches cleanly before searching.
    if (storeId === 'flipkart' && !(rawLocation ?? '').includes(targetPinCode)) {
      const apiOk = await applyFlipkartPinViaApi(targetPinCode);
      if (apiOk) {
        return {
          text: `Delivery to ${targetPinCode}`,
          pinCode: targetPinCode,
          matchesTarget: true,
        };
      }
    }
  }

  const autoStepSuffix = autoFailReason
    ? ` Auto-set stopped at: ${AUTO_LOCATION_FAILURE_COPY[autoFailReason]} (${autoFailReason}).`
    : '';

  if (!rawLocation) {
    const host = window.location.hostname;
    return {
      text: `No location detected on ${host}`,
      matchesTarget: false,
      mismatchReason: `Could not auto-set PIN ${targetPinCode} on ${storeName} (${host}).${autoStepSuffix} Open ${storeName}, confirm your ${targetPinCode} address once, then click Retry.`,
    };
  }

  if (NO_LOCATION_SET_PATTERN.test(rawLocation)) {
    return {
      text: 'No delivery address selected yet',
      matchesTarget: false,
      mismatchReason: `${storeName} asked for a delivery location and auto-filling PIN ${targetPinCode} did not finish.${autoStepSuffix} Click Open store, pick ${targetPinCode}, then click Retry.`,
    };
  }

  const comparison = doesLocationMatchTarget(rawLocation, targetPinCode, targetAddressText);
  const detectedPin = comparison.detectedPin ?? extractPinCode(rawLocation);

  if (storeId === 'amazon') {
    const unserviceable =
      detectAmazonUnserviceable() ??
      (await waitForValue(() => detectAmazonUnserviceable(), 1_200, 250));
    if (unserviceable && (!detectedPin || detectedPin === targetPinCode)) {
      return {
        text: rawLocation,
        pinCode: detectedPin ?? targetPinCode,
        matchesTarget: true,
        serviceable: false,
        mismatchReason: `Amazon.in Fresh does not deliver to PIN ${detectedPin ?? targetPinCode}.`,
      };
    }
  }

  if (autoSwitchedLabelWithoutPin) {
    return {
      text: `${rawLocation} (switched to PIN ${targetPinCode})`,
      pinCode: targetPinCode,
      matchesTarget: true,
    };
  }

  return {
    text: rawLocation,
    pinCode: detectedPin,
    matchesTarget: comparison.matches,
    mismatchReason: comparison.reason ? `${comparison.reason}${autoStepSuffix}` : undefined,
  };
}

function normalizeSearchQuery(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim();
}

function getZeptoCurrentHeadingQuery(): string | null {
  const headings = document.querySelectorAll(ZEPTO_SELECTORS.resultsHeading);
  for (const h of headings) {
    const text = cleanText(h.textContent, 160);
    const match = text.match(/showing\s+results\s+for\s+["“]?([^"”]+)["”]?/i);
    if (match?.[1]) {
      return normalizeSearchQuery(match[1]);
    }
  }
  return null;
}

function getCurrentUrlQueryParam(): string | null {
  try {
    const q = new URL(window.location.href).searchParams.get('query');
    return q ? normalizeSearchQuery(q) : null;
  } catch {
    return null;
  }
}

/**
 * Triggers Zepto's in-page SPA search combobox so navigating between grocery items avoids
 * full Next.js reloads and 150-300+ Partytown/analytics requests.
 */
export async function runZeptoInPageSearch(query: string): Promise<boolean> {
  const target = normalizeSearchQuery(query);
  if (!target) return false;

  // If already on the exact target query results page, skip re-typing.
  if (getCurrentUrlQueryParam() === target || getZeptoCurrentHeadingQuery() === target) {
    return true;
  }

  let input = document.querySelector(ZEPTO_SELECTORS.searchInput) as HTMLInputElement | null;
  if (!input) {
    const searchLink = document.querySelector(
      ZEPTO_SELECTORS.searchLink,
    ) as HTMLElement | null;
    if (!searchLink) return false;
    assertNotCheckoutAction(searchLink.textContent ?? 'search');
    searchLink.click();
    input = await waitForValue(
      () => document.querySelector(ZEPTO_SELECTORS.searchInput) as HTMLInputElement | null,
      4_000,
      200,
    );
  }
  if (!input) return false;

  const prevFirstHref =
    document.querySelector(ZEPTO_SELECTORS.productCard)?.getAttribute('href') ?? null;

  input.focus();
  // Clear first, then set query and pause briefly so React commits state & fetches suggestions
  // before we click a combobox option or dispatch Enter.
  setReactInputValue(input, '');
  await new Promise((resolve) => setTimeout(resolve, 60));
  setReactInputValue(input, query);
  await new Promise((resolve) => setTimeout(resolve, 260));

  const queryTokens = target.split(' ').filter((t) => t.length >= 2);
  // Prefer clicking a real autocomplete option inside [role="listbox"] (does not require isTrusted).
  const suggestionEl = await waitForValue(
    () => {
      const options = [...document.querySelectorAll(ZEPTO_SELECTORS.searchOption)];
      let best: HTMLElement | null = null;
      let bestScore = -1;
      for (const opt of options) {
        const text = cleanText(opt.textContent, 120).toLowerCase();
        if (!text || text.length < 2) continue;
        let score = 0;
        if (text === target) score += 100;
        else if (text.includes(target)) score += 50;
        for (const tok of queryTokens) {
          if (text.includes(tok)) score += 5;
        }
        if (score > bestScore) {
          bestScore = score;
          best = opt as HTMLElement;
        }
      }
      return best && bestScore > 0 ? best : null;
    },
    1_600,
    150,
  );

  const waitForTransition = async (
    timeoutMs: number,
    expectedLabel?: string,
  ): Promise<boolean> => {
    const switchedAt = Date.now();
    const ok = await waitForValue(() => {
      const headingQ = getZeptoCurrentHeadingQuery();
      const urlQ = getCurrentUrlQueryParam();
      if (headingQ === target || (expectedLabel && headingQ === expectedLabel)) {
        return true;
      }
      const elapsed = Date.now() - switchedAt;
      if ((urlQ === target || (expectedLabel && urlQ === expectedLabel)) && elapsed >= 450) {
        const curFirstHref =
          document.querySelector(ZEPTO_SELECTORS.productCard)?.getAttribute('href') ?? null;
        if (curFirstHref !== prevFirstHref || elapsed >= 1_400) {
          return true;
        }
      }
      // Also detect a completed card swap on the results grid even if the heading text varies.
      if (elapsed >= 800 && prevFirstHref !== null) {
        const curFirstHref =
          document.querySelector(ZEPTO_SELECTORS.productCard)?.getAttribute('href') ?? null;
        if (curFirstHref !== null && curFirstHref !== prevFirstHref) {
          return true;
        }
      }
      return null;
    }, timeoutMs);
    return Boolean(ok);
  };

  if (suggestionEl) {
    assertNotCheckoutAction(suggestionEl.textContent ?? '');
    const optionLabel = normalizeSearchQuery(suggestionEl.textContent ?? '');
    suggestionEl.click();
    const viaOption = await waitForTransition(5_000, optionLabel);
    if (viaOption) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return true;
    }
  }

  // Fallback: dispatch Enter after React has already flushed the updated input value.
  input.focus();
  const enterInit: KeyboardEventInit = {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  input.dispatchEvent(new KeyboardEvent('keydown', enterInit));
  input.dispatchEvent(new KeyboardEvent('keypress', enterInit));
  input.dispatchEvent(new KeyboardEvent('keyup', enterInit));

  const viaEnter = await waitForTransition(4_500);
  if (!viaEnter) return false;
  await new Promise((resolve) => setTimeout(resolve, 250));
  return true;
}

function buildEmptySearchDiagnostic(storeId: StoreId): string {
  const explicitSel = getStoreSelectors(storeId).productCard;
  const explicitCount = document.querySelectorAll(explicitSel).length;
  const cards =
    storeId === 'zepto'
      ? readZeptoCardsFromDom()
      : storeId === 'blinkit'
        ? readBlinkitCardsFromDom()
        : readGenericStoreCardsFromDom(storeId);
  const withTitle = cards.filter((c) => Boolean((c.title || c.imageAlt || '').trim())).length;
  const withPrice = cards.filter(
    (c) => Boolean(c.sellingPriceText) || /₹\s*[\d,]/.test(c.cardText ?? ''),
  ).length;
  const addButtons = [...document.querySelectorAll('button, [role="button"]')].filter((b) =>
    /^(add|add to cart|out of stock|sold out)$/i.test((b.textContent ?? '').trim()),
  ).length;
  const first = cards[0];
  const sampleTitle = cleanText(first?.title, 32);
  const samplePrice = cleanText(first?.sellingPriceText, 16);
  const sampleTextLen = (first?.cardText ?? '').length;
  const bodyLen = (document.body?.innerText ?? '').length;
  return `No valid ${storeId} listings parsed on ${window.location.hostname}${window.location.pathname} (explicit=${explicitCount}, cards=${cards.length}, title=${withTitle}, price=${withPrice}, addBtns=${addButtons}, ready=${document.readyState}, vis=${document.visibilityState}, bodyLen=${bodyLen}, sampleTitle="${sampleTitle}", samplePrice="${samplePrice}", sampleTextLen=${sampleTextLen}, pageTitle="${cleanText(document.title, 40)}").`;
}

export async function handleSearch(
  storeId: StoreId,
  query?: string,
  preferInPageSearch?: boolean,
  wakeAttempted = false,
): Promise<Listing[]> {
  const sample = pageBodySample();
  if (detectBlockInterstitial(document.title, sample)) {
    throw new Error('CAPTCHA or anti-bot challenge detected mid-search.');
  }

  if (storeId === 'zepto') {
    if (preferInPageSearch && query) {
      const spaOk = await runZeptoInPageSearch(query);
      if (!spaOk) {
        throw new Error('SPA_SEARCH_UNAVAILABLE');
      }
    }
    const startedAt = Date.now();
    const parsed = await waitForValue<Listing[] | 'HIDDEN_TAB_STALL'>(() => {
      const cards = readZeptoCardsFromDom();
      if (cards.length > 0) {
        const eta = readEtaMinutes(storeId);
        const valid = parseZeptoCards(cards, eta);
        return valid.length > 0 ? valid : null;
      }
      // Confirmed live on www.zepto.com/search: cold-loading /search while hidden freezes
      // Next.js at bodyLen=0..336. Fail fast once so the bridge wakes the tab in an unfocused popup.
      if (
        !wakeAttempted &&
        document.visibilityState === 'hidden' &&
        (document.body?.innerText ?? '').trim().length < 400 &&
        Date.now() - startedAt >= 1_000
      ) {
        return 'HIDDEN_TAB_STALL';
      }
      return null;
    }, 13_500);
    if (parsed === 'HIDDEN_TAB_STALL') {
      throw new Error('HIDDEN_TAB_STALL');
    }
    if (parsed) return parsed;
    const latestSample = pageBodySample();
    if (/\b(no results found|couldn't find|nothing found)\b/i.test(latestSample)) {
      return [];
    }
    throw new Error(buildEmptySearchDiagnostic(storeId));
  }

  if (storeId === 'blinkit') {
    const startedAt = Date.now();
    const parsed = await waitForValue<Listing[] | 'HIDDEN_TAB_STALL'>(() => {
      const cards = readBlinkitCardsFromDom();
      if (cards.length > 0) {
        const eta = readEtaMinutes(storeId);
        const valid = parseBlinkitCards(cards, eta);
        return valid.length > 0 ? valid : null;
      }
      if (
        !wakeAttempted &&
        document.visibilityState === 'hidden' &&
        (document.body?.innerText ?? '').trim().length < 400 &&
        Date.now() - startedAt >= 1_200
      ) {
        return 'HIDDEN_TAB_STALL';
      }
      return null;
    }, 10_000);
    if (parsed === 'HIDDEN_TAB_STALL') {
      throw new Error('HIDDEN_TAB_STALL');
    }
    if (parsed) return parsed;
    const latestSample = pageBodySample();
    if (/\b(no results found|couldn't find|nothing found)\b/i.test(latestSample)) {
      return [];
    }
    throw new Error(buildEmptySearchDiagnostic(storeId));
  }

  if (storeId === 'amazon' && detectAmazonUnserviceable()) {
    throw new Error('NOT_SERVICEABLE: Amazon.in Fresh does not deliver to this location.');
  }

  const genericStartedAt = Date.now();
  const parsed = await waitForValue<Listing[] | 'NOT_SERVICEABLE' | 'HIDDEN_TAB_STALL'>(() => {
    if (storeId === 'amazon' && detectAmazonUnserviceable()) {
      return 'NOT_SERVICEABLE' as const;
    }
    const cards = readGenericStoreCardsFromDom(storeId);
    if (cards.length > 0) {
      const eta = readEtaMinutes(storeId);
      const valid =
        storeId === 'instamart'
          ? parseInstamartCards(cards, eta)
          : storeId === 'bigbasket'
            ? parseBigBasketCards(cards, eta)
            : storeId === 'amazon'
              ? parseAmazonCards(cards, eta)
              : parseFlipkartCards(cards, eta);
      return valid.length > 0 ? valid : null;
    }
    if (
      !wakeAttempted &&
      storeId === 'instamart' &&
      document.visibilityState === 'hidden' &&
      (document.body?.innerText ?? '').trim().length < 400 &&
      Date.now() - genericStartedAt >= 2_000
    ) {
      return 'HIDDEN_TAB_STALL';
    }
    return null;
  }, 10_000);
  if (parsed === 'HIDDEN_TAB_STALL') {
    throw new Error('HIDDEN_TAB_STALL');
  }
  if (parsed === 'NOT_SERVICEABLE') {
    throw new Error('NOT_SERVICEABLE: Amazon.in Fresh does not deliver to this location.');
  }
  if (parsed) return parsed;
  if (storeId === 'amazon' && detectAmazonUnserviceable()) {
    throw new Error('NOT_SERVICEABLE: Amazon.in Fresh does not deliver to this location.');
  }
  const latestSample = pageBodySample();
  if (
    /\b(no results found|couldn't find|nothing found|no products found)\b/i.test(latestSample)
  ) {
    return [];
  }
  throw new Error(buildEmptySearchDiagnostic(storeId));
}

function matchLabeledAmount(rawText: string, labelPattern: RegExp): number | null {
  const lines = rawText.split(/\n+/);
  for (const line of lines) {
    if (!labelPattern.test(line)) continue;
    if (/\bfree\b/i.test(line)) return 0;
    const amountMatch = line.match(/[−-]?\s*₹\s*([\d,]+(?:\.\d{1,2})?)/);
    if (amountMatch?.[0]) {
      const parsed = parseInrToPaise(amountMatch[0].replace(/[−-]\s*/, ''));
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

/**
 * Pure parser for visible store cart bills (Phase 5 T5.1).
 * Fails closed (`totalPaise: null`) when the final payable total is not clearly labelled.
 */
export function parseCartBillText(rawText: string): RawCartBillSnapshot {
  const normalized = rawText.replace(/\r/g, '\n');
  const itemSubtotalPaise = matchLabeledAmount(
    normalized,
    /\b(item\s+total|item\s+subtotal|subtotal|items\s+price)\b/i,
  );
  const deliveryFeePaise =
    matchLabeledAmount(normalized, /\b(delivery\s+(?:fee|charge|partner\s+fee))\b/i) ?? 0;
  const handlingFeePaise =
    matchLabeledAmount(normalized, /\b(handling\s+(?:fee|charge))\b/i) ?? 0;
  const platformFeePaise = matchLabeledAmount(normalized, /\b(platform\s+fee)\b/i) ?? 0;
  const smallCartFeePaise =
    matchLabeledAmount(normalized, /\b(small\s+(?:cart|order)\s+fee)\b/i) ?? 0;
  const surgeFeePaise =
    matchLabeledAmount(normalized, /\b(surge|rain|high\s+demand)\s+(?:fee|charge)\b/i) ?? 0;
  const discountPaise =
    matchLabeledAmount(
      normalized,
      /\b(total\s+savings|cart\s+discount|auto\s+discount|item\s+discount|discount)\b/i,
    ) ?? 0;
  const totalPaise = matchLabeledAmount(
    normalized,
    /\b(to\s+pay|grand\s+total|bill\s+total|order\s+total|total\s+payable|click\s+to\s+pay)\b/i,
  );
  const etaMinutes = parseEtaMinutes(normalized.slice(0, 2000));

  return {
    itemSubtotalPaise,
    deliveryFeePaise,
    handlingFeePaise,
    platformFeePaise,
    smallCartFeePaise,
    surgeFeePaise,
    discountPaise,
    totalPaise,
    etaMinutes,
    notes: [],
  };
}

/**
 * Safely clicks ONLY product-page ADD / Increase-quantity controls (NFR-08).
 * Strictly runs `assertNotCheckoutAction()` before every single click.
 */
export async function handleAddToCart(
  storeId: StoreId,
  quantity: number,
): Promise<AddToCartResult> {
  const sample = pageBodySample();
  if (detectBlockInterstitial(document.title, sample)) {
    throw new Error('CAPTCHA or anti-bot challenge detected during cart check.');
  }
  if (detectLoginWall(sample)) {
    throw new Error('Sign in on the store website before verifying cart.');
  }

  const findAddButton = (): HTMLElement | null => {
    const candidates = [
      ...document.querySelectorAll('button, [role="button"], input[type="submit"]'),
    ];
    for (const el of candidates) {
      if (el.closest('header, nav, footer')) continue;
      const label = cleanText(
        el.getAttribute('aria-label') || el.textContent || (el as HTMLInputElement).value,
        60,
      );
      if (/^(add|add to cart|add to bag|add item|add to basket)$/i.test(label)) {
        assertNotCheckoutAction(el);
        return el as HTMLElement;
      }
    }
    return null;
  };

  const findPlusButton = (): HTMLElement | null => {
    const candidates = [...document.querySelectorAll('button, [role="button"]')];
    for (const el of candidates) {
      if (el.closest('header, nav, footer')) continue;
      const aria = cleanText(el.getAttribute('aria-label'), 60);
      const txt = cleanText(el.textContent, 12);
      if (/increase\s+quantity|add\s+one|\+/i.test(aria) || txt === '+') {
        assertNotCheckoutAction(el);
        return el as HTMLElement;
      }
    }
    return null;
  };

  const addBtn = await waitForValue(() => findAddButton(), 5_000, 250);
  if (!addBtn) {
    const plusExisting = findPlusButton();
    if (!plusExisting) {
      return {
        addedQuantity: 0,
        note: `No safe Add button found on ${getStoreDisplayName(storeId)} product page.`,
      };
    }
    return { addedQuantity: 1, note: 'Already present in cart.' };
  }

  assertNotCheckoutAction(addBtn);
  addBtn.click();
  let added = 1;

  for (let i = 1; i < quantity; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const plus = findPlusButton();
    if (!plus) break;
    assertNotCheckoutAction(plus);
    plus.click();
    added += 1;
  }

  return { addedQuantity: added };
}

async function handleReadCartBill(storeId: StoreId): Promise<RawCartBillSnapshot> {
  const sample = pageBodySample();
  if (detectBlockInterstitial(document.title, sample)) {
    throw new Error('CAPTCHA or anti-bot challenge detected while reading cart.');
  }
  const cartSelector = getStoreSelectors(storeId).cartTotal;
  const text = await waitForValue(() => {
    const els = document.querySelectorAll(cartSelector);
    for (const el of els) {
      const t = (el as HTMLElement).innerText || el.textContent || '';
      if (
        /\b(to\s+pay|grand\s+total|bill\s+total|order\s+total|subtotal|item\s+total)\b/i.test(
          t,
        )
      ) {
        return t.slice(0, 6000);
      }
    }
    return null;
  }, 5_000);

  return parseCartBillText(text ?? sample);
}

function handleGetFeeRules(storeId: StoreId): FeeRules {
  const etaMinutes = readEtaMinutes(storeId);
  return {
    deliveryFeePaise: 0,
    freeDeliveryThresholdPaise: null,
    handlingFeePaise: 0,
    platformFeePaise: 0,
    smallCartFeePaise: 0,
    smallCartThresholdPaise: null,
    surgeFeePaise: 0,
    cartDiscounts: [],
    etaMinutes,
    etaLabel: etaMinutes !== null ? `${etaMinutes} mins` : null,
    isAcceptingOrders: true,
  };
}

async function dispatchCommand(request: StoreContentRequest): Promise<StoreContentResponse> {
  switch (request.cmd) {
    case 'PS_STORE_GET_SESSION':
      return { ok: true, data: handleGetSession(request.storeId) };
    case 'PS_STORE_GET_LOCATION':
      return {
        ok: true,
        data: await handleGetLocation(
          request.storeId,
          request.targetPinCode,
          request.targetAddressText,
          request.wakeAttempted,
        ),
      };
    case 'PS_STORE_SEARCH':
      return {
        ok: true,
        data: await handleSearch(
          request.storeId,
          request.query,
          request.preferInPageSearch,
          request.wakeAttempted,
        ),
      };
    case 'PS_STORE_GET_FEES':
      return { ok: true, data: handleGetFeeRules(request.storeId) };
    case 'PS_STORE_VERIFY_CART': {
      assertNotCheckoutAction('verify cart add-only');
      return {
        ok: false,
        error: 'Use the adapter verifyCart flow (add-to-cart + read-cart-bill).',
      };
    }
    case 'PS_STORE_ADD_TO_CART':
      return {
        ok: true,
        data: await handleAddToCart(request.storeId, request.quantity),
      };
    case 'PS_STORE_READ_CART_BILL':
      return {
        ok: true,
        data: await handleReadCartBill(request.storeId),
      };
  }
}

export function registerStoreAgentListener(): void {
  const win = window as unknown as Record<string, boolean>;
  if (win[LISTENER_FLAG]) return;
  win[LISTENER_FLAG] = true;

  chrome.runtime.onMessage.addListener((rawMessage, _sender, sendResponse) => {
    const parsed = storeContentRequestSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return false;
    }

    void dispatchCommand(parsed.data)
      .then((res) => sendResponse(res))
      .catch((error: unknown) => {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : 'Store page read failed.',
        } satisfies StoreContentResponse);
      });
    return true;
  });
}
