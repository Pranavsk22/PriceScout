import L from 'leaflet';
import { Briefcase, Home, LocateFixed, MapPin, Search, Tag, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Address, AddressTag } from '@/core';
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

const DEFAULT_INDIA_CENTER: [number, number] = [13.04, 80.23]; // Chennai

const ADDRESS_TAGS: ReadonlyArray<{
  tag: AddressTag;
  icon: typeof Home;
}> = [
  { tag: 'Home', icon: Home },
  { tag: 'Work', icon: Briefcase },
  { tag: 'Parents', icon: Users },
  { tag: 'Other', icon: Tag },
];

const PIN_ICON = L.divIcon({
  className: 'pricescout-map-pin',
  html: `<div style="width:24px;height:24px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:#047857;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});

export function AddressPickerModal({ initial, onSave, onClose }: AddressPickerModalProps) {
  const [selectedTag, setSelectedTag] = useState<AddressTag | undefined>(initial?.tag);
  const [customLabel, setCustomLabel] = useState(initial?.label ?? '');
  const [query, setQuery] = useState(initial?.text ?? '');
  const [streetHint, setStreetHint] = useState(initial?.streetHint ?? '');
  const [pinCode, setPinCode] = useState(initial?.pinCode ?? '');
  const [lat, setLat] = useState(initial?.lat ?? DEFAULT_INDIA_CENTER[0]);
  const [lng, setLng] = useState(initial?.lng ?? DEFAULT_INDIA_CENTER[1]);
  const [pinConfirmed, setPinConfirmed] = useState(Boolean(initial));
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const skipNextAutocompleteRef = useRef(Boolean(initial));
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [lat, lng],
      zoom: initial ? 15 : 11,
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
      setValidationError(null);
      try {
        const rev = await reverseGeocodeIndia(nextLat, nextLng);
        if (rev) {
          skipNextAutocompleteRef.current = true;
          setQuery(rev.text);
          if (rev.pinCode) {
            setPinCode(rev.pinCode);
          }
          setLookupStatus(`Pinned: ${rev.label}`);
        }
      } catch {
        // Offline reverse geocode keeps manual coordinates & PIN.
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
    const map = mapContainerRef.current ? mapRef.current : null;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([lat, lng]);
    map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: true });
  }, [lat, lng]);

  // Debounced live autocomplete as user types area, street, or 6-digit PIN code.
  useEffect(() => {
    if (skipNextAutocompleteRef.current) {
      skipNextAutocompleteRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const timer = window.setTimeout(() => {
      setSearching(true);
      setLookupError(null);

      const task = /^\d{6}$/.test(trimmed)
        ? lookupPinCodeIndia(trimmed, { signal: controller.signal }).then((hit) =>
            hit ? [hit] : [],
          )
        : searchIndianAddresses(trimmed, { signal: controller.signal, limit: 6 });

      void task
        .then((results) => {
          if (controller.signal.aborted) return;
          setSuggestions(results);
          if (results.length === 0) {
            setLookupError(
              'No matching Indian locality found. Try a 6-digit PIN or drag the pin.',
            );
          }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setLookupError(
            err instanceof Error
              ? err.message
              : 'Address lookup unavailable. Enter your PIN code and drag the map pin.',
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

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
      setValidationError(null);
      try {
        const rev = await reverseGeocodeIndia(coords.lat, coords.lng);
        if (rev) {
          skipNextAutocompleteRef.current = true;
          setQuery(rev.text);
          if (rev.pinCode) {
            setPinCode(rev.pinCode);
          }
          setLookupStatus(`Located (±${coords.accuracyMeters} m): ${rev.label}`);
        } else {
          setLookupStatus(
            `Found coordinates (±${coords.accuracyMeters} m). Enter your 6-digit PIN below.`,
          );
        }
      } catch {
        setLookupStatus(
          `Found coordinates (±${coords.accuracyMeters} m). Enter your 6-digit PIN below.`,
        );
      }
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : 'Could not read device location. Search your area or PIN instead.',
      );
    } finally {
      setLocating(false);
    }
  };

  const applySuggestion = (item: GeocodeSuggestion): void => {
    skipNextAutocompleteRef.current = true;
    setQuery(item.text);
    setLat(item.lat);
    setLng(item.lng);
    if (item.pinCode) {
      setPinCode(item.pinCode);
    }
    setPinConfirmed(true);
    setSuggestions([]);
    setLookupError(null);
    setValidationError(null);
    setLookupStatus(`Selected ${item.label}${item.pinCode ? ` (${item.pinCode})` : ''}`);
  };

  const handlePickTag = (tag: AddressTag): void => {
    setSelectedTag(tag);
    setValidationError(null);
    if (tag !== 'Other') {
      setCustomLabel(tag);
    } else if (customLabel === 'Home' || customLabel === 'Work' || customLabel === 'Parents') {
      setCustomLabel('');
    }
  };

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    const cleanPin = pinCode.trim();
    const cleanStreet = streetHint.trim();
    const cleanBaseText = query.trim();
    const cleanText = cleanStreet
      ? cleanBaseText.toLowerCase().includes(cleanStreet.toLowerCase())
        ? cleanBaseText
        : [cleanStreet, cleanBaseText].filter(Boolean).join(', ')
      : cleanBaseText || `PIN ${cleanPin}`;
    const cleanLabel =
      customLabel.trim() || (selectedTag && selectedTag !== 'Other' ? selectedTag : '');

    if (!/^\d{6}$/.test(cleanPin)) {
      setValidationError(
        'Enter a valid 6-digit Indian PIN code (pick a suggestion or type it).',
      );
      return;
    }
    if (!pinConfirmed && !cleanBaseText) {
      setValidationError('Pick an area suggestion, use your location, or click the map.');
      return;
    }
    if (!cleanLabel) {
      setValidationError('Save this address as Home, Work, Parents, or enter a custom name.');
      return;
    }

    const now = Date.now();
    onSave({
      id: initial?.id ?? `addr-${now}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      tag: selectedTag ?? 'Other',
      streetHint: cleanStreet || undefined,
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
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="address-modal-title" className="text-sm font-semibold text-slate-900">
                {initial ? 'Edit delivery location' : 'Where should we deliver?'}
              </h2>
              <p className="text-[11px] text-slate-500">
                No door or flat number needed — just your area/street and PIN code.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close address dialog"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step 1: Smart live autocomplete search + GPS */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="address-search-input"
              className="text-xs font-semibold text-slate-800"
            >
              1. Search area, street, or PIN code
            </label>
            <button
              type="button"
              onClick={() => void handleUseDeviceLocation()}
              disabled={locating}
              className="ps-press inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            >
              <LocateFixed className="h-3 w-3" aria-hidden="true" />
              {locating ? 'Locating…' : 'Use current location'}
            </button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="address-search-input"
              type="text"
              autoFocus={!initial}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (/^\d{6}$/.test(e.target.value.trim())) {
                  setPinCode(e.target.value.trim());
                }
              }}
              placeholder="e.g. Adyar, Perungalathur, or 600020"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
            {searching && (
              <span className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-slate-400">
                Searching…
              </span>
            )}
          </div>

          {suggestions.length > 0 && (
            <ul
              className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm"
              role="listbox"
              aria-label="Address suggestions"
            >
              {suggestions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => applySuggestion(s)}
                    className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-emerald-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{s.label}</p>
                      <p className="truncate text-[11px] text-slate-500">{s.text}</p>
                    </div>
                    {s.pinCode && (
                      <span className="ps-tabular shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        {s.pinCode}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {lookupStatus && <p className="text-[11px] text-emerald-800">{lookupStatus}</p>}
          {lookupError && <p className="text-[11px] text-amber-800">{lookupError}</p>}
        </div>

        {/* Step 2: Optional small street/landmark + 6-digit PIN code */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_132px]">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-slate-700">
              Street / landmark <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <input
              type="text"
              value={streetHint}
              onChange={(e) => setStreetHint(e.target.value)}
              placeholder="Near park, 2nd Cross Street…"
              className="rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-900"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-slate-700">PIN code *</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pinCode}
              onChange={(e) => {
                setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                setValidationError(null);
              }}
              placeholder="600020"
              className="ps-tabular rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs font-semibold text-slate-900"
            />
          </label>
        </div>

        {/* Compact map preview */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Adjust pin on map if needed</span>
            <span className="ps-tabular">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
          </div>
          <div
            ref={mapContainerRef}
            className="h-44 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
            aria-label="OpenStreetMap delivery pin selector"
          />
        </div>

        {/* Step 3: Save as tag (NO default Home!) */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-slate-800">
            2. Save this location as
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ADDRESS_TAGS.map(({ tag, icon: Icon }) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handlePickTag(tag)}
                  className={`ps-press inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    active
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {tag}
                </button>
              );
            })}
          </div>
          {(selectedTag === 'Other' ||
            (customLabel && !ADDRESS_TAGS.some((t) => t.tag === customLabel))) && (
            <input
              type="text"
              value={customLabel}
              onChange={(e) => {
                setCustomLabel(e.target.value);
                setValidationError(null);
              }}
              placeholder="Name this location (e.g. Hostel, Gym, Sister's place)"
              aria-label="Custom location name"
              className="mt-1 rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-900"
            />
          )}
        </div>

        {validationError && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {validationError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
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
            {initial ? 'Update location' : 'Save location'}
          </button>
        </div>
      </form>
    </div>
  );
}
