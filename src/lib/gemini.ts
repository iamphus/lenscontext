import {
  MODEL_IDS,
  type GeminiTranslationSchema,
  type ModelTier,
  type TestConnectionResponse,
  type TranslateResponse,
  type TranslationError,
  type TranslationPayload,
} from '../types';
import {
  buildImageUserPrompt,
  buildSystemInstruction,
  buildTextUserPrompt,
} from './prompts';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 45_000;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    detected_text: {
      type: 'STRING',
      description: 'Exact original text read from image (empty string if text mode)',
    },
    domain: {
      type: 'STRING',
      description: 'Detected domain/context in 1-3 words (e.g., Software Engineering, Manga, Finance)',
    },
    translation: {
      type: 'STRING',
      description: 'Natural, accurate translation in the target language preserving line breaks/layout',
    },
    note: {
      type: 'STRING',
      description:
        'Optional 1-sentence concise note ONLY if there is an idiom, pun, or tricky technical term; otherwise empty string',
    },
  },
  required: ['detected_text', 'domain', 'translation', 'note'],
} as const;

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function classifyHttpError(status: number, apiMessage?: string): TranslationError {
  if (status === 400 || status === 401 || status === 403) {
    const lower = (apiMessage || '').toLowerCase();
    if (
      status === 401 ||
      status === 403 ||
      lower.includes('api key') ||
      lower.includes('invalid')
    ) {
      return {
        code: 'INVALID_API_KEY',
        status,
        message: 'Gemini API Key không hợp lệ hoặc chưa có quyền truy cập. Kiểm tra lại trong Settings.',
      };
    }
  }

  if (status === 429) {
    return {
      code: 'RATE_LIMIT',
      status,
      message: 'Đã chạm giới hạn tần suất Gemini API (429). Vui lòng đợi vài giây rồi thử lại.',
    };
  }

  return {
    code: 'API_ERROR',
    status,
    message: apiMessage
      ? `Lỗi Gemini API (${status}): ${apiMessage}`
      : `Yêu cầu dịch thất bại (HTTP ${status}).`,
  };
}

export function parseGeminiJson(rawText: string): GeminiTranslationSchema {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<GeminiTranslationSchema>;

  if (typeof parsed.translation !== 'string') {
    throw new Error('Missing translation field in Gemini response.');
  }

  return {
    detected_text: typeof parsed.detected_text === 'string' ? parsed.detected_text.trim() : '',
    domain: typeof parsed.domain === 'string' && parsed.domain.trim() ? parsed.domain.trim() : 'General',
    translation: parsed.translation.trim(),
    note: typeof parsed.note === 'string' ? parsed.note.trim() : '',
  };
}

export async function translateWithGemini(params: {
  apiKey: string;
  targetLanguage: string;
  payload: TranslationPayload;
  tier: ModelTier;
}): Promise<TranslateResponse> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: {
        code: 'MISSING_API_KEY',
        message: 'Chưa có Gemini API Key. Mở cài đặt LensContext để thêm khóa API của bạn.',
      },
    };
  }

  const modelId = MODEL_IDS[params.tier];
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: 'image/png'; data: string } }
  > = [];

  if (params.payload.mode === 'text') {
    parts.push({ text: buildTextUserPrompt(params.payload, params.targetLanguage) });
  } else {
    parts.push({
      inlineData: {
        mimeType: 'image/png',
        data: params.payload.imageBase64,
      },
    });
    parts.push({ text: buildImageUserPrompt(params.payload, params.targetLanguage) });
  }

  const body = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(params.targetLanguage) }],
    },
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: params.payload.mode === 'image' ? 2048 : 1024,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
      thinkingConfig: {
        thinkingLevel: params.tier === 'pro' ? 'MEDIUM' : 'MINIMAL',
      },
    },
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    let json: GeminiGenerateContentResponse | null = null;
    try {
      json = (await res.json()) as GeminiGenerateContentResponse;
    } catch {
      json = null;
    }

    if (!res.ok) {
      return {
        ok: false,
        error: classifyHttpError(res.status, json?.error?.message),
      };
    }

    const rawText = json?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      const finishReason = json?.candidates?.[0]?.finishReason;
      return {
        ok: false,
        error: {
          code: 'PARSE_ERROR',
          message: finishReason
            ? `Gemini không trả về nội dung (finishReason: ${finishReason}).`
            : 'Gemini trả về phản hồi rỗng. Vui lòng thử lại.',
        },
      };
    }

    try {
      const parsed = parseGeminiJson(rawText);
      return {
        ok: true,
        data: {
          ...parsed,
          // Guarantee empty string in text mode per schema contract
          detected_text: params.payload.mode === 'text' ? '' : parsed.detected_text,
          modelUsed: params.tier,
        },
      };
    } catch {
      return {
        ok: false,
        error: {
          code: 'PARSE_ERROR',
          message: 'Không thể đọc cấu trúc JSON từ Gemini. Vui lòng thử lại.',
        },
      };
    }
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: isAbort
          ? 'Yêu cầu tới Gemini API quá thời gian chờ. Vui lòng thử lại.'
          : 'Không thể kết nối tới Gemini API. Kiểm tra kết nối mạng của bạn.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Validates the user's Gemini API key with a zero-token metadata check on gemini-2.5-flash.
 */
export async function testGeminiConnection(apiKey: string): Promise<TestConnectionResponse> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: 'Nhập Gemini API Key trước khi kiểm tra.' };
  }

  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(MODEL_IDS.flash)}?key=${encodeURIComponent(trimmed)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
    });

    if (res.ok) {
      return { ok: true };
    }

    let message = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data?.error?.message) {
        message = data.error.message;
      }
    } catch {
      // ignore json parse failure
    }

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return { ok: false, error: 'API Key không hợp lệ hoặc bị từ chối.' };
    }
    return { ok: false, error: message };
  } catch {
    return { ok: false, error: 'Lỗi kết nối mạng tới Gemini API.' };
  } finally {
    clearTimeout(timeoutId);
  }
}
