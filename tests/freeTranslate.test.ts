import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapTargetLanguageCode, translateTextFree } from '../src/lib/freeTranslate';
import type { TextTranslationPayload } from '../src/types';

const payload: TextTranslationPayload = {
  mode: 'text',
  pageTitle: 'Docs',
  surroundingContext: '',
  targetText: 'Hello world',
};

function mockFetch(response: Partial<Response> | Error) {
  const fn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response as Response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('freeTranslate', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should map known target languages to Google Translate codes', () => {
    expect(mapTargetLanguageCode('English')).toBe('en');
    expect(mapTargetLanguageCode('中文 (繁體)')).toBe('zh-TW');
  });

  it('should fall back to Vietnamese when target language is unknown', () => {
    expect(mapTargetLanguageCode('Klingon')).toBe('vi');
  });

  it('should join all translated segments when response is valid', async () => {
    const fetchMock = mockFetch({
      ok: true,
      json: async () => [[['Xin chào ', 'Hello '], ['thế giới', 'world']], null, 'en'],
    });

    const result = await translateTextFree(payload, 'Tiếng Việt');

    expect(result).toEqual({
      ok: true,
      data: {
        detected_text: '',
        domain: 'Quick Translate',
        translation: 'Xin chào thế giới',
        note: '',
        modelUsed: 'free',
      },
    });
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('tl=vi');
    expect(url).toContain('q=Hello%20world');
  });

  it('should return API_ERROR with status when response is not ok', async () => {
    mockFetch({ ok: false, status: 429 });

    const result = await translateTextFree(payload, 'English');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('API_ERROR');
      expect(result.error.status).toBe(429);
    }
  });

  it('should return PARSE_ERROR when response has no translated segments', async () => {
    mockFetch({ ok: true, json: async () => [null] });

    const result = await translateTextFree(payload, 'English');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PARSE_ERROR');
  });

  it('should return NETWORK_ERROR when fetch throws', async () => {
    mockFetch(new TypeError('Failed to fetch'));

    const result = await translateTextFree(payload, 'English');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NETWORK_ERROR');
  });
});
