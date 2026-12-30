import type { RequestedItem, Unit } from '@/core';
import type { Paise } from '@/core';

/**
 * Builds a clean store search query by stripping parenthetical pack counts (e.g. "(4 pieces)"),
 * trailing rating decimals (e.g. "4.3"), and stray punctuation that break strict store search
 * engines (Swiggy Instamart, Flipkart, BigBasket).
 */
export function buildCleanSearchQuery(item: RequestedItem): string {
  const raw = [item.brand, item.variant, item.name].filter(Boolean).join(' ');
  return raw
    .replace(
      /\s*\([^)]*\b(?:pcs?|pieces?|packs?|pkts?|units?|multipack|combo)\b[^)]*\)/gi,
      ' ',
    )
    .replace(/[()[\]{}]+/g, ' ')
    .replace(/\s+[1-5]\.\d\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses an Indian Rupee display string such as "₹1,249", "Rs. 57.50", or "MRP ₹74"
 * into whole integer paise. Returns null if no valid non-negative price exists.
 */
export function parseInrToPaise(raw: string | null | undefined): Paise | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (!match?.[1]) return null;
  const rupees = Number.parseFloat(match[1]);
  if (!Number.isFinite(rupees) || rupees < 0) return null;
  return Math.round(rupees * 100);
}

const PACK_MAP: Readonly<Record<string, Unit>> = {
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kgs: 'kg',
  ml: 'ml',
  l: 'l',
  lt: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  liter: 'l',
  litres: 'l',
  liters: 'l',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  pieces: 'pc',
  pack: 'pack',
  packs: 'pack',
  pkt: 'pack',
  packet: 'pack',
  dozen: 'dozen',
  doz: 'dozen',
};

/**
 * Parses pack size and unit from a store subtitle like "500 ml", "1 kg", "2 x 500 g", or "6 pcs".
 * Multipacks such as "2 x 500 g" normalize to total pack size `1000 g`.
 */
export function parsePackFromText(
  raw: string | null | undefined,
): { packSize: number; unit: Unit } | null {
  if (!raw) return null;
  const normalized = raw.replace(/×/g, 'x').trim();

  const multiMatch = normalized.match(
    /\b(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(gms?|grams?|g|kgs?|kg|ml|ltrs?|ltr|lt|litres?|liters?|l|pcs?|pieces?|pc|packets?|pkts?|packs?|dozen|doz)\b/i,
  );
  if (multiMatch?.[1] && multiMatch[2] && multiMatch[3]) {
    const mult = Number.parseInt(multiMatch[1], 10);
    const size = Number.parseFloat(multiMatch[2]);
    const unit = PACK_MAP[multiMatch[3].toLowerCase()];
    if (mult > 0 && Number.isFinite(size) && size > 0 && unit) {
      return { packSize: mult * size, unit };
    }
  }

  const singleMatch = normalized.match(
    /\b(\d+(?:\.\d+)?)\s*(gms?|grams?|g|kgs?|kg|ml|ltrs?|ltr|lt|litres?|liters?|l|pcs?|pieces?|pc|packets?|pkts?|packs?|dozen|doz)\b/i,
  );
  if (singleMatch?.[1] && singleMatch[2]) {
    const size = Number.parseFloat(singleMatch[1]);
    const unit = PACK_MAP[singleMatch[2].toLowerCase()];
    if (Number.isFinite(size) && size > 0 && unit) {
      return { packSize: size, unit };
    }
  }

  return null;
}

/**
 * Parses an ETA display string like "11 mins", "Delivery in 8-12 mins", or "2 hrs"
 * into conservative upper-bound minutes. Returns null when unknown (SRS FR-46).
 */
export function parseEtaMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.toLowerCase();

  const rangeMin = text.match(/(\d+)\s*[-–to]+\s*(\d+)\s*(?:mins?|minutes?)/);
  if (rangeMin?.[2]) {
    const upper = Number.parseInt(rangeMin[2], 10);
    return upper > 0 ? upper : null;
  }

  const singleMin = text.match(/(\d+)\s*(?:mins?|minutes?)/);
  if (singleMin?.[1]) {
    const mins = Number.parseInt(singleMin[1], 10);
    return mins > 0 ? mins : null;
  }

  const hrs = text.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)/);
  if (hrs?.[1]) {
    const hours = Number.parseFloat(hrs[1]);
    return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
  }

  return null;
}

