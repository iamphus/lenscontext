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
  upscaled?: boolean;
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
const HEDGE_DELAY_MS = 1_150;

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

// Multi-tier per-isolate rate limiter + adaptive hedge throttle to protect Gemini quota
const ipMinuteBuckets = new Map<string, number[]>();
const ipHourBuckets = new Map<string, number[]>();
let globalMinuteTimestamps: number[] = [];
let lastUpstream429At = 0;
let dailyWindowDay = '';
let dailyRequestCount = 0;

function shouldEnableHedging(): boolean {
  const now = Date.now();
  // Disable hedging for 5 minutes after any upstream 429 to conserve Gemini RPM
  if (now - lastUpstream429At < 5 * 60_000) {
    return false;
  }
  globalMinuteTimestamps = globalMinuteTimestamps.filter((t) => now - t < 60_000);
  // Under heavy load (>= 8 req/min globally), avoid duplicate hedged calls
  return globalMinuteTimestamps.length < 8;
}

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
  globalMinuteTimestamps.push(now);
  dailyRequestCount += 1;
  ipMinuteBuckets.set(ip, minTimestamps);
  ipHourBuckets.set(ip, hourTimestamps);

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
  if (!origin) return true;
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

function buildJsonSystemInstruction(targetLanguage: string, mode: 'text' | 'image'): string {
  if (mode === 'text') {
    return `Senior domain translator to ${targetLanguage}. Return strict JSON only. Translate ONLY <target_text> using <page_title> and <surrounding_context> for domain/pronoun accuracy; preserve tone and line breaks. Set "detected_text" to "". Set "domain" to 1-3 words. Set "note" to "" unless a tricky idiom/term needs 1 short sentence in ${targetLanguage}.`;
  }
  return `Senior OCR & domain translator to ${targetLanguage}. Return strict JSON only. Transcribe visible image text into "detected_text" and translate accurately into "translation" using <page_title> for domain context, preserving line breaks. Set "domain" to 1-3 words. Set "note" to "" unless a tricky idiom/term needs 1 short sentence.`;
}

function buildStreamSystemInstruction(targetLanguage: string, mode: 'text' | 'image'): string {
  if (mode === 'text') {
    return [
      `Senior domain translator to ${targetLanguage}. No filler.`,
      `Translate ONLY <target_text> using <page_title> and <surrounding_context> for domain accuracy, preserving line breaks.`,
      `Output strictly these XML tags in exact order:`,
      `<translation>translated text</translation>`,
      `<domain>1-3 word domain</domain>`,
      `<note>1 short sentence in ${targetLanguage} ONLY for tricky idioms/jargon, else empty</note>`,
    ].join('\n');
  }
  return [
    `Senior OCR & domain translator to ${targetLanguage}. No filler.`,
    `Read all visible text in the image (natural reading order) and translate accurately using <page_title> for domain context, preserving line breaks.`,
    `Output strictly these XML tags in exact order so translation streams first:`,
    `<translation>natural translation</translation>`,
    `<domain>1-3 word domain</domain>`,
    `<source>exact original OCR text</source>`,
    `<note>1 short sentence in ${targetLanguage} ONLY for tricky idioms/terms, else empty</note>`,
  ].join('\n');
}

const PROMPT_TAG_PATTERN = /<(\/?)(page_title|surrounding_context|target_text)\s*>/gi;

// Keep untrusted page text from closing our prompt delimiters early.
function neutralizePromptTags(value: string): string {
  return value.replace(PROMPT_TAG_PATTERN, '\u2039$1$2\u203a');
}

function buildUserParts(payload: TextPayload | ImagePayload, targetLanguage: string) {
  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: 'image/png'; data: string } }
  > = [];

  if (payload.mode === 'text') {
    parts.push({
      text: [
        `Target: ${targetLanguage}`,
        `<page_title>${neutralizePromptTags((payload.pageTitle || 'Webpage').slice(0, 160))}</page_title>`,
        `<surrounding_context>${neutralizePromptTags((payload.surroundingContext || '').slice(0, 650))}</surrounding_context>`,
        `<target_text>${neutralizePromptTags((payload.targetText || '').slice(0, 2000))}</target_text>`,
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
      text: `Target: ${targetLanguage}\n<page_title>${neutralizePromptTags((payload.pageTitle || 'Webpage').slice(0, 160))}</page_title>\nTranslate all visible text in this image.`,
    });
  }

  return parts;
}

