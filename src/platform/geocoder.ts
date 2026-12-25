import { photonResponseSchema } from '@/core';

export interface GeocodeSuggestion {
  id: string;
  label: string;
  text: string;
  pinCode: string;
  lat: number;
  lng: number;
}

const PHOTON_BASE_URL = 'https://photon.komoot.io/api/';
// Approximate bounding box covering India so type-ahead prioritises Indian addresses.
const INDIA_BBOX = '68.1,6.5,97.4,35.7';

export async function searchIndianAddresses(
  query: string,
  options: { signal?: AbortSignal; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<GeocodeSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const fetchFn = options.fetchImpl ?? fetch;
  const params = new URLSearchParams({
    q: trimmed,
    limit: String(options.limit ?? 6),
    bbox: INDIA_BBOX,
  });

  const response = await fetchFn(`${PHOTON_BASE_URL}?${params.toString()}`, {
    signal: options.signal,
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Address lookup failed (HTTP ${response.status}).`);
  }

  const rawJson: unknown = await response.json();
  const parsed = photonResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error('Address lookup returned unexpected data.');
  }

  const suggestions: GeocodeSuggestion[] = [];
  for (let idx = 0; idx < parsed.data.features.length; idx += 1) {
    const feature = parsed.data.features[idx]!;
    const p = feature.properties;
    if (p.countrycode && p.countrycode.toUpperCase() !== 'IN') {
      continue;
    }
    const [lng, lat] = feature.geometry.coordinates;
    const primary = [p.housenumber, p.street, p.name].filter(Boolean).join(' ').trim();
    const secondary = [p.suburb, p.district, p.city, p.state, p.postcode]
      .filter(Boolean)
      .join(', ')
      .trim();
    const text = [primary, secondary].filter(Boolean).join(', ') || trimmed;
    const pinCode = p.postcode && /^\d{6}$/.test(p.postcode) ? p.postcode : '';

    suggestions.push({
      id: `${lat.toFixed(5)}-${lng.toFixed(5)}-${idx}`,
      label: primary || p.city || 'Selected location',
      text,
      pinCode,
      lat,
      lng,
    });
  }

  return suggestions;
}

export async function reverseGeocodeIndia(
  lat: number,
  lng: number,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<GeocodeSuggestion | null> {
  const fetchFn = options.fetchImpl ?? fetch;
  const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`;
  const response = await fetchFn(url, {
    signal: options.signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) return null;

  const rawJson: unknown = await response.json();
  const parsed = photonResponseSchema.safeParse(rawJson);
  if (!parsed.success || parsed.data.features.length === 0) return null;

  const feature = parsed.data.features[0]!;
  const p = feature.properties;
  const primary = [p.housenumber, p.street, p.name].filter(Boolean).join(' ').trim();
  const secondary = [p.suburb, p.district, p.city, p.state, p.postcode]
    .filter(Boolean)
    .join(', ')
    .trim();
  const pinCode = p.postcode && /^\d{6}$/.test(p.postcode) ? p.postcode : '';

  return {
    id: `${lat.toFixed(5)}-${lng.toFixed(5)}`,
    label: primary || p.city || 'Pinned location',
    text:
      [primary, secondary].filter(Boolean).join(', ') ||
      `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    pinCode,
    lat,
    lng,
  };
}

/**
 * Looks up an Indian 6-digit PIN code via Photon so users can locate their area
 * using just a PIN code without typing a full street address.
 */
export async function lookupPinCodeIndia(
  pinCode: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<GeocodeSuggestion | null> {
  const cleanPin = pinCode.trim();
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error('PIN code must be exactly 6 digits.');
  }

  const results = await searchIndianAddresses(`${cleanPin} India`, {
    signal: options.signal,
    limit: 5,
    fetchImpl: options.fetchImpl,
  });

  const exactPinHit = results.find((r) => r.pinCode === cleanPin);
  const chosen = exactPinHit ?? results[0] ?? null;
  if (!chosen) return null;

  return {
    ...chosen,
    pinCode: cleanPin,
  };
}

export interface DeviceCoords {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

/**
 * Reads current device coordinates via the browser Geolocation API.
 * Never runs automatically; call only in response to an explicit user click.
 */
export function requestDeviceLocation(timeoutMs = 10_000): Promise<DeviceCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Device location is not supported in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Location permission denied. Type a PIN code or search your area instead.',
            ),
          );
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(new Error('Location request timed out. Try again or enter a PIN code.'));
          return;
        }
        reject(new Error('Could not determine device location. Enter a PIN code instead.'));
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 60_000,
      },
    );
  });
}
