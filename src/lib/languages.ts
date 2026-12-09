import type { TARGET_LANGUAGES } from '../types';

export type TargetLanguage = (typeof TARGET_LANGUAGES)[number];

export interface LanguageLocale {
  /** Language code accepted by the Google Translate quick-translate endpoint. */
  translateCode: string;
  /** BCP-47 tag used by the Web Speech API. */
  speechLang: string;
}

/**
 * Single source of truth for per-language locale codes. Typed against
 * TARGET_LANGUAGES so adding a language without its codes fails to compile.
 */
export const LANGUAGE_LOCALES: Record<TargetLanguage, LanguageLocale> = {
  'Tiếng Việt': { translateCode: 'vi', speechLang: 'vi-VN' },
  English: { translateCode: 'en', speechLang: 'en-US' },
  日本語: { translateCode: 'ja', speechLang: 'ja-JP' },
  한국어: { translateCode: 'ko', speechLang: 'ko-KR' },
  '中文 (简体)': { translateCode: 'zh-CN', speechLang: 'zh-CN' },
  '中文 (繁體)': { translateCode: 'zh-TW', speechLang: 'zh-TW' },
  Français: { translateCode: 'fr', speechLang: 'fr-FR' },
  Deutsch: { translateCode: 'de', speechLang: 'de-DE' },
  Español: { translateCode: 'es', speechLang: 'es-ES' },
  ภาษาไทย: { translateCode: 'th', speechLang: 'th-TH' },
};

export function getLanguageLocale(targetLanguage?: string): LanguageLocale | undefined {
  if (!targetLanguage) return undefined;
  return Object.prototype.hasOwnProperty.call(LANGUAGE_LOCALES, targetLanguage)
    ? LANGUAGE_LOCALES[targetLanguage as TargetLanguage]
    : undefined;
}
