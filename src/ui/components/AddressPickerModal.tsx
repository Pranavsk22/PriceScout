import L from 'leaflet';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Address } from '@/core';
import {
  lookupPinCodeIndia,
  requestDeviceLocation,
  reverseGeocodeIndia,
  searchIndianAddresses,
  type GeocodeSuggestion,
} from '@/platform/geocoder';

interface AddressPickerModalProps {
  initial?: Address | null;
  onSave: (address: Address) => void;
  onClose: () => void;
}

const DEFAULT_INDIA_CENTER: [number, number] = [12.9716, 77.5946]; // Bengaluru

const PIN_ICON = L.divIcon({
  className: 'pricescout-map-pin',
  html: `<div style="width:24px;height:24px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:#047857;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});

export function AddressPickerModal({ initial, onSave, onClose }: AddressPickerModalProps) {
  const [label, setLabel] = useState(initial?.label ?? 'Home');
  const [query, setQuery] = useState(initial?.text ?? '');
  const [pinCode, setPinCode] = useState(initial?.pinCode ?? '560001');
  const [lat, setLat] = useState(initial?.lat ?? DEFAULT_INDIA_CENTER[0]);
  const [lng, setLng] = useState(initial?.lng ?? DEFAULT_INDIA_CENTER[1]);
  const [pinConfirmed, setPinConfirmed] = useState(Boolean(initial));
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [lookingUpPin, setLookingUpPin] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [lat, lng],
      zoom: initial ? 15 : 12,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const marker = L.marker([lat, lng], {
      draggable: true,
      icon: PIN_ICON,
    }).addTo(map);

    const updateFromCoords = async (nextLat: number, nextLng: number): Promise<void> => {
      setLat(nextLat);
      setLng(nextLng);
      setPinConfirmed(true);
      try {
        const rev = await reverseGeocodeIndia(nextLat, nextLng);
        if (rev) {
          setQuery((prev) => (prev.trim().length === 0 ? rev.text : prev));
          if (rev.pinCode) {
            setPinCode(rev.pinCode);
          }
        }
      } catch {
        // Offline or rate-limited reverse geocode still keeps manual coordinates & PIN.
      }
    };

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      void updateFromCoords(pos.lat, pos.lng);
    });

    map.on('click', (event: L.LeafletMouseEvent) => {
      marker.setLatLng(event.latlng);
      void updateFromCoords(event.latlng.lat, event.latlng.lng);
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([lat, lng]);
    map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: true });
  }, [lat, lng]);

  const handlePinLookup = async (): Promise<void> => {
    const cleanPin = pinCode.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setLookupError('Enter a valid 6-digit Indian PIN code first.');
      setLookupStatus(null);
      return;
    }
    setLookingUpPin(true);
    setLookupError(null);
    setLookupStatus(null);
    setSuggestions([]);
    try {
      const match = await lookupPinCodeIndia(cleanPin);
      if (!match) {
        setLookupError(
          `Could not locate PIN code ${cleanPin}. Try searching your area name or dragging the pin.`,
        );
        return;
      }
      setLat(match.lat);
      setLng(match.lng);
      setQuery(match.text);
      setPinCode(cleanPin);
      setPinConfirmed(true);
      setLookupStatus(`Located PIN ${cleanPin}: ${match.label}. Adjust the pin if needed.`);
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : 'PIN code lookup failed. Drag the map pin manually.',
      );
    } finally {
      setLookingUpPin(false);
    }
  };

  const handleUseDeviceLocation = async (): Promise<void> => {
    setLocating(true);
    setLookupError(null);
    setLookupStatus(null);
    setSuggestions([]);
    try {
      const coords = await requestDeviceLocation();
      setLat(coords.lat);
      setLng(coords.lng);
      setPinConfirmed(true);
      try {
        const rev = await reverseGeocodeIndia(coords.lat, coords.lng);
        if (rev) {
          setQuery(rev.text);
          if (rev.pinCode) {
            setPinCode(rev.pinCode);
          }
          setLookupStatus(
            `Found your location (±${coords.accuracyMeters} m): ${rev.label}. Confirm the pin below.`,
          );
        } else {
          setLookupStatus(
            `Found coordinates (±${coords.accuracyMeters} m). Enter your 6-digit PIN code and confirm.`,
          );
        }
      } catch {
        setLookupStatus(
          `Found coordinates (±${coords.accuracyMeters} m). Enter your 6-digit PIN code and confirm.`,
        );
      }
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : 'Could not read device location. Enter a PIN code instead.',
      );
    } finally {
      setLocating(false);
    }
  };

  const handleSearch = async (): Promise<void> => {
    const trimmed = query.trim();
    if (/^\d{6}$/.test(trimmed)) {
      setPinCode(trimmed);
      await handlePinLookup();
      return;
    }
    if (trimmed.length < 3) {
      setLookupError('Enter at least 3 characters or a 6-digit PIN code to search.');
      return;
    }
    setSearching(true);
    setLookupError(null);
    setLookupStatus(null);
    try {
      const results = await searchIndianAddresses(trimmed);
      setSuggestions(results);
      if (results.length === 0) {
        setLookupError('No matching Indian address found. You can drag the map pin manually.');
      }
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : 'Address search unavailable right now. Drag the map pin manually.',
      );
    } finally {
      setSearching(false);
    }
  };

  const applySuggestion = (item: GeocodeSuggestion): void => {
    setQuery(item.text);
    setLat(item.lat);
    setLng(item.lng);
    if (item.pinCode) {
      setPinCode(item.pinCode);
    }
    setPinConfirmed(true);
    setSuggestions([]);
    setLookupError(null);
    setLookupStatus(`Selected ${item.label}. Adjust the pin if needed.`);
  };

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    const cleanLabel = label.trim();
    const cleanPin = pinCode.trim();
    const cleanText = query.trim() || `PIN ${cleanPin}`;

    if (!cleanLabel) {
      setValidationError('Give this address a short label (for example, Home or Office).');
      return;
    }
    if (!/^\d{6}$/.test(cleanPin)) {
      setValidationError('PIN code must be exactly 6 digits.');
      return;
    }
    if (!pinConfirmed) {
      setValidationError(
        'Click or drag the pin on the map to confirm your delivery location.',
      );
      return;
    }

    const now = Date.now();
    onSave({
      id: initial?.id ?? `addr-${now}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      text: cleanText,
      pinCode: cleanPin,
      lat,
      lng,
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    });
  };

  return (
    <div
      className="ps-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="address-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="ps-modal-panel flex max-h-[92vh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-2xl bg-white p-5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <h2 id="address-modal-title" className="text-sm font-semibold text-slate-900">
              {initial ? 'Edit delivery address' : 'Add delivery address'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close address dialog"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick location methods: PIN code OR Device GPS */}
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">6-digit PIN code</span>
            <div className="flex gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="560038"
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium"
              />
              <button
                type="button"
                onClick={() => void handlePinLookup()}
                disabled={lookingUpPin || pinCode.length !== 6}
                className="ps-press rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                {lookingUpPin ? 'Finding…' : 'Use PIN'}
              </button>
            </div>
          </label>

          <button
            type="button"
            onClick={() => void handleUseDeviceLocation()}
            disabled={locating}
            className="ps-press inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
          >
            <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            {locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-slate-700">Label</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Home, Office…"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <div className="flex flex-col gap-1">
          <label htmlFor="address-search-input" className="text-xs font-medium text-slate-700">
            Or search street, area or landmark (Photon)
          </label>
          <div className="flex gap-2">
            <input
              id="address-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Indiranagar 100 Feet Road, Bengaluru"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleSearch()}
              disabled={searching}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              {searching ? 'Finding…' : 'Find'}
            </button>
          </div>
          {lookupStatus && <p className="text-xs text-emerald-800">{lookupStatus}</p>}
          {lookupError && <p className="text-xs text-amber-800">{lookupError}</p>}
          {suggestions.length > 0 && (
            <ul
              className="mt-1 max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
              role="listbox"
              aria-label="Address suggestions"
            >
              {suggestions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => applySuggestion(s)}
                    className="flex w-full flex-col items-start px-3 py-2 text-left text-xs hover:bg-emerald-50"
                  >
                    <span className="font-semibold text-slate-900">{s.label}</span>
                    <span className="text-slate-600">{s.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">
              Confirm pin on map (click or drag)
            </span>
            <span className="ps-tabular text-[11px] text-slate-500">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
          </div>
          <div
            ref={mapContainerRef}
            className="h-52 w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-100"
            aria-label="OpenStreetMap delivery pin selector"
          />
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={pinConfirmed}
              onChange={(e) => setPinConfirmed(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
            />
            I confirm this pin marks my delivery location
          </label>
        </div>

        {validationError && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {validationError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="ps-press rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="ps-press rounded-xl bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Save address
          </button>
        </div>
      </form>
    </div>
  );
}
