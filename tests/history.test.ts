import { describe, expect, it } from 'vitest';
import { mergeHistoryEntries } from '../src/lib/history';
import type { HistoryEntry } from '../src/types';

type Incoming = Omit<HistoryEntry, 'id' | 'timestamp'>;

function makeIncoming(overrides: Partial<Incoming> = {}): Incoming {
  return {
    mode: 'text',
    sourceText: 'Hello',
    translation: 'Xin chào',
    domain: 'General',
    targetLanguage: 'Tiếng Việt',
    pageTitle: 'Docs',
    ...overrides,
  };
}

describe('mergeHistoryEntries', () => {
  it('should return existing list unchanged when translation is blank', () => {
    const existing = mergeHistoryEntries([], makeIncoming(), 1000);

    const result = mergeHistoryEntries(existing, makeIncoming({ translation: '   \n ' }), 2000);

    expect(result).toBe(existing);
  });

  it('should trim and truncate long fields to their storage limits', () => {
    const [entry] = mergeHistoryEntries(
      [],
      makeIncoming({
        sourceText: `  ${'s'.repeat(500)}  `,
        translation: `  ${'t'.repeat(1500)}  `,
        pageTitle: `  ${'p'.repeat(200)}  `,
      }),
      1000,
    );

    expect(entry.sourceText).toHaveLength(400);
    expect(entry.translation).toHaveLength(1200);
    expect(entry.pageTitle).toHaveLength(120);
  });

  it('should fall back to default domain and page title when blank', () => {
    const [entry] = mergeHistoryEntries([], makeIncoming({ domain: ' ', pageTitle: '' }), 1000);

    expect(entry.domain).toBe('General');
    expect(entry.pageTitle).toBe('Webpage');
  });

  it('should keep same translation for different target languages as separate entries', () => {
    const first = mergeHistoryEntries([], makeIncoming(), 1000);

    const result = mergeHistoryEntries(first, makeIncoming({ targetLanguage: 'English' }), 2000);

    expect(result).toHaveLength(2);
    expect(result.map((item) => item.targetLanguage)).toEqual(['English', 'Tiếng Việt']);
  });

  it('should stamp entries with the provided timestamp', () => {
    const [entry] = mergeHistoryEntries([], makeIncoming(), 1234);

    expect(entry.timestamp).toBe(1234);
    expect(entry.id.startsWith('1234-')).toBe(true);
  });
});
