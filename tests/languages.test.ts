import { describe, expect, it } from 'vitest';
import { mapTargetLanguageCode } from '../src/lib/freeTranslate';
import { getLanguageLocale, LANGUAGE_LOCALES } from '../src/lib/languages';
import { mapSpeechLang } from '../src/lib/tts';
import { TARGET_LANGUAGES } from '../src/types';

describe('languages', () => {
  it('should define locale codes for every selectable target language', () => {
    expect(Object.keys(LANGUAGE_LOCALES).sort()).toEqual([...TARGET_LANGUAGES].sort());
  });

  it('should return undefined when target language is missing or unknown', () => {
    expect(getLanguageLocale(undefined)).toBeUndefined();
    expect(getLanguageLocale('Klingon')).toBeUndefined();
  });

  it('should ignore inherited object keys instead of returning prototype members', () => {
    expect(getLanguageLocale('toString')).toBeUndefined();
    expect(mapTargetLanguageCode('constructor')).toBe('vi');
    expect(mapSpeechLang('hasOwnProperty')).toBe('en-US');
  });

  it('should keep translate and speech codes consistent for Chinese variants', () => {
    expect(mapTargetLanguageCode('中文 (简体)')).toBe('zh-CN');
    expect(mapSpeechLang('中文 (简体)')).toBe('zh-CN');
    expect(mapTargetLanguageCode('中文 (繁體)')).toBe('zh-TW');
    expect(mapSpeechLang('中文 (繁體)')).toBe('zh-TW');
  });
});
