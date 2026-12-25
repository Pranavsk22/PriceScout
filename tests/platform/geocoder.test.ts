import { describe, expect, it } from 'vitest';
import { lookupPinCodeIndia, searchIndianAddresses } from '@/platform/geocoder';

describe('Photon geocoder client', () => {
  it('filters results to India and validates GeoJSON with Zod', async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              geometry: { type: 'Point', coordinates: [77.6412, 12.9716] },
              properties: {
                name: 'Indiranagar',
                city: 'Bengaluru',
                state: 'Karnataka',
                postcode: '560038',
                countrycode: 'IN',
              },
            },
            {
              geometry: { type: 'Point', coordinates: [-0.1276, 51.5072] },
              properties: {
                name: 'London',
                countrycode: 'GB',
              },
            },
          ],
        }),
        { status: 200 },
      );

    const results = await searchIndianAddresses('Indiranagar', { fetchImpl: fakeFetch });
    expect(results).toHaveLength(1);
    expect(results[0]?.pinCode).toBe('560038');
    expect(results[0]?.lat).toBeCloseTo(12.9716, 4);
  });

  it('looks up a 6-digit Indian PIN code directly and rejects invalid PINs', async () => {
    await expect(lookupPinCodeIndia('5600')).rejects.toThrow(/6 digits/i);

    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              geometry: { type: 'Point', coordinates: [77.6412, 12.9784] },
              properties: {
                name: 'Indiranagar SO',
                city: 'Bengaluru',
                state: 'Karnataka',
                postcode: '560038',
                countrycode: 'IN',
              },
            },
          ],
        }),
        { status: 200 },
      );

    const match = await lookupPinCodeIndia('560038', { fetchImpl: fakeFetch });
    expect(match?.pinCode).toBe('560038');
    expect(match?.label).toBe('Indiranagar SO');
  });

  it('returns empty array for short queries without fetching', async () => {
    let called = false;
    const fakeFetch: typeof fetch = async () => {
      called = true;
      return new Response('{}');
    };
    const res = await searchIndianAddresses('ab', { fetchImpl: fakeFetch });
    expect(res).toEqual([]);
    expect(called).toBe(false);
  });
});
