import { describe, expect, it, vi } from 'vitest';
import {
  buildSanitizedAiMatchPayload,
  suggestBestProductMatchWithAi,
} from '@/platform/ai-matcher';

describe('Optional AI product matcher (F12, NFR-07, NFR-09)', () => {
  it('strips prices and 6-digit PIN codes so only product names are sent', () => {
    const payload = buildSanitizedAiMatchPayload({
      requestedName: 'Salt ₹21',
      requestedBrand: 'Tata',
      requestedVariant: 'iodised 600063',
      candidateTitles: [
        'Tata Salt Vacuum Evaporated Iodised 1 kg ₹33',
        'Aashirvaad Atta 5 kg 600063 ₹315',
      ],
    });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('₹');
    expect(serialized).not.toContain('600063');
    expect(payload.requested).toBe('Tata iodised Salt');
    expect(payload.candidates[0]).toBe('Tata Salt Vacuum Evaporated Iodised 1 kg');
  });

  it('returns null when API key is blank', async () => {
    const res = await suggestBestProductMatchWithAi({
      apiKey: '   ',
      requestedName: 'Milk',
      candidateTitles: ['Amul Taaza Toned Milk'],
    });
    expect(res).toBeNull();
  });

  it('validates Gemini JSON output with Zod and guards out-of-range indexes', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: '{"bestIndex": 1, "reason": "Same brand and variant"}' }],
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const valid = await suggestBestProductMatchWithAi({
      apiKey: 'test-key-only',
      requestedName: 'Atta',
      requestedBrand: 'Aashirvaad',
      candidateTitles: ['Pillsbury Atta', 'Aashirvaad Superior MP Chakki Atta'],
      fetchImpl: mockFetch,
    });
    expect(valid).toEqual({ bestIndex: 1, reason: 'Same brand and variant' });

    const outOfRangeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: '{"bestIndex": 99, "reason": "Bad index"}' }],
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const guarded = await suggestBestProductMatchWithAi({
      apiKey: 'test-key-only',
      requestedName: 'Atta',
      candidateTitles: ['Aashirvaad Atta'],
      fetchImpl: outOfRangeFetch,
    });
    expect(guarded?.bestIndex).toBe(-1);
  });

  it('rejects malformed non-JSON AI responses safely', async () => {
    const badFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'not json at all' }] } }],
      }),
    }) as unknown as typeof fetch;

    await expect(
      suggestBestProductMatchWithAi({
        apiKey: 'test-key-only',
        requestedName: 'Salt',
        candidateTitles: ['Tata Salt'],
        fetchImpl: badFetch,
      }),
    ).rejects.toThrow(/JSON/i);
  });
});
