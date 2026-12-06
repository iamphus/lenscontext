export interface Env {
  GEMINI_API_KEY: string;
  CLIENT_TOKEN?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  RATE_LIMIT_PER_HOUR?: string;
  DAILY_MAX_REQUESTS?: string;
  ALLOWED_ORIGINS?: string;
}

type ModelTier = 'flash' | 'pro';

interface TextPayload {
  mode: 'text';
  pageTitle: string;
  surroundingContext: string;
  targetText: string;
}

interface ImagePayload {
  mode: 'image';
  pageTitle: string;
  imageBase64: string;
  mimeType: 'image/png';
}

interface TranslateRequestBody {
  targetLanguage?: string;
  tier?: ModelTier;
  payload?: TextPayload | ImagePayload;
}

const MODEL_CANDIDATES: Record<ModelTier, readonly string[]> = {
  flash: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  pro: ['gemini-3.5-flash-lite'],
};

const UPSTREAM_TIMEOUT_TEXT_MS = 12_000;
const UPSTREAM_TIMEOUT_IMAGE_MS = 22_000;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_BODY_BYTES = 3 * 1024 * 1024; // 3 MB cap for lossless cropped PNGs

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    detected_text: { type: 'STRING' },
    domain: { type: 'STRING' },
    translation: { type: 'STRING' },
    note: { type: 'STRING' },
  },
  required: ['detected_text', 'domain', 'translation', 'note'],
} as const;

// Multi-tier per-isolate rate limiter (per-minute IP, per-hour IP, and daily circuit breaker)
const ipMinuteBuckets = new Map<string, number[]>();
const ipHourBuckets = new Map<string, number[]>();
let dailyWindowDay = '';
let dailyRequestCount = 0;

function checkRateLimit(
  ip: string,
  limitPerMinute: number,
  limitPerHour: number,
  dailyMax: number,
): { allowed: boolean; retryAfter: number; reason?: string } {
  const now = Date.now();
  const todayKey = new Date(now).toISOString().slice(0, 10);
  if (dailyWindowDay !== todayKey) {
    dailyWindowDay = todayKey;
    dailyRequestCount = 0;
  }
  if (dailyRequestCount >= dailyMax) {
    return {
      allowed: false,
      retryAfter: 3600,
      reason: 'Hệ thống đã đạt hạn mức miễn phí hôm nay. Vui lòng thử lại vào ngày mai.',
    };
  }

  const minuteMs = 60_000;
  const hourMs = 3_600_000;

  const minTimestamps = (ipMinuteBuckets.get(ip) ?? []).filter((t) => now - t < minuteMs);
  if (minTimestamps.length >= limitPerMinute) {
    const oldest = minTimestamps[0] ?? now;
    const retryAfter = Math.max(1, Math.ceil((oldest + minuteMs - now) / 1000));
    ipMinuteBuckets.set(ip, minTimestamps);
    return { allowed: false, retryAfter };
  }

  const hourTimestamps = (ipHourBuckets.get(ip) ?? []).filter((t) => now - t < hourMs);
  if (hourTimestamps.length >= limitPerHour) {
    const oldest = hourTimestamps[0] ?? now;
    const retryAfter = Math.max(1, Math.ceil((oldest + hourMs - now) / 1000));
    ipHourBuckets.set(ip, hourTimestamps);
    return {
      allowed: false,
      retryAfter,
      reason: 'Bạn đã đạt giới hạn lượt dịch trong giờ này. Vui lòng thử lại sau ít phút.',
    };
  }

  minTimestamps.push(now);
  hourTimestamps.push(now);
  dailyRequestCount += 1;
  ipMinuteBuckets.set(ip, minTimestamps);
  ipHourBuckets.set(ip, hourTimestamps);

  // Prevent unbounded growth on long-lived isolates
  if (ipMinuteBuckets.size > 3000) {
    for (const [key, list] of ipMinuteBuckets.entries()) {
      if (list.every((t) => now - t >= minuteMs)) {
        ipMinuteBuckets.delete(key);
      }
    }
  }
  if (ipHourBuckets.size > 3000) {
    for (const [key, list] of ipHourBuckets.entries()) {
      if (list.every((t) => now - t >= hourMs)) {
        ipHourBuckets.delete(key);
      }
    }
  }

  return { allowed: true, retryAfter: 0 };
}

