import type {
  ModelTier,
  TestConnectionResponse,
  TranslateResponse,
  TranslationPayload,
  TranslationResult,
} from '../types';
import { normalizeProxyUrl } from './config';
import { finalizeStreamedTranslation } from './streamParser';

const PROXY_TIMEOUT_MS = 50_000;

let lastPrewarmAt = 0;

/**
 * Quietly warms up TLS/HTTP2 connection + Singapore Cloudflare Worker isolate
 * when user triggers Alt+X or highlights text (throttled to once per 20s).
 */
export function prewarmProxy(proxyUrl: string, proxyToken?: string): void {
  const base = normalizeProxyUrl(proxyUrl);
  if (!base) return;

  const now = Date.now();
  if (now - lastPrewarmAt < 20_000) return;
  lastPrewarmAt = now;

  const headers: Record<string, string> = {};
  if (proxyToken?.trim()) {
    headers['X-LensContext-Token'] = proxyToken.trim();
  }

  void fetch(`${base}/health`, { method: 'GET', headers }).catch(() => {});
}

export async function translateViaProxy(params: {
  proxyUrl: string;
  proxyToken?: string;
  targetLanguage: string;
  payload: TranslationPayload;
  tier: ModelTier;
}): Promise<TranslateResponse> {
  const base = normalizeProxyUrl(params.proxyUrl);
  if (!base) {
    return {
      ok: false,
      error: {
        code: 'MISSING_API_KEY',
        message: 'Translation proxy is not configured.',
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.proxyToken?.trim()) {
    headers['X-LensContext-Token'] = params.proxyToken.trim();
  }

  try {
    const res = await fetch(`${base}/translate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetLanguage: params.targetLanguage,
        tier: params.tier,
        payload: params.payload,
      }),
      signal: controller.signal,
    });

    const json = (await res.json().catch(() => null)) as TranslateResponse | null;

    if (json && typeof json === 'object' && 'ok' in json) {
      return json;
    }

    if (res.status === 429) {
      return {
        ok: false,
        error: {
          code: 'RATE_LIMIT',
          status: 429,
          message: 'Rate limit exceeded. Please try again in a few seconds.',
        },
      };
    }

    return {
      ok: false,
      error: {
        code: 'API_ERROR',
        status: res.status,
        message: `Translation service error (HTTP ${res.status}).`,
      },
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: isAbort
          ? 'Translation request timed out. Please retry.'
          : 'Unable to reach translation service. Check your connection.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Streams live translation deltas from Worker /translate-stream via SSE so
 * translated words appear as soon as the first token arrives (~0.8–1.7s).
 */
export async function translateViaProxyStream(params: {
  proxyUrl: string;
  proxyToken?: string;
  targetLanguage: string;
  payload: TranslationPayload;
  tier: ModelTier;
  onAccumulatedText: (accumulated: string) => void;
  signal?: AbortSignal;
}): Promise<TranslateResponse> {
  const base = normalizeProxyUrl(params.proxyUrl);
  if (!base) {
    return {
      ok: false,
      error: {
        code: 'MISSING_API_KEY',
        message: 'Translation proxy is not configured.',
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.proxyToken?.trim()) {
    headers['X-LensContext-Token'] = params.proxyToken.trim();
  }

  try {
    const res = await fetch(`${base}/translate-stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetLanguage: params.targetLanguage,
        tier: params.tier,
        payload: params.payload,
      }),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      const errJson = (await res.json().catch(() => null)) as TranslateResponse | null;
      if (errJson && 'ok' in errJson && !errJson.ok) {
        return errJson;
      }
      return {
        ok: false,
        error: {
          code: res.status === 429 ? 'RATE_LIMIT' : 'API_ERROR',
          status: res.status,
          message: `Translation service error (HTTP ${res.status}).`,
        },
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let finalData: TranslationResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;

        try {
          const event = JSON.parse(jsonStr) as {
            delta?: string;
            done?: boolean;
            data?: TranslationResult;
            error?: { code?: string; message?: string };
          };

          if (event.error) {
            return {
              ok: false,
              error: {
                code: 'NETWORK_ERROR',
                message: event.error.message || 'Stream interrupted. Please retry.',
              },
            };
          }

          if (event.delta) {
            accumulated += event.delta;
            params.onAccumulatedText(accumulated);
          }

          if (event.done && event.data) {
            finalData = event.data;
          }
        } catch {
          // ignore malformed SSE frame
        }
      }
    }

    if (finalData && finalData.translation) {
      return { ok: true, data: finalData };
    }

    const fallbackParsed = finalizeStreamedTranslation(accumulated, params.payload.mode);
    if (fallbackParsed.translation) {
      return {
        ok: true,
        data: {
          ...fallbackParsed,
          modelUsed: params.tier,
        },
      };
    }

    return {
      ok: false,
      error: {
        code: 'PARSE_ERROR',
        message: 'Empty response from translation service. Please retry.',
      },
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: isAbort
          ? 'Translation request timed out. Please retry.'
          : 'Unable to reach translation service. Check your connection.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function testProxyConnection(
  proxyUrl: string,
  proxyToken?: string,
): Promise<TestConnectionResponse> {
  const base = normalizeProxyUrl(proxyUrl);
  if (!base) {
    return { ok: false, error: 'Missing Proxy URL.' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  const headers: Record<string, string> = {};
  if (proxyToken?.trim()) {
    headers['X-LensContext-Token'] = proxyToken.trim();
  }

  try {
    const res = await fetch(`${base}/health`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;

    if (res.ok && data?.ok) {
      return { ok: true, mode: 'proxy' };
    }
    return { ok: false, error: `Proxy error (HTTP ${res.status}).` };
  } catch {
    return { ok: false, error: 'Unable to connect to Proxy URL.' };
  } finally {
    clearTimeout(timeoutId);
  }
}
