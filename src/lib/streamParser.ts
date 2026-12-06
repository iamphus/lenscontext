import type { GeminiTranslationSchema } from '../types';

export interface PartialStreamTranslation {
  translation: string;
  domain: string;
  detected_text: string;
  note: string;
  hasTranslationStarted: boolean;
}

function extractClosedTag(raw: string, tag: string): string | null {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
  const m = raw.match(re);
  return m ? m[1].trim() : null;
}

function extractStreamingTag(raw: string, tag: string): string | null {
  const closed = extractClosedTag(raw, tag);
  if (closed !== null) return closed;

  const openRe = new RegExp(`<${tag}>([\\s\\S]*)$`, 'i');
  const m = raw.match(openRe);
  if (!m) return null;

  // Strip any partial closing tag prefix (e.g. "</tra") at the live tail
  return m[1].replace(/<\/?[a-z]*$/i, '').trimStart();
}

/**
 * Incrementally parses tagged streaming output from /translate-stream so
 * translated words render live word-by-word starting from the very first token.
 */
export function parseStreamedTranslation(accumulated: string): PartialStreamTranslation {
  const raw = accumulated.trimStart();
  const translationFromTag = extractStreamingTag(raw, 'translation');
  const domain = extractClosedTag(raw, 'domain') ?? '';
  const detected_text = extractClosedTag(raw, 'source') ?? '';
  const note = extractClosedTag(raw, 'note') ?? '';

  if (translationFromTag !== null) {
    return {
      translation: translationFromTag,
      domain,
      detected_text,
      note,
      hasTranslationStarted: translationFromTag.length > 0,
    };
  }

  // Fallback if model omitted <translation> tag altogether (only if not currently mid-opening-tag)
  if (raw.length > 0 && !raw.startsWith('<')) {
    const beforeNextTag = raw.split(/<(?:domain|source|note)>/i)[0].trim();
    return {
      translation: beforeNextTag,
      domain,
      detected_text,
      note,
      hasTranslationStarted: beforeNextTag.length > 0,
    };
  }

  return {
    translation: '',
    domain,
    detected_text,
    note,
    hasTranslationStarted: false,
  };
}

export function finalizeStreamedTranslation(
  accumulated: string,
  mode: 'text' | 'image',
): GeminiTranslationSchema {
  const parsed = parseStreamedTranslation(accumulated);
  return {
    detected_text: mode === 'text' ? '' : parsed.detected_text.trim(),
    domain: parsed.domain.trim() || 'General',
    translation: parsed.translation.trim(),
    note: parsed.note.trim(),
  };
}