function isOriginAllowed(env: Env, origin: string | null): boolean {
  const allowed = env.ALLOWED_ORIGINS?.trim() || 'chrome-extension://';
  if (allowed === '*') return true;

  // Reject normal web origins when restricted to extension origins
  if (!origin) return true; // Chrome extension service worker fetch may omit Origin
  const rules = allowed.split(',').map((s) => s.trim()).filter(Boolean);
  return rules.some((rule) =>
    rule.endsWith('://') ? origin.startsWith(rule) : origin === rule,
  );
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function corsHeaders(env: Env, origin: string | null): Record<string, string> {
  const allowOrigin = origin && isOriginAllowed(env, origin) ? origin : 'chrome-extension://*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-LensContext-Token',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

function buildSystemInstruction(targetLanguage: string, mode: 'text' | 'image'): string {
  if (mode === 'text') {
    return `Senior domain translator to ${targetLanguage}. Return strict JSON only. Translate ONLY <target_text> using <page_title> and <surrounding_context> for domain/pronoun accuracy; preserve tone and line breaks. Set "detected_text" to "". Set "domain" to 1-3 words. Set "note" to "" unless there is a tricky idiom/jargon (max 1 short sentence in ${targetLanguage}).`;
  }
  return `Senior OCR & domain translator to ${targetLanguage}. Return strict JSON only. First transcribe all visible image text in natural reading order into "detected_text", then translate accurately into "translation" using <page_title> for domain context, preserving line breaks. Set "domain" to 1-3 words. Set "note" to "" unless a tricky idiom/term needs 1 short sentence.`;
}

const PRIVACY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>LensContext — Privacy Policy</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0; padding: 40px 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      background: #ffffff; color: #111113; line-height: 1.6;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #141416; color: #f4f4f6; }
      .card { background: #1c1c1f; border-color: rgba(255,255,255,0.09); }
      .muted { color: #8e8e98; }
    }
    main { max-width: 680px; margin: 0 auto; }
    h1 { font-size: 24px; letter-spacing: -0.02em; margin: 0 0 6px; }
    h2 { font-size: 16px; letter-spacing: -0.01em; margin: 24px 0 8px; }
    p, li { font-size: 14.5px; }
    .muted { color: #6e6e77; font-size: 13px; }
    .card {
      margin-top: 20px; padding: 16px 18px; border-radius: 10px;
      background: #f7f7f8; border: 1px solid rgba(0,0,0,0.08);
    }
    ul { padding-left: 20px; }
  </style>
</head>
<body>
  <main>
    <h1>LensContext — Privacy Policy</h1>
    <p class="muted">Last updated: December 5, 2026</p>

    <div class="card">
      <strong>Summary:</strong> LensContext only processes text or cropped screen regions when you explicitly trigger a translation. We do not track browsing history, sell data, show ads, or store your translations on any remote server.
    </div>

    <h2>1. Data Processed on User Action</h2>
    <ul>
      <li><strong>Context Highlight Translation:</strong> When you highlight text and trigger translation, LensContext sends the highlighted text, up to ~600 characters of surrounding paragraph text, and the webpage title solely to produce an accurate domain-aware translation.</li>
      <li><strong>Region Snip &amp; OCR Translation:</strong> When you invoke Region Snip (<code>Alt+X</code> or toolbar button) and drag a selection box, LensContext captures the visible tab locally, crops only the selected region in your browser, and sends that cropped PNG along with the page title for OCR and translation.</li>
    </ul>

    <h2>2. Third-Party Processing</h2>
    <p>Translation requests are forwarded statelessly to Google Gemini API (and Google Translate for optional instant text preview) solely to return your translation result. Our proxy server does not persist request bodies, text, or images in any database.</p>

    <h2>3. Local Storage Only</h2>
    <p>All preferences (target language, theme, highlight mode, excluded domains), your optional personal Gemini API key, and your recent translation history (up to 20 items) are stored exclusively on your device using <code>chrome.storage.local</code> and can be cleared at any time inside the extension.</p>

    <h2>4. Permissions Used</h2>
    <ul>
      <li><code>storage</code>: Saves your preferences and local translation history on your device.</li>
      <li><code>activeTab</code> &amp; <code>scripting</code>: Captures the active viewport when you explicitly trigger Region Snip and renders the isolated Shadow DOM translation UI.</li>
      <li><code>contextMenus</code>: Adds right-click shortcuts for translating selected text or starting Region Snip.</li>
    </ul>

    <h2>5. Contact</h2>
    <p>If you have any privacy questions regarding LensContext, please reach out through the Chrome Web Store support page.</p>
  </main>
</body>
</html>`;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(env, origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/privacy') {
      return new Response(PRIVACY_HTML, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      const ok = Boolean(env.GEMINI_API_KEY?.trim());
      return jsonResponse({ ok }, ok ? 200 : 503, cors);
    }

    if (request.method !== 'POST' || url.pathname !== '/translate') {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', message: 'Not Found' } },
        404,
        cors,
      );
    }

    // Block cross-origin requests from regular websites
    if (!isOriginAllowed(env, origin)) {
      return jsonResponse(
        {
          ok: false,
          error: {
            code: 'INVALID_API_KEY',
            status: 403,
            message: 'Nguồn truy cập không được phép.',
          },
        },
        403,
        cors,
      );
    }

    // Shared client token check (blocks unauthorized direct curl/bot abuse)
    if (env.CLIENT_TOKEN?.trim()) {
      const provided = request.headers.get('X-LensContext-Token') ?? '';
      if (!constantTimeEquals(provided, env.CLIENT_TOKEN.trim())) {
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'INVALID_API_KEY',
              status: 401,
              message: 'Yêu cầu không hợp lệ.',
            },
          },
          401,
          cors,
        );
      }
    }

    if (!env.GEMINI_API_KEY?.trim()) {
      return jsonResponse(
        {
          ok: false,
          error: {
            code: 'MISSING_API_KEY',
            status: 503,
            message: 'Proxy server chưa cấu hình GEMINI_API_KEY.',
          },
        },
        503,
        cors,
      );
    }

    // 3-tier rate limit (per-minute IP, per-hour IP, daily circuit breaker)
    const ip =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      'unknown';
    const limitMin = Math.max(1, Number(env.RATE_LIMIT_PER_MINUTE) || 15);
    const limitHour = Math.max(1, Number(env.RATE_LIMIT_PER_HOUR) || 120);
    const dailyMax = Math.max(1, Number(env.DAILY_MAX_REQUESTS) || 1500);
    const rl = checkRateLimit(ip, limitMin, limitHour, dailyMax);
    if (!rl.allowed) {
      return jsonResponse(
        {
          ok: false,
          error: {
            code: 'RATE_LIMIT',
            status: 429,
            message:
              rl.reason ||
              `Bạn đang gửi yêu cầu quá nhanh. Vui lòng thử lại sau ${rl.retryAfter} giây.`,
          },
        },
        429,
        { ...cors, 'Retry-After': String(rl.retryAfter) },
      );
    }

    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse(
        {
          ok: false,
          error: {
            code: 'API_ERROR',
            status: 413,
            message: 'Vùng ảnh quá lớn. Hãy chọn vùng nhỏ hơn.',
          },
        },
        413,
        cors,
      );
    }

    let body: TranslateRequestBody;
    try {
      body = (await request.json()) as TranslateRequestBody;
    } catch {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', status: 400, message: 'Payload JSON không hợp lệ.' } },
        400,
        cors,
      );
    }

    const targetLanguage = body.targetLanguage?.trim() || 'Tiếng Việt';
    const tier: ModelTier = body.tier === 'pro' ? 'pro' : 'flash';
    const payload = body.payload;

    if (!payload || (payload.mode !== 'text' && payload.mode !== 'image')) {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', status: 400, message: 'Thiếu dữ liệu cần dịch.' } },
        400,
        cors,
      );
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: 'image/png'; data: string } }
    > = [];

    if (payload.mode === 'text') {
      parts.push({
        text: [
          `Target language: ${targetLanguage}`,
          `<page_title>${(payload.pageTitle || 'Webpage').slice(0, 200)}</page_title>`,
          `<surrounding_context>${(payload.surroundingContext || '').slice(0, 750)}</surrounding_context>`,
          `<target_text>${(payload.targetText || '').slice(0, 2000)}</target_text>`,
          'Translate ONLY <target_text> accurately in context into the target language.',
        ].join('\n'),
      });
    } else {
      parts.push({
        inlineData: {
          mimeType: 'image/png',
          data: payload.imageBase64,
        },
      });
      parts.push({
        text: [
          `Target language: ${targetLanguage}`,
          `<page_title>${(payload.pageTitle || 'Webpage').slice(0, 200)}</page_title>`,
          'Step 1: Accurately transcribe every piece of visible text in this cropped image into "detected_text" preserving reading order and line breaks.',
          `Step 2: Translate the transcribed text accurately into ${targetLanguage} in "translation".`,
        ].join('\n'),
      });
    }

    const candidates = MODEL_CANDIDATES[tier];
    const thinkingLevel = tier === 'pro' ? 'MEDIUM' : 'MINIMAL';

    const buildBody = (includeThinking: boolean) =>
      JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(targetLanguage, payload.mode) }],
        },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: payload.mode === 'image' ? 2048 : 1024,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          ...(includeThinking ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });

    try {
      type UpstreamGeminiJson = {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
        }>;
        error?: { message?: string };
      };
      let upstream: Response | null = null;
      let upstreamJson: UpstreamGeminiJson | null = null;
      let usedModel = candidates[0];
      const upstreamStart = Date.now();

      const upstreamTimeoutMs =
        payload.mode === 'image' ? UPSTREAM_TIMEOUT_IMAGE_MS : UPSTREAM_TIMEOUT_TEXT_MS;

      for (const modelId of candidates) {
        usedModel = modelId;
        const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
        try {
          upstream = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: buildBody(true),
            signal: AbortSignal.timeout(upstreamTimeoutMs),
          });
          upstreamJson = (await upstream.json().catch(() => null)) as UpstreamGeminiJson | null;

          // If a specific model rejects thinkingConfig with HTTP 400, retry once without thinkingConfig
          if (
            upstream.status === 400 &&
            (upstreamJson?.error?.message || '').toLowerCase().includes('thinking')
          ) {
            upstream = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: buildBody(false),
              signal: AbortSignal.timeout(upstreamTimeoutMs),
            });
            upstreamJson = (await upstream.json().catch(() => null)) as UpstreamGeminiJson | null;
          }

          if (upstream.ok) {
            break;
          }
          // Fall back to next candidate if model unavailable or timed out
          if (upstream.status !== 404 && upstream.status !== 403 && upstream.status !== 503) {
            break;
          }
        } catch {
          upstream = null;
          upstreamJson = null;
          // Timeout/network abort -> try next candidate
        }
      }
      const upstreamMs = Date.now() - upstreamStart;

      if (!upstream || !upstream.ok) {
        const status = upstream?.status ?? 502;
        if (status === 429) {
          return jsonResponse(
            {
              ok: false,
              error: {
                code: 'RATE_LIMIT',
                status: 429,
                message: 'Máy chủ dịch đang bận (429). Vui lòng thử lại sau vài giây.',
              },
            },
            429,
            cors,
          );
        }
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'API_ERROR',
              status,
              message: upstreamJson?.error?.message || `Lỗi Gemini API (${status}).`,
            },
          },
          status,
          cors,
        );
      }

      const rawText = upstreamJson?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();

      if (!rawText) {
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'PARSE_ERROR',
              message: 'Không nhận được kết quả dịch. Vui lòng thử lại.',
            },
          },
          502,
          cors,
        );
      }

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as {
        detected_text?: string;
        domain?: string;
        translation?: string;
        note?: string;
      };

      if (typeof parsed.translation !== 'string') {
        throw new Error('Missing translation');
      }

      return jsonResponse(
        {
          ok: true,
          data: {
            detected_text:
              payload.mode === 'text' ? '' : (parsed.detected_text ?? '').trim(),
            domain: (parsed.domain ?? '').trim() || 'General',
            translation: parsed.translation.trim(),
            note: (parsed.note ?? '').trim(),
            modelUsed: tier,
          },
        },
        200,
        {
          ...cors,
          'X-LC-Model': usedModel,
          'X-LC-Upstream-Ms': String(upstreamMs),
        },
      );
    } catch {
      return jsonResponse(
        {
          ok: false,
          error: {
            code: 'NETWORK_ERROR',
            message: 'Không thể kết nối tới dịch vụ dịch. Vui lòng thử lại.',
          },
        },
        502,
        cors,
      );
    }
  },
};
