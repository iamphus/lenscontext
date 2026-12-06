import { getDefaultProxyToken, getDefaultProxyUrl, normalizeProxyUrl } from '../lib/config';
import { translateTextFree } from '../lib/freeTranslate';
import { testGeminiConnection, translateWithGemini } from '../lib/gemini';
import { addHistoryEntry } from '../lib/history';
import { getStrings, resolveUiLanguage } from '../lib/i18n';
import {
  prewarmProxy,
  testProxyConnection,
  translateViaProxy,
  translateViaProxyStream,
} from '../lib/proxy';
import { getSettings, subscribeSettings } from '../lib/storage';
import type {
  CaptureResponse,
  ExtensionMessage,
  ModelTier,
  TestConnectionResponse,
  TranslateResponse,
  TranslationPayload,
} from '../types';

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'view-source:',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

const MENU_TRANSLATE_SELECTION = 'lenscontext-translate-selection';
const MENU_SNIP_REGION = 'lenscontext-snip-region';
const PENDING_SNIP_SESSION_KEY = 'lenscontext_pending_snip';

const MAX_CACHE_ENTRIES = 120;
const translationCache = new Map<string, TranslateResponse>();

function makeCacheKey(
  engineKey: string,
  targetLanguage: string,
  tier: string,
  payload: Extract<ExtensionMessage, { type: 'TRANSLATE' }>['payload'],
): string {
  if (payload.mode === 'text') {
    return `${engineKey}|${targetLanguage}|${tier}|text|${payload.pageTitle}|${payload.targetText}|${payload.surroundingContext}`;
  }
  const head = payload.imageBase64.slice(0, 64);
  const tail = payload.imageBase64.slice(-64);
  return `${engineKey}|${targetLanguage}|${tier}|img|${payload.pageTitle}|${payload.imageBase64.length}|${head}|${tail}`;
}

function setCachedTranslation(key: string, value: TranslateResponse) {
  if (!value.ok) return;
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) {
      translationCache.delete(oldestKey);
    }
  }
  translationCache.set(key, value);
}

function isRestrictedUrl(url?: string): boolean {
  if (!url) return true;
  return RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

async function getUiStrings() {
  const settings = await getSettings();
  return getStrings(resolveUiLanguage(settings.uiLanguage));
}

function isPdfLikeTab(tab: chrome.tabs.Tab): boolean {
  const url = (tab.url || '').toLowerCase();
  return (
    url.endsWith('.pdf') ||
    url.includes('.pdf?') ||
    url.includes('.pdf#') ||
    url.startsWith('file://')
  );
}

async function openFallbackSnipPage(
  tab: chrome.tabs.Tab,
): Promise<{ ok: boolean; error?: string }> {
  const strings = await getUiStrings();
  const captured = await captureViewportLossless(tab.windowId);
  if (!captured.ok) {
    if ((tab.url || '').startsWith('file://')) {
      return { ok: false, error: strings.errFileUrlAccess };
    }
    return { ok: false, error: captured.error.message };
  }

  await chrome.storage.session.set({
    [PENDING_SNIP_SESSION_KEY]: {
      dataUrl: captured.dataUrl,
      pageTitle: tab.title?.trim() || 'Document',
      capturedAt: Date.now(),
    },
  });

  await chrome.tabs.create({
    url: chrome.runtime.getURL('snip/index.html'),
    index: typeof tab.index === 'number' ? tab.index + 1 : undefined,
    active: true,
  });

  return { ok: true };
}

async function sendToTabWithInjection(
  tab: chrome.tabs.Tab | undefined,
  message: ExtensionMessage,
): Promise<{ ok: boolean; error?: string }> {
  const strings = await getUiStrings();

  if (!tab?.id) {
    return { ok: false, error: strings.errNoActiveTab };
  }

  if (isRestrictedUrl(tab.url)) {
    return {
      ok: false,
      error: strings.errRestrictedPage,
    };
  }

  // Chrome's built-in PDF viewer blocks content scripts -> launch fallback Snip OCR tab immediately
  if (message.type === 'START_SNIP' && isPdfLikeTab(tab)) {
    return openFallbackSnipPage(tab);
  }

  try {
    await chrome.tabs.sendMessage(tab.id, message);
    return { ok: true };
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ['content.js'],
      });
      await new Promise((r) => setTimeout(r, 60));
      await chrome.tabs.sendMessage(tab.id, message);
      return { ok: true };
    } catch {
      // Fallback for embedded PDF viewers or pages that block content script injection
      if (message.type === 'START_SNIP') {
        return openFallbackSnipPage(tab);
      }
      return {
        ok: false,
        error: strings.errStartFailed,
      };
    }
  }
}

