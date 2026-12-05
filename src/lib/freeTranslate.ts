import type { TextTranslationPayload, TranslateResponse } from '../types';

const LANG_CODE_MAP: Record<string, string> = {
  'Tiếng Việt': 'vi',
  English: 'en',
  日本語: 'ja',
  한국어: 'ko',
  '中文 (简体)': 'zh-CN',
  '中文 (繁體)': 'zh-TW',
  Français: 'fr',
  Deutsch: 'de',
  Español: 'es',
  ภาษาไทย: 'th',
};

export function mapTargetLanguageCode(targetLanguage: string): string {
  return LANG_CODE_MAP[targetLanguage] ?? 'vi';
}

/**
 * Zero-setup fallback translator for Text Mode when neither a Cloudflare Proxy URL
 * nor a personal Gemini API Key has been configured yet.
 */
export async function translateTextFree(
  payload: TextTranslationPayload,
  targetLanguage: string,
): Promise<TranslateResponse> {
  const tl = mapTargetLanguageCode(targetLanguage);
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    tl,
  )}&dt=t&q=${encodeURIComponent(payload.targetText)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    if (!res.ok) {
      return {
        ok: false,
        error: {
          code: 'API_ERROR',
          status: res.status,
          message: `Không thể dịch nhanh lúc này (HTTP ${res.status}).`,
        },
      };
    }

    const data = (await res.json()) as [Array<[string, string]>, ...unknown[]];
    const segments = Array.isArray(data?.[0]) ? data[0] : [];
    const translated = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();

    if (!translated) {
      return {
        ok: false,
        error: {
          code: 'PARSE_ERROR',
          message: 'Không nhận được kết quả dịch. Vui lòng thử lại.',
        },
      };
    }

    return {
      ok: true,
      data: {
        detected_text: '',
        domain: 'Quick Translate',
        translation: translated,
        note: '',
        modelUsed: 'free',
      },
    };
  } catch {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: 'Lỗi kết nối mạng khi dịch. Vui lòng thử lại.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
