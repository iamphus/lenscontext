import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapTargetLanguageCode, translateTextFree } from '../src/lib/freeTranslate';
import { testProxyConnection, translateViaProxy } from '../src/lib/proxy';

describe('proxy & free fallback clients', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends payload and optional token to Cloudflare Worker /translate endpoint', async () => {
    let url = '';
    let tokenHeader: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      url = String(input);
      tokenHeader = (init?.headers as Record<string, string>)?.['X-LensContext-Token'] ?? null;
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            detected_text: '',
            domain: 'Software Engineering',
            translation: 'Bộ nhớ đệm cục bộ',
            note: '',
            modelUsed: 'flash',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const res = await translateViaProxy({
      proxyUrl: 'https://lenscontext-proxy.example.workers.dev/',
      proxyToken: 'secret-token',
      targetLanguage: 'Tiếng Việt',
      tier: 'flash',
      payload: {
        mode: 'text',
        pageTitle: 'MDN',
        surroundingContext: 'Local cache speeds up reads.',
        targetText: 'Local cache',
      },
    });

    expect(url).toBe('https://lenscontext-proxy.example.workers.dev/translate');
    expect(tokenHeader).toBe('secret-token');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.translation).toBe('Bộ nhớ đệm cục bộ');
      expect(res.data.modelUsed).toBe('flash');
    }
  });

  it('validates worker /health endpoint cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, configured: true }), { status: 200 }),
    );

    const res = await testProxyConnection('https://lenscontext-proxy.example.workers.dev');
    expect(res).toEqual({ ok: true, mode: 'proxy' });
  });

  it('maps target languages and translates text in zero-key fallback mode', async () => {
    expect(mapTargetLanguageCode('Tiếng Việt')).toBe('vi');
    expect(mapTargetLanguageCode('日本語')).toBe('ja');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([[['Xin chào thế giới', 'Hello world']]]), { status: 200 }),
    );

    const res = await translateTextFree(
      {
        mode: 'text',
        pageTitle: 'Demo',
        surroundingContext: 'Hello world',
        targetText: 'Hello world',
      },
      'Tiếng Việt',
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.translation).toBe('Xin chào thế giới');
      expect(res.data.modelUsed).toBe('free');
    }
  });
});