const CAPTCHA_PATTERN =
  /\b(verify you are human|are you a robot|captcha|cf-challenge|cloudflare|perimeterx|access denied|unusual traffic|bot detection|press and hold)\b/i;

const LOGIN_PROMPT_PATTERN =
  /\b(enter (?:your )?(?:mobile|phone) number|send otp|verify otp|sign in to continue|log ?in to continue)\b/i;

/**
 * Detects CAPTCHA / WAF / bot-challenge interstitials from visible page text (SRS §3.1, AC-08).
 */
export function detectBlockInterstitial(title: string, bodyTextSample: string): boolean {
  const combined = `${title}\n${bodyTextSample.slice(0, 4000)}`;
  return CAPTCHA_PATTERN.test(combined);
}

/**
 * Detects whether a visible prompt is asking the user to sign in / enter OTP (FR-22).
 */
export function detectLoginWall(bodyTextSample: string): boolean {
  return LOGIN_PROMPT_PATTERN.test(bodyTextSample.slice(0, 2000));
}

/**
 * Normalizes a potentially relative store href into a safe absolute HTTPS URL.
 */
export function toSafeStoreUrl(baseUrl: string, rawHref: string | null | undefined): string {
  if (!rawHref) return baseUrl;
  try {
    const resolved = new URL(rawHref, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      return baseUrl;
    }
    return resolved.toString();
  } catch {
    return baseUrl;
  }
}

/**
 * Strips invisible zero-width characters (e.g. Amazon's trailing `\u200c` after PIN codes).
 */
export function stripZeroWidth(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

/**
 * Extracts a 6-digit Indian PIN code from arbitrary location text if present.
 */
export function extractPinCode(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = stripZeroWidth(raw);
  const match = cleaned.match(/\b([1-9]\d{5})\b/);
  return match?.[1];
}

/**
 * Checks whether a store's visible location matches the target address PIN code or locality text.
 */
export function doesLocationMatchTarget(
  storeLocationText: string,
  targetPinCode: string,
  targetAddressText: string,
): { matches: boolean; detectedPin?: string; reason?: string } {
  const cleanStoreText = stripZeroWidth(storeLocationText);
  const detectedPin = extractPinCode(cleanStoreText);
  if (detectedPin) {
    if (detectedPin === targetPinCode) {
      return { matches: true, detectedPin };
    }
    return {
      matches: false,
      detectedPin,
      reason: `Store is set to PIN ${detectedPin}, not ${targetPinCode}.`,
    };
  }

  // Fallback when a quick-commerce header displays locality name without a numeric PIN.
  // Exclude broad city/state names so distant areas in the same city (e.g. Adyar vs Perungalathur)
  // never pass as a match (SRS FR-05, AC-02).
  const BROAD_AREA_TOKENS = new Set([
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
  ]);
  const normStore = storeLocationText.toLowerCase();
  const targetTokens = targetAddressText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 5 && !BROAD_AREA_TOKENS.has(tok));

  if (targetTokens.length > 0 && targetTokens.some((tok) => normStore.includes(tok))) {
    return { matches: true };
  }

  return {
    matches: false,
    reason: `Could not confirm that "${storeLocationText.trim().slice(0, 80)}" matches PIN ${targetPinCode}.`,
  };
}

/**
 * Extracts an integer stock limit hint such as "Only 2 left" or "Max 3 per order".
 */
export function parseStockLimit(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(?:only|max|limit)\s+(\d+)\s*(?:left|per\s+order|allowed)?\b/i);
  if (!match?.[1]) return undefined;
  const limit = Number.parseInt(match[1], 10);
  return limit >= 0 ? limit : undefined;
}
