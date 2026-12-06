import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SnipOverlay } from '../content/components/SnipOverlay';
import { TranslationPopover } from '../content/components/TranslationPopover';
import { getStrings, resolveUiLanguage } from '../lib/i18n';
import {
  MAX_SNIP_DIMENSION_PX,
  SMALL_TEXT_UPSCALE_FACTOR,
  SMALL_TEXT_UPSCALE_THRESHOLD_PX,
} from '../lib/imageCropper';
import { getSettings, saveSettings } from '../lib/storage';
import { parseStreamedTranslation } from '../lib/streamParser';
import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
  type ImageTranslationPayload,
  type ModelTier,
  type SelectionRect,
  type TranslateResponse,
  type TranslationError,
  type TranslationResult,
} from '../types';

export const PENDING_SNIP_SESSION_KEY = 'lenscontext_pending_snip';

export interface PendingSnipSnapshot {
  dataUrl: string;
  pageTitle: string;
  capturedAt: number;
}

interface PopoverState {
  anchor: SelectionRect;
  payload: ImageTranslationPayload;
  targetLanguage: string;
  pinned: boolean;
  loading: boolean;
  refining: boolean;
  loadingTier: ModelTier;
  result: TranslationResult | null;
  error: TranslationError | null;
}

export const SnipPage: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [snapshot, setSnapshot] = useState<PendingSnipSnapshot | null>(null);
  const [snipping, setSnipping] = useState(true);
  const [popover, setPopover] = useState<PopoverState | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const reqIdRef = useRef(0);
  const activePortRef = useRef<chrome.runtime.Port | null>(null);

  const resolvedTheme: 'light' | 'dark' =
    settings.theme === 'dark'
      ? 'dark'
      : settings.theme === 'light'
        ? 'light'
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';

  const resolvedUiLang = resolveUiLanguage(settings.uiLanguage);
  const strings = getStrings(resolvedUiLang);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    getSettings().then(setSettings).catch(() => {});

    chrome.storage.session
      .get(PENDING_SNIP_SESSION_KEY)
      .then((res) => {
        const data = res[PENDING_SNIP_SESSION_KEY] as PendingSnipSnapshot | undefined;
        if (data?.dataUrl) {
          setSnapshot(data);
        }
      })
      .catch(() => {});

    return () => {
      activePortRef.current?.disconnect();
    };
  }, []);

  const runStreamTranslation = useCallback(
    (
      anchor: SelectionRect,
      payload: ImageTranslationPayload,
      tier: ModelTier,
      targetLanguage: string,
      preservePinned = false,
    ) => {
      const reqId = ++reqIdRef.current;
      activePortRef.current?.disconnect();
      activePortRef.current = null;
      let finalResolved = false;

      setPopover((prev) => ({
        anchor,
        payload,
        targetLanguage,
        pinned: preservePinned ? Boolean(prev?.pinned) : false,
        loading: true,
        refining: false,
        loadingTier: tier,
        result: null,
        error: null,
      }));

      try {
        const port = chrome.runtime.connect({ name: 'lenscontext-translate-stream' });
        activePortRef.current = port;

        port.onMessage.addListener(
          (
            msg:
              | { type: 'DELTA'; accumulated: string }
              | { type: 'DONE'; response: TranslateResponse },
          ) => {
            if (reqId !== reqIdRef.current) {
              port.disconnect();
              return;
            }
            if (msg.type === 'DELTA') {
              const partial = parseStreamedTranslation(msg.accumulated);
              if (partial.hasTranslationStarted) {
                setPopover((prev) =>
                  prev
                    ? {
                        ...prev,
                        loading: false,
                        refining: true,
                        error: null,
                        result: {
                          detected_text: partial.detected_text,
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
              if (activePortRef.current === port) activePortRef.current = null;

              const res = msg.response;
              if (res.ok) {
                setPopover((prev) =>
                  prev
                    ? { ...prev, loading: false, refining: false, result: res.data, error: null }
                    : null,
                );
              } else {
                setPopover((prev) =>
                  prev
                    ? { ...prev, loading: false, refining: false, error: res.error }
                    : null,
                );
              }
            }
          },
        );

        port.onDisconnect.addListener(() => {
          if (reqId !== reqIdRef.current || finalResolved) return;
          finalResolved = true;
          setPopover((prev) =>
            prev
              ? {
                  ...prev,
                  loading: false,
                  refining: false,
                  error: { code: 'NETWORK_ERROR', message: strings.errNoResponse },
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
        setPopover((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                refining: false,
                error: { code: 'NETWORK_ERROR', message: strings.errNoResponse },
              }
            : null,
        );
      }
    },
    [strings.errNoResponse],
  );

  const handleSnipComplete = useCallback(
    (rect: SelectionRect) => {
      const img = imgRef.current;
      if (!img || !snapshot) return;

      const imgRect = img.getBoundingClientRect();
      const scaleX = img.naturalWidth / Math.max(1, imgRect.width);
      const scaleY = img.naturalHeight / Math.max(1, imgRect.height);

      const relX = Math.max(0, rect.x - imgRect.left);
      const relY = Math.max(0, rect.y - imgRect.top);
      const relRight = Math.min(imgRect.width, rect.x + rect.width - imgRect.left);
      const relBottom = Math.min(imgRect.height, rect.y + rect.height - imgRect.top);

      const srcX = Math.max(0, Math.round(relX * scaleX));
      const srcY = Math.max(0, Math.round(relY * scaleY));
      const srcW = Math.max(1, Math.min(Math.round((relRight - relX) * scaleX), img.naturalWidth - srcX));
      const srcH = Math.max(1, Math.min(Math.round((relBottom - relY) * scaleY), img.naturalHeight - srcY));

      const upscaled = srcH < SMALL_TEXT_UPSCALE_THRESHOLD_PX;
      let destW = upscaled ? srcW * SMALL_TEXT_UPSCALE_FACTOR : srcW;
      let destH = upscaled ? srcH * SMALL_TEXT_UPSCALE_FACTOR : srcH;

      const maxDim = Math.max(destW, destH);
      if (maxDim > MAX_SNIP_DIMENSION_PX) {
        const ratio = MAX_SNIP_DIMENSION_PX / maxDim;
        destW = Math.max(1, Math.round(destW * ratio));
        destH = Math.max(1, Math.round(destH * ratio));
      }

      const canvas = document.createElement('canvas');
      canvas.width = destW;
      canvas.height = destH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (upscaled) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      } else {
        ctx.imageSmoothingEnabled = false;
      }

      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, destW, destH);
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);

      setSnipping(false);

      const payload: ImageTranslationPayload = {
        mode: 'image',
        pageTitle: snapshot.pageTitle,
        imageBase64: base64,
        mimeType: 'image/png',
        upscaled,
      };

      runStreamTranslation(rect, payload, 'flash', settings.targetLanguage);
    },
    [snapshot, settings.targetLanguage, runStreamTranslation],
  );

  const handleCloseTab = () => {
    activePortRef.current?.disconnect();
    window.close();
  };

  if (!snapshot) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#141416] text-[13px] text-[#8E8E98]">
        {strings.errCaptureFailed}
      </div>
    );
  }

  return (
    <div
      data-theme={resolvedTheme}
      onMouseDown={() => {
        if (popover && !popover.pinned) {
          activePortRef.current?.disconnect();
          setPopover(null);
          setSnipping(true);
        }
      }}
      className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#141416] select-none"
    >
      <img
        ref={imgRef}
        src={snapshot.dataUrl}
        alt={snapshot.pageTitle}
        draggable={false}
        className="max-h-screen max-w-screen object-contain"
      />

      {snipping && (
        <SnipOverlay
          strings={strings}
          onComplete={handleSnipComplete}
          onCancel={handleCloseTab}
        />
      )}

      {popover && (
        <TranslationPopover
          anchor={popover.anchor}
          mode="image"
          targetLanguage={popover.targetLanguage}
          strings={strings}
          pinned={popover.pinned}
          loading={popover.loading}
          refining={popover.refining}
          loadingTier={popover.loadingTier}
          result={popover.result}
          error={popover.error}
          onTogglePin={() =>
            setPopover((prev) => (prev ? { ...prev, pinned: !prev.pinned } : null))
          }
          onChangeTargetLanguage={(nextLang) => {
            void saveSettings({ targetLanguage: nextLang }).catch(() => {});
            setSettings((prev) => ({ ...prev, targetLanguage: nextLang }));
            runStreamTranslation(popover.anchor, popover.payload, 'flash', nextLang, true);
          }}
          onSnipAgain={() => {
            activePortRef.current?.disconnect();
            setPopover(null);
            setSnipping(true);
          }}
          onUpgradePro={() =>
            runStreamTranslation(
              popover.anchor,
              popover.payload,
              'pro',
              popover.targetLanguage,
              true,
            )
          }
          onRetry={() =>
            runStreamTranslation(
              popover.anchor,
              popover.payload,
              popover.loadingTier,
              popover.targetLanguage,
              true,
            )
          }
          onClose={handleCloseTab}
        />
      )}
    </div>
  );
};
