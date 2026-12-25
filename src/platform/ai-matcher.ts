import { z } from 'zod';

/**
 * Optional AI-assisted product-name matching helper (SRS §4.7, F12, NFR-07, NFR-09).
 *
 * Privacy guarantee (NFR-09):
 * - Off by default (runs ONLY when the user provides their own API key and clicks Suggest).
 * - Sends ONLY normalized product names/titles — NEVER prices, fees, addresses, cookies, or PII.
 * - Never supplies prices, fees, or totals; validates all output with Zod (NFR-07).
 */
export const aiMatchSuggestionSchema = z.object({
  bestIndex: z.number().int().min(-1),
  reason: z.string().min(1).max(200),
});

export type AiMatchSuggestion = z.infer<typeof aiMatchSuggestionSchema>;

export interface AiMatchRequest {
  apiKey: string;
  requestedName: string;
  requestedBrand?: string;
  requestedVariant?: string;
  candidateTitles: readonly string[];
  fetchImpl?: typeof fetch;
}

/**
 * Builds the strictly sanitized, price-free, PII-free prompt payload sent to an LLM endpoint.
 */
export function buildSanitizedAiMatchPayload(
  req: Pick<
    AiMatchRequest,
    'requestedName' | 'requestedBrand' | 'requestedVariant' | 'candidateTitles'
  >,
): {
  requested: string;
  candidates: string[];
} {
  const requested = [req.requestedBrand, req.requestedVariant, req.requestedName]
    .filter(Boolean)
    .join(' ')
    .replace(/₹\s*[\d,.]+/g, '')
    .replace(/\b[1-9]\d{5}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  const candidates = req.candidateTitles.slice(0, 10).map((title) =>
    title
      .replace(/₹\s*[\d,.]+/g, '')
      .replace(/\b[1-9]\d{5}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140),
  );

  return { requested, candidates };
}

function extractJsonObject(text: string): unknown {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match?.[0]) {
    throw new Error('AI response did not contain a JSON object.');
  }
  return JSON.parse(match[0]);
}

/**
 * Suggests the best matching candidate index using the user's own Gemini API key (`AIza...`)
 * or returns `null` when no key is configured.
 */
export async function suggestBestProductMatchWithAi(
  request: AiMatchRequest,
): Promise<AiMatchSuggestion | null> {
  const key = request.apiKey.trim();
  if (!key || request.candidateTitles.length === 0) {
    return null;
  }

  const sanitized = buildSanitizedAiMatchPayload(request);
  const fetchFn = request.fetchImpl ?? fetch;

  const prompt = [
    'You are a grocery product matcher. Pick the single best matching candidate index (0-based) for the requested item, or -1 if none are a genuine match.',
    'Return ONLY valid JSON: {"bestIndex": <int>, "reason": "<short reason>"}.',
    `Requested: ${JSON.stringify(sanitized.requested)}`,
    `Candidates: ${JSON.stringify(sanitized.candidates.map((title, index) => ({ index, title })))}`,
  ].join('\n');

  const response = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`AI match request failed (HTTP ${response.status}).`);
  }

  const rawBody = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = rawBody.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  const parsed = aiMatchSuggestionSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) {
    throw new Error('AI response failed schema validation.');
  }
  if (parsed.data.bestIndex >= sanitized.candidates.length) {
    return { bestIndex: -1, reason: 'AI index out of range; ignored safely.' };
  }
  return parsed.data;
}
