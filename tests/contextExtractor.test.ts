import { describe, expect, it } from 'vitest';
import { extractContextWindow, normalizeText } from '../src/lib/contextExtractor';

describe('contextExtractor', () => {
  it('normalizes extra inline spaces while preserving paragraphs', () => {
    expect(normalizeText('  Hello   world \r\n\r\n\r\n  Second   line  ')).toBe(
      'Hello world \n\n Second line',
    );
  });

  it('returns the full paragraph when under maxChars', () => {
    const para = 'React uses a virtual DOM to reconcile UI updates efficiently.';
    expect(extractContextWindow(para, 'virtual DOM', 600)).toBe(para);
  });

  it('centers the ~600-char context window around targetText without cutting words', () => {
    const before = 'alpha beta gamma delta '.repeat(25); // ~575 chars
    const target = 'CRITICAL_TERM';
    const after = ' epsilon zeta eta theta'.repeat(25); // ~575 chars
    const full = `${before}${target}${after}`;

    const windowText = extractContextWindow(full, target, 600);

    expect(windowText).toContain(target);
    expect(windowText.length).toBeLessThanOrEqual(604); // includes up to 2 ellipsis chars
    expect(windowText.startsWith('…')).toBe(true);
    expect(windowText.endsWith('…')).toBe(true);
    // Ensure we didn't cut mid-word
    expect(windowText).not.toMatch(/…[a-z]{1,2}\s/);
  });

  it('reclaims budget when targetText is near the start of a long paragraph', () => {
    const full = `TargetWord ${'sentence word '.repeat(80)}`;
    const windowText = extractContextWindow(full, 'TargetWord', 600);

    expect(windowText.startsWith('TargetWord')).toBe(true);
    expect(windowText.endsWith('…')).toBe(true);
    expect(windowText.length).toBeGreaterThan(550);
    expect(windowText.length).toBeLessThanOrEqual(602);
  });
});