async function captureViewportLossless(windowId?: number): Promise<CaptureResponse> {
  const strings = await getUiStrings();
  try {
    const dataUrl =
      typeof windowId === 'number'
        ? await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
        : await chrome.tabs.captureVisibleTab({ format: 'png' });

    if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
      return {
        ok: false,
        error: {
          code: 'CAPTURE_FAILED',
          message: strings.errCaptureFailed,
        },
      };
    }

    return { ok: true, dataUrl };
  } catch {
    return {
      ok: false,
      error: {
        code: 'CAPTURE_FAILED',
        message: strings.errCaptureNoPermission,
      },
    };
  }
}

async function registerContextMenus() {
  if (!chrome.contextMenus) return;
  const strings = await getUiStrings();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_TRANSLATE_SELECTION,
      title: strings.menuTranslateSelection,
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: MENU_SNIP_REGION,
      title: strings.menuSnipRegion,
      contexts: ['page', 'image', 'video', 'frame'],
    });
  });
}

async function injectIntoAlreadyOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    await Promise.allSettled(
      tabs
        .filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === 'number' && !isRestrictedUrl(t.url))
        .map((t) =>
          chrome.scripting.executeScript({
            target: { tabId: t.id, allFrames: true },
            files: ['content.js'],
          }),
        ),
    );
  } catch {
    // Ignore tabs that disallow script injection
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void registerContextMenus();
  void injectIntoAlreadyOpenTabs();
});

chrome.runtime.onStartup.addListener(() => {
  void registerContextMenus();
});

subscribeSettings(() => {
  void registerContextMenus();
});

async function warmupActiveProxy() {
  const settings = await getSettings();
  const effectiveProxyUrl = normalizeProxyUrl(settings.proxyUrl || getDefaultProxyUrl());
  if (effectiveProxyUrl) {
    prewarmProxy(effectiveProxyUrl, getDefaultProxyToken());
  }
}

chrome.contextMenus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_TRANSLATE_SELECTION) {
    void warmupActiveProxy();
    await sendToTabWithInjection(tab, {
      type: 'TRANSLATE_SELECTION',
      selectionText: info.selectionText,
    });
  } else if (info.menuItemId === MENU_SNIP_REGION) {
    void warmupActiveProxy();
    await sendToTabWithInjection(tab, { type: 'START_SNIP' });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'trigger-snip') return;
  void warmupActiveProxy();
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await sendToTabWithInjection(activeTab, { type: 'START_SNIP' });
});

