import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  extractSelectionContext,
  normalizeText,
  type ExtractedSelection,
} from '../lib/contextExtractor';
import { getStrings, resolveUiLanguage } from '../lib/i18n';
import { cropCapturedImage } from '../lib/imageCropper';
import { computeTriggerPosition, type Point } from '../lib/positioning';
import {
  getSettings,
  isHostDisabled,
  saveSettings,
  subscribeSettings,
} from '../lib/storage';
import { parseStreamedTranslation } from '../lib/streamParser';
import {
  DEFAULT_SETTINGS,
  type CaptureResponse,
  type ExtensionMessage,
  type ExtensionSettings,
  type ModelTier,
  type SelectionRect,
  type TranslateResponse,
  type TranslationError,
  type TranslationPayload,
  type TranslationResult,
} from '../types';
import { HighlightTrigger } from './components/HighlightTrigger';
import { SnipOverlay } from './components/SnipOverlay';
import { Toast, type ToastState } from './components/Toast';
import { TranslationPopover } from './components/TranslationPopover';

interface AppProps {
  hostElement: HTMLElement;
}

interface PopoverSession {
  anchor: SelectionRect;
  payload: TranslationPayload;
  targetLanguage: string;
  pinned: boolean;
  loading: boolean;
  refining: boolean;
  loadingTier: ModelTier;
  result: TranslationResult | null;
  error: TranslationError | null;
}

function waitTwoAnimationFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function useResolvedTheme(themePref: ExtensionSettings['theme']): 'light' | 'dark' {
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (themePref === 'dark') return 'dark';
  if (themePref === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

export const App: React.FC<AppProps> = ({ hostElement }) => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [pendingSelection, setPendingSelection] = useState<{
    extracted: ExtractedSelection;
    triggerPos: Point;
  } | null>(null);
  const [snipping, setSnipping] = useState(false);
  const [popover, setPopover] = useState<PopoverSession | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const requestIdRef = useRef(0);
  const activePortRef = useRef<chrome.runtime.Port | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const popoverRef = useRef(popover);
  popoverRef.current = popover;

  const resolvedTheme = useResolvedTheme(settings.theme);
  const resolvedUiLang = resolveUiLanguage(settings.uiLanguage);
  const strings = getStrings(resolvedUiLang);
  const stringsRef = useRef(strings);
  stringsRef.current = strings;

  const showToast = useCallback(
    (message: string, variant: ToastState['variant'] = 'info', duration = 3200) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), message, variant });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, duration);
    },
    [],
  );

  // Sync settings from chrome.storage.local
  useEffect(() => {
    let active = true;
    getSettings()
      .then((loaded) => {
        if (active) setSettings(loaded);
      })
      .catch(() => {});

    const unsubscribe = subscribeSettings((updated) => {
      setSettings(updated);
      if (
        updated.highlightMode === 'off' ||
        isHostDisabled(updated.disabledHosts, window.location.hostname)
      ) {
        setPendingSelection(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Core streaming translation runner (Highlight, Snip, Context Menu, Language Switch, Pro, Retry)
  const executeTranslation = useCallback(
    async (
      anchor: SelectionRect,
      payload: TranslationPayload,
      tier: ModelTier,
      options?: { targetLanguage?: string; preservePinned?: boolean },
    ) => {
      const reqId = ++requestIdRef.current;
      activePortRef.current?.disconnect();
      activePortRef.current = null;

      let streamStarted = false;
      let finalResolved = false;
      const targetLanguage =
        options?.targetLanguage || settingsRef.current.targetLanguage;
      const pinned = options?.preservePinned
        ? Boolean(popoverRef.current?.pinned)
        : false;

      setPopover({
        anchor,
        payload,
        targetLanguage,
        pinned,
        loading: true,
        refining: false,
        loadingTier: tier,
        result: null,
        error: null,
      });

      // Hybrid Instant Preview (~0.3s) for Text Highlight Mode while Gemini streams context in parallel
      if (payload.mode === 'text' && tier === 'flash') {
        void (async () => {
          try {
            const quickRes = (await chrome.runtime.sendMessage({
              type: 'QUICK_TRANSLATE',
              payload,
              targetLanguage,
            } satisfies ExtensionMessage)) as TranslateResponse | undefined;

            if (reqId !== requestIdRef.current || finalResolved || streamStarted) return;
            if (quickRes?.ok) {
              setPopover((prev) =>
                prev && !finalResolved && !streamStarted
                  ? {
                      ...prev,
                      loading: false,
                      refining: true,
                      result: quickRes.data,
                      error: null,
                    }
                  : prev,
              );
            }
          } catch {
            // Silent fallback: wait for streaming response
          }
        })();
      }

      // Open live SSE streaming port to Background Service Worker
      try {
        const port = chrome.runtime.connect({ name: 'lenscontext-translate-stream' });
        activePortRef.current = port;

        port.onMessage.addListener(
          (msg: { type: 'DELTA'; accumulated: string } | { type: 'DONE'; response: TranslateResponse }) => {
            if (reqId !== requestIdRef.current) {
              port.disconnect();
              return;
            }

            if (msg.type === 'DELTA') {
              const partial = parseStreamedTranslation(msg.accumulated);
              if (partial.hasTranslationStarted) {
                streamStarted = true;
                setPopover((prev) =>
                  prev
                    ? {
                        ...prev,
                        loading: false,
                        refining: true,
                        error: null,
                        result: {
                          detected_text: payload.mode === 'text' ? '' : partial.detected_text,
                          domain: partial.domain || prev.result?.domain || 'LensContext',
                          translation: partial.translation,
                          note: partial.note,
                          modelUsed: tier,
                        },
                      }
                    : null,
                );
              }
              return;
            }

            if (msg.type === 'DONE') {
              finalResolved = true;
              port.disconnect();
              if (activePortRef.current === port) {
                activePortRef.current = null;
              }

              const response = msg.response;
              if (response.ok) {
                setPopover((prev) =>
                  prev
                    ? {
                        ...prev,
                        loading: false,
                        refining: false,
                        result: response.data,
                        error: null,
                      }
                    : null,
                );
              } else {
                setPopover((prev) =>
                  prev
                    ? prev.result && response.error.code === 'RATE_LIMIT'
                      ? { ...prev, loading: false, refining: false }
                      : {
                          ...prev,
                          loading: false,
                          refining: false,
                          error: response.error,
                        }
                    : null,
                );
              }
            }
          },
        );

        port.onDisconnect.addListener(() => {
          if (reqId !== requestIdRef.current || finalResolved) return;
          finalResolved = true;
          if (activePortRef.current === port) {
            activePortRef.current = null;
          }
          setPopover((prev) =>
            prev
              ? prev.result
                ? { ...prev, loading: false, refining: false }
                : {
                    ...prev,
                    loading: false,
                    refining: false,
                    error: {
                      code: 'NETWORK_ERROR',
                      message: stringsRef.current.errNoResponse,
                    },
                  }
              : null,
          );
        });

        port.postMessage({
          type: 'START_STREAM',
          payload,
          tier,
          targetLanguage,
        });
      } catch {
        finalResolved = true;
        if (reqId !== requestIdRef.current) return;
        setPopover((prev) =>
          prev
            ? prev.result
              ? { ...prev, loading: false, refining: false }
              : {
                  ...prev,
                  loading: false,
                  refining: false,
                  error: {
                    code: 'NETWORK_ERROR',
                    message: stringsRef.current.errReloadPage,
                  },
                }
            : null,
        );
      }
    },
    [],
  );

  // Handle text highlight selection across webpage
  useEffect(() => {
    const evaluateSelection = () => {
      const currentSettings = settingsRef.current;
      const mode = currentSettings.highlightMode;
      if (
        mode === 'off' ||
        isHostDisabled(currentSettings.disabledHosts, window.location.hostname)
      ) {
        setPendingSelection(null);
        return;
      }

      const extracted = extractSelectionContext(window.getSelection(), hostElement);
      if (!extracted) {
        setPendingSelection(null);
        return;
      }

      if (mode === 'instant') {
        setPendingSelection(null);
        const payload: TranslationPayload = {
          mode: 'text',
          pageTitle: extracted.pageTitle,
          surroundingContext: extracted.surroundingContext,
          targetText: extracted.targetText,
        };
        void executeTranslation(extracted.rect, payload, 'flash');
        return;
      }

      const triggerPos = computeTriggerPosition(
        extracted.rect,
        { width: 64, height: 30 },
        { width: window.innerWidth, height: window.innerHeight },
      );

      // Quietly pre-warm Worker TLS connection while user moves cursor to Translate button
      void chrome.runtime
        .sendMessage({ type: 'PREWARM' } satisfies ExtensionMessage)
        .catch(() => {});

      setPendingSelection({ extracted, triggerPos });
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (e.composedPath().includes(hostElement)) return;
      if (snipping) return;
      window.setTimeout(evaluateSelection, 10);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.composedPath().includes(hostElement)) return;
      if (snipping) return;
      if (e.shiftKey || e.key === 'Shift') {
        window.setTimeout(evaluateSelection, 10);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.composedPath().includes(hostElement)) return;
      setPendingSelection(null);
      // Respect pinned popover so users can keep reading & scrolling the page
      setPopover((prev) => {
        if (!prev || prev.pinned) return prev;
        requestIdRef.current += 1;
        activePortRef.current?.disconnect();
        activePortRef.current = null;
        return null;
      });
    };

    const handleScroll = () => {
      setPendingSelection(null);
    };

    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener('keyup', handleKeyUp, true);
    document.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp, true);
      document.removeEventListener('keyup', handleKeyUp, true);
      document.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [hostElement, snipping, executeTranslation]);

  // Global Escape key closes popover or trigger
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (popover || pendingSelection) {
        e.preventDefault();
        requestIdRef.current += 1;
        activePortRef.current?.disconnect();
        activePortRef.current = null;
        setPopover(null);
        setPendingSelection(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [popover, pendingSelection]);

  // Listen for START_SNIP & TRANSLATE_SELECTION from Service Worker (Alt+X, Popup, Context Menu)
  useEffect(() => {
    const onMessage = (
      message: ExtensionMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res?: unknown) => void,
    ) => {
      if (message?.type === 'PING') {
        sendResponse({ ok: true });
        return false;
      }
      if (message?.type === 'START_SNIP') {
        // Only the top-level frame draws the full-viewport crosshair Snip Overlay
        if (window !== window.top) {
          return false;
        }
        requestIdRef.current += 1;
        activePortRef.current?.disconnect();
        activePortRef.current = null;
        setPendingSelection(null);
        setPopover(null);
        setSnipping(true);
        sendResponse({ ok: true });
        return false;
      }
      if (message?.type === 'TRANSLATE_SELECTION') {
        const extracted = extractSelectionContext(window.getSelection(), hostElement);
        if (extracted) {
          setPendingSelection(null);
          void executeTranslation(
            extracted.rect,
            {
              mode: 'text',
              pageTitle: extracted.pageTitle,
              surroundingContext: extracted.surroundingContext,
              targetText: extracted.targetText,
            },
            'flash',
          );
          sendResponse({ ok: true });
          return false;
        }
        // Only top frame handles fallback selectionText when selection lives outside normal DOM
        if (window === window.top && message.selectionText?.trim()) {
          setPendingSelection(null);
          const fallbackText = normalizeText(message.selectionText);
          const centerRect: SelectionRect = {
            x: Math.max(16, Math.round(window.innerWidth / 2 - 180)),
            y: Math.max(16, Math.round(window.innerHeight / 3)),
            width: 0,
            height: 0,
          };
          void executeTranslation(
            centerRect,
            {
              mode: 'text',
              pageTitle: document.title?.trim() || window.location.hostname || 'Webpage',
              surroundingContext: fallbackText,
              targetText: fallbackText,
            },
            'flash',
          );
          sendResponse({ ok: true });
          return false;
        }
        return false;
      }
      return false;
    };

    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [hostElement, executeTranslation]);

  const handleHighlightTranslate = useCallback(() => {
    if (!pendingSelection) return;
    const { extracted } = pendingSelection;
    setPendingSelection(null);

    const payload: TranslationPayload = {
      mode: 'text',
      pageTitle: extracted.pageTitle,
      surroundingContext: extracted.surroundingContext,
      targetText: extracted.targetText,
    };

    void executeTranslation(extracted.rect, payload, 'flash');
  }, [pendingSelection, executeTranslation]);

  const handleSnipComplete = useCallback(
    async (rect: SelectionRect) => {
      setSnipping(false);
      await waitTwoAnimationFrames();

      let captureRes: CaptureResponse | undefined;
      try {
        captureRes = (await chrome.runtime.sendMessage({
          type: 'CAPTURE_VISIBLE_TAB',
        } satisfies ExtensionMessage)) as CaptureResponse | undefined;
      } catch {
        showToast(stringsRef.current.errCaptureFailed, 'error');
        return;
      }

      if (!captureRes || !captureRes.ok) {
        showToast(captureRes?.error?.message || stringsRef.current.errCaptureFailed, 'error');
        return;
      }

      try {
        const cropped = await cropCapturedImage(
          captureRes.dataUrl,
          rect,
          window.devicePixelRatio || 1,
        );

        const payload: TranslationPayload = {
          mode: 'image',
          pageTitle: document.title?.trim() || window.location.hostname || 'Webpage',
          imageBase64: cropped.base64,
          mimeType: 'image/png',
          upscaled: cropped.upscaled,
        };

        void executeTranslation(rect, payload, 'flash');
      } catch {
        showToast(stringsRef.current.errImageProcess, 'error');
      }
    },
    [executeTranslation, showToast],
  );

  const handleTogglePin = useCallback(() => {
    setPopover((prev) => (prev ? { ...prev, pinned: !prev.pinned } : null));
  }, []);

  const handleChangeTargetLanguage = useCallback(
    (nextLang: string) => {
      if (!popover) return;
      void saveSettings({ targetLanguage: nextLang }).catch(() => {});
      void executeTranslation(popover.anchor, popover.payload, 'flash', {
        targetLanguage: nextLang,
        preservePinned: true,
      });
    },
    [popover, executeTranslation],
  );

  const handleSnipAgain = useCallback(() => {
    requestIdRef.current += 1;
    activePortRef.current?.disconnect();
    activePortRef.current = null;
    setPendingSelection(null);
    setPopover(null);
    setSnipping(true);
  }, []);

  const handleUpgradePro = useCallback(() => {
    if (!popover) return;
    void executeTranslation(popover.anchor, popover.payload, 'pro', {
      targetLanguage: popover.targetLanguage,
      preservePinned: true,
    });
  }, [popover, executeTranslation]);

  const handleRetry = useCallback(() => {
    if (!popover) return;
    void executeTranslation(popover.anchor, popover.payload, popover.loadingTier, {
      targetLanguage: popover.targetLanguage,
      preservePinned: true,
    });
  }, [popover, executeTranslation]);

  const handleClosePopover = useCallback(() => {
    requestIdRef.current += 1;
    activePortRef.current?.disconnect();
    activePortRef.current = null;
    setPopover(null);
  }, []);

  return (
    <div className="lc-root" data-theme={resolvedTheme}>
      {pendingSelection && !popover && !snipping && (
        <HighlightTrigger
          position={pendingSelection.triggerPos}
          strings={strings}
          onTranslate={handleHighlightTranslate}
        />
      )}

      {snipping && (
        <SnipOverlay
          strings={strings}
          onComplete={handleSnipComplete}
          onCancel={() => setSnipping(false)}
        />
      )}

      {popover && (
        <TranslationPopover
          anchor={popover.anchor}
          mode={popover.payload.mode}
          targetLanguage={popover.targetLanguage}
          strings={strings}
          pinned={popover.pinned}
          loading={popover.loading}
          refining={popover.refining}
          loadingTier={popover.loadingTier}
          result={popover.result}
          error={popover.error}
          onTogglePin={handleTogglePin}
          onChangeTargetLanguage={handleChangeTargetLanguage}
          onSnipAgain={handleSnipAgain}
          onUpgradePro={handleUpgradePro}
          onRetry={handleRetry}
          onClose={handleClosePopover}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
};