async function computeCacheUrl(
  urlOrigin: string,
  targetLanguage: string,
  tier: ModelTier,
  payload: TextPayload | ImagePayload,
): Promise<string> {
  const rawKey =
    payload.mode === 'text'
      ? `v2|${targetLanguage}|${tier}|text|${payload.pageTitle}|${payload.targetText}|${payload.surroundingContext}`
      : `v2|${targetLanguage}|${tier}|img|${payload.pageTitle}|${payload.imageBase64.length}|${payload.imageBase64.slice(0, 128)}|${payload.imageBase64.slice(-128)}`;

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawKey));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${urlOrigin}/__cache/translate/${hex}`;
}

type UpstreamGeminiJson = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  error?: { message?: string };
};

async function fetchGeminiWithThinkingFallback(
  modelId: string,
  apiKey: string,
  buildBody: (includeThinking: boolean, includeMediaRes: boolean) => string,
  timeoutMs: number,
  streaming: boolean,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const method = streaming ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelId)}:${method}key=${encodeURIComponent(apiKey)}`;

  const combineSignal = (ms: number): AbortSignal => {
    const timeoutSig = AbortSignal.timeout(ms);
    if (!externalSignal) return timeoutSig;
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (externalSignal.aborted || timeoutSig.aborted) {
      ctrl.abort();
      return ctrl.signal;
    }
    externalSignal.addEventListener('abort', onAbort, { once: true });
    timeoutSig.addEventListener('abort', onAbort, { once: true });
    return ctrl.signal;
  };

  let res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: buildBody(true, true),
    signal: combineSignal(timeoutMs),
  });

  if (res.status === 400) {
    const errText = await res.clone().text().catch(() => '');
    const lower = errText.toLowerCase();
    if (lower.includes('mediaresolution') || lower.includes('media_resolution') || lower.includes('thinking')) {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: buildBody(!lower.includes('thinking'), !lower.includes('media')),
        signal: combineSignal(timeoutMs),
      });
    }
  }

  return res;
}

/**
 * Hedged request racing: calls primary model immediately; if it hasn't responded
 * within HEDGE_DELAY_MS (tail-latency straggler), fires secondary model in parallel
 * and returns whichever succeeds first while aborting the slower one.
 */
