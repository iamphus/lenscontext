import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crop,
  GripHorizontal,
  Layers,
  Pin,
  RotateCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { UiStrings } from '../../lib/i18n';
import {
  clampPointToViewport,
  computePopoverPosition,
  type Point,
} from '../../lib/positioning';
import {
  isSpeechSupported,
  mapSpeechLang,
  speakText,
  stopSpeaking,
} from '../../lib/tts';
import {
  TARGET_LANGUAGES,
  type ModelTier,
  type SelectionRect,
  type TranslationError,
  type TranslationResult,
} from '../../types';

interface TranslationPopoverProps {
  anchor: SelectionRect;
  mode: 'text' | 'image';
  targetLanguage: string;
  strings: UiStrings;
  pinned: boolean;
  loading: boolean;
  refining: boolean;
  loadingTier: ModelTier;
  result: TranslationResult | null;
  error: TranslationError | null;
  onTogglePin: () => void;
  onChangeTargetLanguage: (lang: string) => void;
  onSnipAgain: () => void;
  onUpgradePro: () => void;
  onRetry: () => void;
  onClose: () => void;
}

const ESTIMATED_POPOVER_WIDTH = 368;
const ESTIMATED_POPOVER_HEIGHT = 184;

export const TranslationPopover: React.FC<TranslationPopoverProps> = ({
  anchor,
  mode,
  targetLanguage,
  strings,
  pinned,
  loading,
  refining,
  loadingTier,
  result,
  error,
  onTogglePin,
  onChangeTargetLanguage,
  onSnipAgain,
  onUpgradePro,
  onRetry,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const userDraggedRef = useRef(false);
  const dragStateRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [position, setPosition] = useState<Point>(() =>
    computePopoverPosition(
      anchor,
      {
        width: Math.min(ESTIMATED_POPOVER_WIDTH, window.innerWidth - 24),
        height: ESTIMATED_POPOVER_HEIGHT,
      },
      { width: window.innerWidth, height: window.innerHeight },
    ),
  );
  const [isDragging, setIsDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [speakingTarget, setSpeakingTarget] = useState<'translation' | 'source' | null>(null);

  const speechAvailable = isSpeechSupported();

  // Reset transient state when anchor changes (new translation request)
  useEffect(() => {
    userDraggedRef.current = false;
    setShowSource(false);
    setCopied(false);
    stopSpeaking();
    setSpeakingTarget(null);
  }, [anchor]);

  // Stop any active speech synthesis when popover closes/unmounts
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // Re-clamp cleanly whenever popover dimensions change
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const recalc = () => {
      const rect = el.getBoundingClientRect();
      const size = { width: rect.width, height: rect.height };
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (userDraggedRef.current) {
        setPosition((prev) => clampPointToViewport(prev, size, viewport, 8));
      } else {
        setPosition(computePopoverPosition(anchor, size, viewport, 12, 10));
      }
    };

    recalc();

    const observer = new ResizeObserver(() => recalc());
    observer.observe(el);
    window.addEventListener('resize', recalc);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', recalc);
    };
  }, [anchor, loading, result, error, showSource]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, select')) return;
    if (e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    dragStateRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - position.x,
      offsetY: e.clientY - position.y,
    };
    userDraggedRef.current = true;
    setIsDragging(true);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const el = containerRef.current;
    const width = el ? el.offsetWidth : ESTIMATED_POPOVER_WIDTH;
    const height = el ? el.offsetHeight : ESTIMATED_POPOVER_HEIGHT;

    const next = clampPointToViewport(
      {
        x: e.clientX - drag.offsetX,
        y: e.clientY - drag.offsetY,
      },
      { width, height },
      { width: window.innerWidth, height: window.innerHeight },
      8,
    );
    setPosition(next);
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
  };

  const handleCopy = async () => {
    if (!result?.translation) return;
    try {
      await navigator.clipboard.writeText(result.translation);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = result.translation;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  const handleSpeak = (kind: 'translation' | 'source') => {
    if (speakingTarget === kind) {
      stopSpeaking();
      setSpeakingTarget(null);
      return;
    }

    const text =
      kind === 'translation' ? result?.translation ?? '' : result?.detected_text ?? '';
    if (!text.trim()) return;

    const lang = kind === 'translation' ? mapSpeechLang(targetLanguage) : undefined;
    setSpeakingTarget(kind);
    speakText(text, lang, {
      onEnd: () => setSpeakingTarget((curr) => (curr === kind ? null : curr)),
      onError: () => setSpeakingTarget((curr) => (curr === kind ? null : curr)),
    });
  };

  const loadingLabel =
    loadingTier === 'pro'
      ? strings.loadingPro
      : mode === 'image'
        ? strings.loadingImage
        : strings.loadingText;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="LensContext Translation"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: 'min(372px, calc(100vw - 24px))',
        maxHeight: '420px',
      }}
      className="lc-enter fixed z-[2147483647] flex flex-col overflow-hidden rounded-[10px] border border-hairline bg-surface text-ink shadow-popover"
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className={`flex shrink-0 items-center justify-between gap-[6px] border-b border-hairline bg-surface-secondary px-[10px] py-[7px] select-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex min-w-0 items-center gap-[5px]">
          <GripHorizontal
            size={14}
            strokeWidth={1.75}
            className="shrink-0 text-ink-subtle"
          />
          {loading ? (
            <span className="truncate text-[11.5px] font-medium tracking-[-0.01em] text-ink-muted">
              {loadingLabel}
            </span>
          ) : result ? (
            <div className="flex min-w-0 items-center gap-[5px]">
              <span
                title={result.domain}
                className="truncate rounded-[5px] border border-hairline bg-surface px-[6px] py-[1px] text-[11px] font-medium tracking-[-0.01em] text-ink-muted"
              >
                {result.domain}
              </span>
              {result.modelUsed === 'pro' && (
                <span className="shrink-0 rounded-[5px] bg-accent px-[5px] py-[1px] text-[10.5px] font-semibold tracking-[0.01em] text-accent-fg">
                  Pro
                </span>
              )}
              {refining && (
                <span className="truncate text-[10.5px] text-ink-subtle">
                  {strings.refiningBadge}
                </span>
              )}
            </div>
          ) : (
            <span className="truncate text-[11.5px] font-medium tracking-[-0.01em] text-ink-muted">
              LensContext
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-[2px]">
          {/* Snip Again 1-click button in Image Mode */}
          {mode === 'image' && !loading && (
            <button
              type="button"
              onClick={onSnipAgain}
              title={strings.snipAgainTitle}
              aria-label={strings.snipAgainTitle}
              className="flex h-[24px] w-[24px] items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
            >
              <Crop size={14} strokeWidth={1.75} />
            </button>
          )}

          {/* On-demand Pro deep translation trigger */}
          {result && result.modelUsed === 'flash' && !loading && (
            <button
              type="button"
              onClick={onUpgradePro}
              title={strings.proTitle}
              className="flex h-[24px] items-center gap-[4px] rounded-[5px] border border-hairline bg-surface px-[6px] text-[11px] font-medium tracking-[-0.01em] text-ink transition-colors hover:bg-surface-hover cursor-pointer"
            >
              <Layers size={12} strokeWidth={1.75} className="text-ink-muted" />
              <span>Pro</span>
            </button>
          )}

          {/* TTS Playback button */}
          {result && !loading && speechAvailable && (
            <button
              type="button"
              onClick={() => handleSpeak('translation')}
              title={
                speakingTarget === 'translation'
                  ? strings.stopSpeaking
                  : strings.speakTranslation
              }
              aria-label={strings.speakTranslation}
              className={`flex h-[24px] w-[24px] items-center justify-center rounded-[5px] transition-colors cursor-pointer ${
                speakingTarget === 'translation'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`}
            >
              {speakingTarget === 'translation' ? (
                <Square size={11} strokeWidth={2} />
              ) : (
                <Volume2 size={14} strokeWidth={1.75} />
              )}
            </button>
          )}

          {/* Pin popover button */}
          <button
            type="button"
            onClick={onTogglePin}
            title={pinned ? strings.unpinPopover : strings.pinPopover}
            aria-label={pinned ? strings.unpinPopover : strings.pinPopover}
            aria-pressed={pinned}
            className={`flex h-[24px] w-[24px] items-center justify-center rounded-[5px] transition-colors cursor-pointer ${
              pinned
                ? 'bg-accent text-accent-fg'
                : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
            }`}
          >
            <Pin size={13} strokeWidth={1.75} />
          </button>

          {/* Copy button morphing cleanly to Check */}
          {result && !loading && (
            <button
              type="button"
              onClick={handleCopy}
              title={copied ? strings.copied : strings.copyTranslation}
              aria-label={strings.copyTranslation}
              className="flex h-[24px] w-[24px] items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
            >
              {copied ? (
                <Check size={14} strokeWidth={2} className="text-success" />
              ) : (
                <Copy size={14} strokeWidth={1.75} />
              )}
            </button>
          )}

          {/* Close button */}
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              onClose();
            }}
            title={strings.closeEsc}
            aria-label={strings.closeEsc}
            className="flex h-[24px] w-[24px] items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="lc-scroll overflow-y-auto px-[14px] py-[12px]">
        {loading && (
          <div className="flex flex-col gap-[9px] py-[2px]" aria-busy="true">
            <div className="lc-skeleton h-[13px] w-[92%] rounded-[4px]" />
            <div className="lc-skeleton h-[13px] w-[78%] rounded-[4px]" />
            <div className="lc-skeleton h-[13px] w-[54%] rounded-[4px]" />
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col gap-[10px]">
            <div className="flex items-start gap-[8px] rounded-[7px] border border-hairline bg-surface-secondary px-[10px] py-[9px]">
              <AlertCircle
                size={15}
                strokeWidth={1.75}
                className="mt-[2px] shrink-0 text-danger"
              />
              <p className="m-0 text-[13px] leading-[1.45] text-ink">{error.message}</p>
            </div>

            <div className="flex items-center gap-[8px]">
              <button
                type="button"
                onClick={onRetry}
                className="flex h-[30px] items-center gap-[6px] rounded-[6px] border border-hairline bg-surface-secondary px-[10px] text-[12px] font-medium text-ink transition-colors hover:bg-surface-hover cursor-pointer"
              >
                <RotateCw size={13} strokeWidth={1.75} />
                <span>{strings.retry}</span>
              </button>
            </div>
          </div>
        )}

        {!loading && !error && result && (
          <div className="flex flex-col gap-[10px]">
            {/* Translated body text */}
            <div className="whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-ink select-text">
              {result.translation}
            </div>

            {/* Optional concise context/idiom note */}
            {result.note && (
              <div className="rounded-[6px] border border-hairline bg-surface-secondary px-[10px] py-[7px] text-[12.5px] leading-[1.48] text-ink-muted select-text">
                {result.note}
              </div>
            )}

            {/* Collapsible OCR Source Check content */}
            {mode === 'image' && result.detected_text && showSource && (
              <div className="relative rounded-[6px] border border-hairline bg-surface-secondary px-[10px] py-[8px] pr-[30px] font-mono text-[12px] leading-[1.5] text-ink-muted whitespace-pre-wrap break-words select-text">
                {result.detected_text}
                {speechAvailable && (
                  <button
                    type="button"
                    onClick={() => handleSpeak('source')}
                    title={
                      speakingTarget === 'source'
                        ? strings.stopSpeakingSource
                        : strings.speakSource
                    }
                    aria-label={strings.speakSource}
                    className="absolute right-[5px] top-[5px] flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface-hover hover:text-ink cursor-pointer"
                  >
                    {speakingTarget === 'source' ? (
                      <Square size={10} strokeWidth={2} />
                    ) : (
                      <Volume2 size={13} strokeWidth={1.75} />
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Footer: Inline Target Language Switcher + Inspect Source toggle */}
      {!loading && !error && result && (
        <div className="flex shrink-0 items-center justify-between gap-[8px] border-t border-hairline bg-surface-secondary px-[10px] py-[5px] select-none">
          <div className="flex items-center gap-[5px]">
            <span className="text-[11px] text-ink-subtle">{strings.translateToPrefix}</span>
            <select
              aria-label={strings.changeTargetLangAria}
              value={targetLanguage}
              onChange={(e) => onChangeTargetLanguage(e.target.value)}
              className="h-[22px] rounded-[5px] border border-hairline bg-surface px-[6px] text-[11.5px] font-medium text-ink focus:border-[var(--lc-border-strong)] focus:outline-none cursor-pointer"
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          {mode === 'image' && result.detected_text && (
            <button
              type="button"
              onClick={() => setShowSource((prev) => !prev)}
              className="flex items-center gap-[4px] rounded-[5px] px-[5px] py-[2px] text-[11.5px] font-medium tracking-[-0.01em] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
            >
              {showSource ? (
                <ChevronUp size={13} strokeWidth={1.75} />
              ) : (
                <ChevronDown size={13} strokeWidth={1.75} />
              )}
              <span>{strings.viewSourceText}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
