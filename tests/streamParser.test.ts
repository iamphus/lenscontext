import { describe, expect, it } from 'vitest';
import {
  finalizeStreamedTranslation,
  parseStreamedTranslation,
} from '../src/lib/streamParser';

describe('streamParser', () => {
  it('streams partial translation cleanly before closing tag arrives', () => {
    const partial = parseStreamedTranslation('<translation>Bị trục xuất do áp lực</tra');
    expect(partial.hasTranslationStarted).toBe(true);
    expect(partial.translation).toBe('Bị trục xuất do áp lực');
    expect(partial.domain).toBe('');
  });

  it('parses completed XML tags for image OCR mode including source and note', () => {
    const raw = [
      '<translation>Tự động thu hồi khi thiếu RAM</translation>',
      '<domain>Kubernetes</domain>',
      '<source>メモリ不足により自動退避</source>',
      '<note>Thuật ngữ hệ thống.</note>',
    ].join('\n');

    const final = finalizeStreamedTranslation(raw, 'image');
    expect(final).toEqual({
      translation: 'Tự động thu hồi khi thiếu RAM',
      domain: 'Kubernetes',
      detected_text: 'メモリ不足により自動退避',
      note: 'Thuật ngữ hệ thống.',
    });
  });

  it('forces detected_text to empty string in text mode', () => {
    const raw =
      '<translation>Xin chào</translation><domain>General</domain><source>Hello</source><note></note>';
    const final = finalizeStreamedTranslation(raw, 'text');
    expect(final.detected_text).toBe('');
    expect(final.translation).toBe('Xin chào');
  });

  it('gracefully falls back when model omits XML wrapper tags', () => {
    const partial = parseStreamedTranslation('Bản dịch trực tiếp không có thẻ');
    expect(partial.hasTranslationStarted).toBe(true);
    expect(partial.translation).toBe('Bản dịch trực tiếp không có thẻ');
  });
});