async function raceHedgedGemini(params: {
  candidates: readonly string[];
  apiKey: string;
  buildBody: (includeThinking: boolean, includeMediaRes: boolean) => string;
  timeoutMs: number;
  streaming: boolean;
  allowHedge: boolean;
}): Promise<{ response: Response; modelId: string }> {
  const { candidates, apiKey, buildBody, timeoutMs, streaming, allowHedge } = params;

  if (candidates.length === 1 || !allowHedge) {
    const response = await fetchGeminiWithThinkingFallback(
      candidates[0],
      apiKey,
      buildBody,
      timeoutMs,
      streaming,
    );
    if (response.status === 429) {
      lastUpstream429At = Date.now();
    }
    return { response, modelId: candidates[0] };
  }

  const ctrl1 = new AbortController();
  const ctrl2 = new AbortController();

  const attempt1 = fetchGeminiWithThinkingFallback(
    candidates[0],
    apiKey,
    buildBody,
    timeoutMs,
    streaming,
    ctrl1.signal,
  ).then((response) => {
    if (!response.ok) {
      throw { response, modelId: candidates[0] };
    }
    ctrl2.abort();
    return { response, modelId: candidates[0] };
  });

  let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
  const attempt2 = new Promise<{ response: Response; modelId: string }>((resolve, reject) => {
    const launchSecond = () => {
      if (ctrl2.signal.aborted) {
        reject(new Error('aborted'));
        return;
      }
      fetchGeminiWithThinkingFallback(
        candidates[1],
        apiKey,
        buildBody,
        timeoutMs,
        streaming,
        ctrl2.signal,
      )
        .then((response) => {
          if (!response.ok) {
            reject({ response, modelId: candidates[1] });
            return;
          }
          ctrl1.abort();
          resolve({ response, modelId: candidates[1] });
        })
        .catch(reject);
    };

    hedgeTimer = setTimeout(launchSecond, HEDGE_DELAY_MS);
    // If primary fails fast (e.g. 404/503), trigger backup immediately instead of waiting
    attempt1.catch(() => {
      if (hedgeTimer) clearTimeout(hedgeTimer);
      launchSecond();
    });
  });

  try {
    const winner = await Promise.any([attempt1, attempt2]);
    if (hedgeTimer) clearTimeout(hedgeTimer);
    return winner;
  } catch (aggErr) {
    if (hedgeTimer) clearTimeout(hedgeTimer);
    const errors = (aggErr as AggregateError).errors ?? [];
    for (const e of errors) {
      if (e && typeof e === 'object' && 'response' in e) {
        return e as { response: Response; modelId: string };
      }
    }
    throw aggErr;
  }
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
    <p class="muted">Last updated: December 6, 2026</p>
    <div class="card">
      <strong>Summary:</strong> LensContext only processes text or cropped screen regions when you explicitly trigger a translation. We do not track browsing history, sell data, show ads, or store your translations in any database.
    </div>
    <h2>1. Data Processed on User Action</h2>
    <ul>
      <li><strong>Context Highlight Translation:</strong> Sends the highlighted text, up to ~600 characters of surrounding paragraph text, and the webpage title solely to produce an accurate domain-aware translation.</li>
      <li><strong>Region Snip &amp; OCR Translation:</strong> Captures the visible tab locally, crops only the selected region in your browser, and sends that cropped PNG along with the page title for OCR and translation.</li>
    </ul>
    <h2>2. Third-Party Processing</h2>
    <p>Translation requests are forwarded statelessly to Google Gemini API (and Google Translate for instant text preview) solely to return your translation result.</p>
    <h2>3. Local Storage Only</h2>
    <p>All preferences (target language, theme, highlight mode, excluded domains) and recent translation history (up to 20 items) stay strictly on your device via <code>chrome.storage.local</code>.</p>
    <h2>4. Permissions Used</h2>
    <ul>
      <li><code>storage</code>: Saves preferences and local history on your device.</li>
      <li><code>activeTab</code> &amp; <code>scripting</code>: Captures the active viewport when you trigger Region Snip and renders the isolated Shadow DOM UI.</li>
      <li><code>contextMenus</code>: Adds right-click translation and snipping shortcuts.</li>
    </ul>
  </main>
</body>
</html>`;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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

    const isStreamRoute = request.method === 'POST' && url.pathname === '/translate-stream';
    const isJsonRoute = request.method === 'POST' && url.pathname === '/translate';

    if (!isStreamRoute && !isJsonRoute) {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', message: 'Not Found' } },
        404,
        cors,
      );
    }

    if (!isOriginAllowed(env, origin)) {
      return jsonResponse(
        { ok: false, error: { code: 'INVALID_API_KEY', status: 403, message: 'Origin not allowed.' } },
        403,
        cors,
      );
    }

    if (env.CLIENT_TOKEN?.trim()) {
      const provided = request.headers.get('X-LensContext-Token') ?? '';
      if (!constantTimeEquals(provided, env.CLIENT_TOKEN.trim())) {
        return jsonResponse(
          { ok: false, error: { code: 'INVALID_API_KEY', status: 401, message: 'Unauthorized.' } },
          401,
          cors,
        );
      }
    }

    if (!env.GEMINI_API_KEY?.trim()) {
      return jsonResponse(
        { ok: false, error: { code: 'MISSING_API_KEY', status: 503, message: 'Service not configured.' } },
        503,
        cors,
      );
    }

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
              `Rate limit exceeded. Please retry in ${rl.retryAfter}s.`,
          },
        },
        429,
        { ...cors, 'Retry-After': String(rl.retryAfter) },
      );
    }

    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', status: 413, message: 'Selected region image is too large.' } },
        413,
        cors,
      );
    }

    let body: TranslateRequestBody;
    try {
      body = (await request.json()) as TranslateRequestBody;
    } catch {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', status: 400, message: 'Invalid JSON payload.' } },
        400,
        cors,
      );
    }

    const targetLanguage = body.targetLanguage?.trim() || 'Tiếng Việt';
    const tier: ModelTier = body.tier === 'pro' ? 'pro' : 'flash';
    const payload = body.payload;

    if (!payload || (payload.mode !== 'text' && payload.mode !== 'image')) {
      return jsonResponse(
        { ok: false, error: { code: 'API_ERROR', status: 400, message: 'Missing translation payload.' } },
        400,
        cors,
      );
    }

    // Check Cloudflare Edge Cache first (instant ~120ms for repeated queries)
    const cache = (caches as unknown as { default: Cache }).default;
    const cacheUrl = await computeCacheUrl(url.origin, targetLanguage, tier, payload);
    const cacheKeyReq = new Request(cacheUrl, { method: 'GET' });
    const cachedResp = await cache.match(cacheKeyReq);
    if (cachedResp) {
      if (isJsonRoute) {
        const cachedText = await cachedResp.text();
        return new Response(cachedText, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-LC-Cache': 'HIT',
            ...cors,
          },
        });
      }
      // On stream route, emit cached result instantaneously as a single SSE event
      const cachedJson = (await cachedResp.json().catch(() => null)) as {
        ok?: boolean;
        data?: { translation: string; domain: string; detected_text: string; note: string; modelUsed: string };
      } | null;
      if (cachedJson?.ok && cachedJson.data) {
        const ssePayload = `data: ${JSON.stringify({ done: true, data: cachedJson.data })}\n\n`;
        return new Response(ssePayload, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-LC-Cache': 'HIT',
            ...cors,
          },
        });
      }
    }

    const candidates = MODEL_CANDIDATES[tier];
    const allowHedge = tier === 'flash' && shouldEnableHedging();
    const thinkingLevel = tier === 'pro' ? 'MEDIUM' : 'MINIMAL';
    const upstreamTimeoutMs =
      payload.mode === 'image' ? UPSTREAM_TIMEOUT_IMAGE_MS : UPSTREAM_TIMEOUT_TEXT_MS;
    const apiKey = env.GEMINI_API_KEY.trim();

    // ==================== STREAMING ROUTE (/translate-stream) ====================
    if (isStreamRoute) {
      const buildStreamBody = (includeThinking: boolean, includeMediaRes: boolean) => {
        const parts = buildUserParts(payload, targetLanguage);
        const mediaRes =
          includeMediaRes && payload.mode === 'image'
            ? {
                mediaResolution: payload.upscaled
                  ? 'MEDIA_RESOLUTION_HIGH'
                  : 'MEDIA_RESOLUTION_MEDIUM',
              }
            : {};
        return JSON.stringify({
          systemInstruction: {
            parts: [{ text: buildStreamSystemInstruction(targetLanguage, payload.mode) }],
          },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: payload.mode === 'image' ? 1600 : 800,
            ...mediaRes,
            ...(includeThinking ? { thinkingConfig: { thinkingLevel } } : {}),
          },
        });
      };

      try {
        const upstreamStart = Date.now();
        const { response: upstream, modelId } = await raceHedgedGemini({
          candidates,
          apiKey,
          buildBody: buildStreamBody,
          timeoutMs: upstreamTimeoutMs,
          streaming: true,
          allowHedge,
        });

        if (upstream.status === 429) {
          lastUpstream429At = Date.now();
        }

        if (!upstream.ok || !upstream.body) {
          const errJson = (await upstream.json().catch(() => null)) as UpstreamGeminiJson | null;
          const status = upstream.status || 502;
          return jsonResponse(
            {
              ok: false,
              error: {
                code: status === 429 ? 'RATE_LIMIT' : 'API_ERROR',
                status,
                message: errJson?.error?.message || `Gemini API error (${status}).`,
              },
            },
            status,
            cors,
          );
        }

        // Transform Gemini SSE into clean lightweight { delta } SSE frames while buffering to populate Edge Cache
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        const { readable, writable } = new TransformStream();
        const writer = writable.getWriter();

        const pump = async () => {
          const reader = upstream.body!.getReader();
          let buffer = '';
          let fullText = '';

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });

              const lines = buffer.split('\n');
              buffer = lines.pop() ?? '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payloadStr = trimmed.slice(5).trim();
                if (!payloadStr || payloadStr === '[DONE]') continue;

                try {
                  const chunk = JSON.parse(payloadStr) as UpstreamGeminiJson;
                  const delta = chunk.candidates?.[0]?.content?.parts
                    ?.map((p) => p.text ?? '')
                    .join('');
                  if (delta) {
                    fullText += delta;
                    await writer.write(
                      encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`),
                    );
                  }
                } catch {
                  // ignore incomplete JSON chunk
                }
              }
            }

            // Parse finalized structured fields for Edge Cache
            const extractTag = (tag: string) => {
              const m = fullText.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
              return m ? m[1].trim() : '';
            };
            const translation =
              extractTag('translation') ||
              fullText.replace(/<\/?(?:translation|domain|source|note)>/gi, '').trim();
            const finalData = {
              detected_text: payload.mode === 'text' ? '' : extractTag('source'),
              domain: extractTag('domain') || 'General',
              translation,
              note: extractTag('note'),
              modelUsed: tier,
            };

            await writer.write(
              encoder.encode(`data: ${JSON.stringify({ done: true, data: finalData })}\n\n`),
            );

            if (translation) {
              const toCache = new Response(JSON.stringify({ ok: true, data: finalData }), {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': 'public, max-age=3600',
                },
              });
              ctx.waitUntil(cache.put(cacheKeyReq, toCache));
            }
          } catch {
            await writer.write(
              encoder.encode(
                `data: ${JSON.stringify({ error: { code: 'NETWORK_ERROR', message: 'Stream interrupted.' } })}\n\n`,
              ),
            );
          } finally {
            await writer.close().catch(() => {});
          }
        };

        ctx.waitUntil(pump());

        return new Response(readable, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-LC-Model': modelId,
            'X-LC-TTFB-Ms': String(Date.now() - upstreamStart),
            'X-LC-Cache': 'MISS',
            ...cors,
          },
        });
      } catch {
        return jsonResponse(
          { ok: false, error: { code: 'NETWORK_ERROR', message: 'Translation service timed out. Please retry.' } },
          504,
          cors,
        );
      }
    }

    // ==================== STANDARD JSON ROUTE (/translate) ====================
    const buildJsonBody = (includeThinking: boolean, includeMediaRes: boolean) => {
      const parts = buildUserParts(payload, targetLanguage);
      const mediaRes =
        includeMediaRes && payload.mode === 'image'
          ? {
              mediaResolution: payload.upscaled
                ? 'MEDIA_RESOLUTION_HIGH'
                : 'MEDIA_RESOLUTION_MEDIUM',
            }
          : {};
      return JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildJsonSystemInstruction(targetLanguage, payload.mode) }],
        },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: payload.mode === 'image' ? 1600 : 800,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          ...mediaRes,
          ...(includeThinking ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
    };

    try {
      const upstreamStart = Date.now();
      const { response: upstream, modelId } = await raceHedgedGemini({
        candidates,
        apiKey,
        buildBody: buildJsonBody,
        timeoutMs: upstreamTimeoutMs,
        streaming: false,
        allowHedge,
      });
      if (upstream.status === 429) {
        lastUpstream429At = Date.now();
      }
      const upstreamMs = Date.now() - upstreamStart;
      const upstreamJson = (await upstream.json().catch(() => null)) as UpstreamGeminiJson | null;

      if (!upstream.ok) {
        const status = upstream.status || 502;
        return jsonResponse(
          {
            ok: false,
            error: {
              code: status === 429 ? 'RATE_LIMIT' : 'API_ERROR',
              status,
              message: upstreamJson?.error?.message || `Gemini API error (${status}).`,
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
          { ok: false, error: { code: 'PARSE_ERROR', message: 'Empty response from translation model.' } },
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

      const envelope = {
        ok: true,
        data: {
          detected_text: payload.mode === 'text' ? '' : (parsed.detected_text ?? '').trim(),
          domain: (parsed.domain ?? '').trim() || 'General',
          translation: parsed.translation.trim(),
          note: (parsed.note ?? '').trim(),
          modelUsed: tier,
        },
      };

      ctx.waitUntil(
        cache.put(
          cacheKeyReq,
          new Response(JSON.stringify(envelope), {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=3600',
            },
          }),
        ),
      );

      return jsonResponse(envelope, 200, {
        ...cors,
        'X-LC-Model': modelId,
        'X-LC-Upstream-Ms': String(upstreamMs),
        'X-LC-Cache': 'MISS',
      });
    } catch {
      return jsonResponse(
        { ok: false, error: { code: 'NETWORK_ERROR', message: 'Translation service timed out. Please retry.' } },
        504,
        cors,
      );
    }
  },
};