// Streaming translation port for <2s live token-by-token Popover updates
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'lenscontext-translate-stream') return;

  let activeAbort: AbortController | null = null;
  let disconnected = false;

  const safePost = (msg: unknown) => {
    if (disconnected) return;
    try {
      port.postMessage(msg);
    } catch {
      disconnected = true;
    }
  };

  port.onDisconnect.addListener(() => {
    disconnected = true;
    activeAbort?.abort();
  });

  port.onMessage.addListener(
    async (msg: {
      type: 'START_STREAM';
      payload: TranslationPayload;
      tier: ModelTier;
      targetLanguage?: string;
    }) => {
      if (msg?.type !== 'START_STREAM') return;

      activeAbort?.abort();
      const abortCtrl = new AbortController();
      activeAbort = abortCtrl;

      const settings = await getSettings();
      const targetLanguage = msg.targetLanguage || settings.targetLanguage;
      const effectiveProxyUrl = normalizeProxyUrl(settings.proxyUrl || getDefaultProxyUrl());
      const personalApiKey = settings.apiKey.trim();
      const proxyToken = getDefaultProxyToken();

      const engineKey = effectiveProxyUrl
        ? `proxy:${effectiveProxyUrl}`
        : personalApiKey
          ? 'byok'
          : 'free';
      const cacheKey = makeCacheKey(engineKey, targetLanguage, msg.tier, msg.payload);
      const cached = translationCache.get(cacheKey);
      if (cached) {
        safePost({ type: 'DONE', response: cached });
        return;
      }

      let result: TranslateResponse;

      if (effectiveProxyUrl) {
        result = await translateViaProxyStream({
          proxyUrl: effectiveProxyUrl,
          proxyToken,
          targetLanguage,
          payload: msg.payload,
          tier: msg.tier,
          signal: abortCtrl.signal,
          onAccumulatedText: (accumulated) => {
            safePost({ type: 'DELTA', accumulated });
          },
        });
      } else if (personalApiKey) {
        result = await translateWithGemini({
          apiKey: personalApiKey,
          targetLanguage,
          payload: msg.payload,
          tier: msg.tier,
        });
      } else if (msg.payload.mode === 'text') {
        result = await translateTextFree(msg.payload, targetLanguage);
      } else {
        const strings = getStrings(resolveUiLanguage(settings.uiLanguage));
        result = {
          ok: false,
          error: {
            code: 'API_ERROR',
            message: strings.errImageServiceUnavailable,
          },
        };
      }

      if (abortCtrl.signal.aborted || disconnected) return;

      if (result.ok) {
        setCachedTranslation(cacheKey, result);
        const sourceText =
          msg.payload.mode === 'text' ? msg.payload.targetText : result.data.detected_text;
        void addHistoryEntry({
          mode: msg.payload.mode,
          sourceText,
          translation: result.data.translation,
          domain: result.data.domain,
          targetLanguage,
          pageTitle: msg.payload.pageTitle,
        }).catch(() => {});
      }

      safePost({ type: 'DONE', response: result });
    },
  );
});

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    switch (message.type) {
      case 'PREWARM': {
        void warmupActiveProxy();
        sendResponse({ ok: true });
        return false;
      }

      case 'START_SNIP': {
        (async () => {
          void warmupActiveProxy();
          const [activeTab] = await chrome.tabs.query({
            active: true,
            currentWindow: true,
          });
          const result = await sendToTabWithInjection(activeTab, { type: 'START_SNIP' });
          sendResponse(result);
        })();
        return true;
      }

      case 'CAPTURE_VISIBLE_TAB': {
        (async () => {
          const result = await captureViewportLossless(sender.tab?.windowId);
          sendResponse(result);
        })();
        return true;
      }

      case 'QUICK_TRANSLATE': {
        (async () => {
          const settings = await getSettings();
          const targetLanguage = message.targetLanguage || settings.targetLanguage;
          const result = await translateTextFree(message.payload, targetLanguage);
          sendResponse(result);
        })();
        return true;
      }

      case 'TRANSLATE': {
        (async () => {
          const settings = await getSettings();
          const targetLanguage = message.targetLanguage || settings.targetLanguage;
          const effectiveProxyUrl = normalizeProxyUrl(
            settings.proxyUrl || getDefaultProxyUrl(),
          );
          const personalApiKey = settings.apiKey.trim();
          const proxyToken = getDefaultProxyToken();

          const engineKey = effectiveProxyUrl
            ? `proxy:${effectiveProxyUrl}`
            : personalApiKey
              ? 'byok'
              : 'free';
          const cacheKey = makeCacheKey(
            engineKey,
            targetLanguage,
            message.tier,
            message.payload,
          );
          const cached = translationCache.get(cacheKey);
          if (cached) {
            sendResponse(cached);
            return;
          }

          let result: TranslateResponse;

          if (effectiveProxyUrl) {
            // 1. Primary path: Singapore-placed Cloudflare Worker Proxy (fast & stable)
            result = await translateViaProxy({
              proxyUrl: effectiveProxyUrl,
              proxyToken,
              targetLanguage,
              payload: message.payload,
              tier: message.tier,
            });
          } else if (personalApiKey) {
            // 2. Fallback BYOK path for self-hosters without a Worker URL
            result = await translateWithGemini({
              apiKey: personalApiKey,
              targetLanguage,
              payload: message.payload,
              tier: message.tier,
            });
          } else if (message.payload.mode === 'text') {
            result = await translateTextFree(message.payload, targetLanguage);
          } else {
            const strings = getStrings(resolveUiLanguage(settings.uiLanguage));
            result = {
              ok: false,
              error: {
                code: 'API_ERROR',
                message: strings.errImageServiceUnavailable,
              },
            };
          }

          if (result.ok) {
            setCachedTranslation(cacheKey, result);
            const sourceText =
              message.payload.mode === 'text'
                ? message.payload.targetText
                : result.data.detected_text;
            void addHistoryEntry({
              mode: message.payload.mode,
              sourceText,
              translation: result.data.translation,
              domain: result.data.domain,
              targetLanguage,
              pageTitle: message.payload.pageTitle,
            }).catch(() => {});
          }

          sendResponse(result);
        })();
        return true;
      }

      case 'TEST_CONNECTION': {
        (async () => {
          const settings = await getSettings();
          const keyToTest = (message.apiKey ?? settings.apiKey).trim();
          const proxyToTest = normalizeProxyUrl(
            message.proxyUrl ?? (settings.proxyUrl || getDefaultProxyUrl()),
          );

          let result: TestConnectionResponse;
          if (keyToTest) {
            const res = await testGeminiConnection(keyToTest);
            result = res.ok ? { ok: true, mode: 'byok' } : res;
          } else if (proxyToTest) {
            result = await testProxyConnection(proxyToTest, getDefaultProxyToken());
          } else {
            result = {
              ok: false,
              error: 'Nhập Proxy URL hoặc Gemini API Key để kiểm tra.',
            };
          }
          sendResponse(result);
        })();
        return true;
      }

      case 'OPEN_POPUP': {
        (async () => {
          try {
            if (typeof chrome.action?.openPopup === 'function') {
              await chrome.action.openPopup();
              sendResponse({ ok: true });
              return;
            }
          } catch {
            // Fallback toast when Chrome restricts programmatic openPopup
          }
          sendResponse({ ok: false });
        })();
        return true;
      }

      default:
        return false;
    }
  },
);
