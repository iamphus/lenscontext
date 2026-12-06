import type { UiLanguage } from '../lib/i18n';

export type ThemeMode = 'system' | 'light' | 'dark';
export type { UiLanguage };

export type ModelTier = 'flash' | 'pro';

export type EngineUsed = ModelTier | 'free';

export type HighlightMode = 'button' | 'instant' | 'off';

export const MODEL_IDS: Record<ModelTier, string> = {
  flash: 'gemini-3.1-flash-lite',
  pro: 'gemini-3.5-flash-lite',
};

export interface ExtensionSettings {
  apiKey: string;
  proxyUrl: string;
  targetLanguage: string;
  highlightMode: HighlightMode;
  autoShowTrigger: boolean;
  disabledHosts: string[];
  theme: ThemeMode;
  uiLanguage: UiLanguage;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiKey: '',
  proxyUrl: '',
  targetLanguage: 'Tiếng Việt',
  highlightMode: 'button',
  autoShowTrigger: true,
  disabledHosts: [],
  theme: 'system',
  uiLanguage: 'auto',
};

export const TARGET_LANGUAGES = [
  'Tiếng Việt',
  'English',
  '日本語',
  '한국어',
  '中文 (简体)',
  '中文 (繁體)',
  'Français',
  'Deutsch',
  'Español',
  'ภาษาไทย',
] as const;

export interface HistoryEntry {
  id: string;
  timestamp: number;
  mode: 'text' | 'image';
  sourceText: string;
  translation: string;
  domain: string;
  targetLanguage: string;
  pageTitle: string;
}

export interface SelectionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextTranslationPayload {
  mode: 'text';
  pageTitle: string;
  surroundingContext: string;
  targetText: string;
}

export interface ImageTranslationPayload {
  mode: 'image';
  pageTitle: string;
  imageBase64: string;
  mimeType: 'image/png';
  upscaled?: boolean;
}

export type TranslationPayload = TextTranslationPayload | ImageTranslationPayload;

export interface GeminiTranslationSchema {
  detected_text: string;
  domain: string;
  translation: string;
  note: string;
}

export interface TranslationResult extends GeminiTranslationSchema {
  modelUsed: EngineUsed;
}

export type TranslationErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMIT'
  | 'NETWORK_ERROR'
  | 'API_ERROR'
  | 'PARSE_ERROR'
  | 'CAPTURE_FAILED';

export interface TranslationError {
  code: TranslationErrorCode;
  message: string;
  status?: number;
}

export type TranslateResponse =
  | { ok: true; data: TranslationResult }
  | { ok: false; error: TranslationError };

export type CaptureResponse =
  | { ok: true; dataUrl: string }
  | { ok: false; error: TranslationError };

export type TestConnectionResponse =
  | { ok: true; mode?: 'proxy' | 'byok' }
  | { ok: false; error: string };

export type ExtensionMessage =
  | { type: 'PING' }
  | { type: 'PREWARM' }
  | { type: 'START_SNIP' }
  | { type: 'TRANSLATE_SELECTION'; selectionText?: string }
  | { type: 'CAPTURE_VISIBLE_TAB' }
  | {
      type: 'TRANSLATE';
      payload: TranslationPayload;
      tier: ModelTier;
      targetLanguage?: string;
    }
  | {
      type: 'QUICK_TRANSLATE';
      payload: TextTranslationPayload;
      targetLanguage?: string;
    }
  | { type: 'TEST_CONNECTION'; apiKey?: string; proxyUrl?: string }
  | { type: 'OPEN_POPUP' };
