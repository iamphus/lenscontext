import { describe, expect, it } from 'vitest';
import { MAX_HISTORY_ITEMS, mergeHistoryEntries } from '../src/lib/history';
import { isHostDisabled, normalizeHostname } from '../src/lib/storage';
import { mapSpeechLang } from '../src/lib/tts';
import type { HistoryEntry } from '../src/types';

describe('UX utilities (history, site exclusion, TTS)', () => {
  it('deduplicates and caps local translation history to 20 entries', () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < 25; i++) {
      list = mergeHistoryEntries(
        list,
        {
          mode: 'text',
          sourceText: `Source ${i}`,
          translation: `Translation ${i}`,
          domain: 'General',
          targetLanguage: 'Tiếng Việt',
          pageTitle: 'Docs',
        },
        1000 + i,
      );
    }

    expect(list.length).toBe(MAX_HISTORY_ITEMS);
    expect(list[0].translation).toBe('Translation 24');

    // Re-adding an identical translation moves it to the top without duplicating
    const deduped = mergeHistoryEntries(
      list,
      {
        mode: 'text',
        sourceText: 'Source 10',
        translation: 'Translation 10',
        domain: 'General',
        targetLanguage: 'Tiếng Việt',
        pageTitle: 'Docs',
      },
      2000,
    );
    expect(deduped.length).toBe(MAX_HISTORY_ITEMS);
    expect(deduped[0].translation).toBe('Translation 10');
    expect(deduped.filter((x) => x.translation === 'Translation 10').length).toBe(1);
  });

  it('normalizes hostnames and checks site exclusion case-insensitively', () => {
    expect(normalizeHostname('  WWW.GitHub.com ')).toBe('github.com');
    expect(isHostDisabled(['github.com', 'docs.google.com'], 'www.GITHUB.com')).toBe(true);
    expect(isHostDisabled(['github.com'], 'developer.mozilla.org')).toBe(false);
  });

  it('maps target languages to BCP-47 speech codes accurately', () => {
    expect(mapSpeechLang('Tiếng Việt')).toBe('vi-VN');
    expect(mapSpeechLang('English')).toBe('en-US');
    expect(mapSpeechLang('日本語')).toBe('ja-JP');
    expect(mapSpeechLang('한국어')).toBe('ko-KR');
  });
});
