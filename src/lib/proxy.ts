import type {
  ModelTier,
  TestConnectionResponse,
  TranslateResponse,
  TranslationPayload,
} from '../types';
import { normalizeProxyUrl } from './config';

const PROXY_TIMEOUT_MS = 50_000;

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
        message: 'Chưa cấu hình máy chủ dịch Proxy hoặc Gemini API Key.',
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
          message: 'Bạn đang gửi yêu cầu quá nhanh. Vui lòng thử lại sau vài giây.',
        },
      };
    }

    return {
      ok: false,
      error: {
        code: 'API_ERROR',
        status: res.status,
        message: `Proxy dịch phản hồi lỗi (HTTP ${res.status}).`,
      },
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: isAbort
          ? 'Yêu cầu tới máy chủ dịch quá thời gian chờ. Vui lòng thử lại.'
          : 'Không thể kết nối tới máy chủ dịch Proxy. Kiểm tra kết nối mạng hoặc URL.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function testProxyConnection(
  proxyUrl: string,
  proxyToken?: string,
): Promise<TestConnectionResponse> {
  const base = normalizeProxyUrl(proxyUrl);
  if (!base) {
    return { ok: false, error: 'Chưa có địa chỉ Proxy URL.' };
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
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      configured?: boolean;
    } | null;

    if (res.ok && data?.ok) {
      return { ok: true, mode: 'proxy' };
    }
    if (data && data.configured === false) {
      return { ok: false, error: 'Worker đã chạy nhưng chưa set secret GEMINI_API_KEY.' };
    }
    return { ok: false, error: `Proxy phản hồi lỗi (HTTP ${res.status}).` };
  } catch {
    return { ok: false, error: 'Không thể kết nối tới Proxy URL.' };
  } finally {
    clearTimeout(timeoutId);
  }
}
