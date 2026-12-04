import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGeminiJson, translateWithGemini } from '../src/lib/gemini';

describe('gemini client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses structured JSON including fenced fallback', () => {
    const parsed = parseGeminiJson(
      '```json\n{"detected_text":"Hello","domain":"UI Copy","translation":"Xin chào","note":""}\n```',
    );
    expect(parsed).toEqual({
      detected_text: 'Hello',
      domain: 'UI Copy',
      translation: 'Xin chào',
      note: '',
    });
  });

  it('returns MISSING_API_KEY without calling fetch when apiKey is empty', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await translateWithGemini({
      apiKey: '   ',
      targetLanguage: 'Tiếng Việt',
      tier: 'flash',
      payload: {
        mode: 'text',
        pageTitle: 'Docs',
        surroundingContext: 'Context text',
        targetText: 'Hello',
      },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('MISSING_API_KEY');
    }
  });

  it('routes pro tier to deep Gemini model with temperature 0.1 and strict JSON schema', async () => {
    let capturedUrl = '';
    const captured: { body?: { generationConfig?: Record<string, unknown> } } = {};

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      captured.body = JSON.parse(String(init?.body ?? '{}')) as {
        generationConfig?: Record<string, unknown>;
      };
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      detected_text: '元テキスト',
                      domain: 'Manga',
                      translation: 'Văn bản gốc',
                      note: 'Chơi chữ ngắn gọn.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const res = await translateWithGemini({
      apiKey: 'test-key-123',
      targetLanguage: 'Tiếng Việt',
      tier: 'pro',
      payload: {
        mode: 'image',
        pageTitle: 'Manga Reader',
        imageBase64: 'iVBORw0KGgo=',
        mimeType: 'image/png',
      },
    });

    expect(capturedUrl).toContain('/models/gemini-3.5-flash-lite:generateContent');
    const genCfg = captured.body?.generationConfig;
    expect(genCfg?.temperature).toBe(0.1);
    expect(genCfg?.responseMimeType).toBe('application/json');
    expect(genCfg?.responseSchema).toBeTruthy();

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.modelUsed).toBe('pro');
      expect(res.data.detected_text).toBe('元テキスト');
      expect(res.data.domain).toBe('Manga');
      expect(res.data.translation).toBe('Văn bản gốc');
      expect(res.data.note).toBe('Chơi chữ ngắn gọn.');
    }
  });

  it('classifies HTTP 429 as RATE_LIMIT', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
        status: 429,
      }),
    );

    const res = await translateWithGemini({
      apiKey: 'test-key-123',
      targetLanguage: 'Tiếng Việt',
      tier: 'flash',
      payload: {
        mode: 'text',
        pageTitle: 'Test',
        surroundingContext: 'Test sentence',
        targetText: 'Test',
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('RATE_LIMIT');
      expect(res.error.status).toBe(429);
    }
  });
});
