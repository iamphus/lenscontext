import type { SelectionRect } from '../types';

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'TD',
  'TH',
  'BLOCKQUOTE',
  'ARTICLE',
  'SECTION',
  'MAIN',
  'FIGCAPTION',
  'PRE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'DD',
  'DT',
  'ASIDE',
  'HEADER',
  'FOOTER',
]);

export interface ExtractedSelection {
  pageTitle: string;
  surroundingContext: string;
  targetText: string;
  rect: SelectionRect;
}

/**
 * Collapses repeated inline whitespace while preserving intentional line breaks.
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Caps a parent paragraph/block cleanly to ~maxChars centered around targetText,
 * avoiding mid-word cuts.
 */
export function extractContextWindow(
  fullText: string,
  targetText: string,
  maxChars = 600,
): string {
  const cleanFull = normalizeText(fullText);
  const cleanTarget = normalizeText(targetText);

  if (!cleanFull) {
    return cleanTarget;
  }
  if (cleanFull.length <= maxChars) {
    return cleanFull;
  }

  // Locate targetText inside cleanFull (fallback to case-insensitive search)
  let matchIdx = cleanFull.indexOf(cleanTarget);
  if (matchIdx === -1) {
    matchIdx = cleanFull.toLowerCase().indexOf(cleanTarget.toLowerCase());
  }

  let start: number;
  let end: number;

  if (matchIdx === -1) {
    start = 0;
    end = maxChars;
  } else {
    const matchEnd = matchIdx + cleanTarget.length;
    if (cleanTarget.length >= maxChars) {
      start = matchIdx;
      end = Math.min(cleanFull.length, matchIdx + maxChars);
    } else {
      const remaining = maxChars - cleanTarget.length;
      const beforeBudget = Math.floor(remaining / 2);
      const afterBudget = remaining - beforeBudget;

      start = Math.max(0, matchIdx - beforeBudget);
      end = Math.min(cleanFull.length, matchEnd + afterBudget);

      // Reclaim unused budget from whichever side hit the boundary
      if (start === 0) {
        end = Math.min(cleanFull.length, maxChars);
      } else if (end === cleanFull.length) {
        start = Math.max(0, cleanFull.length - maxChars);
      }
    }
  }

  // Trim cleanly to word boundaries if we sliced in the middle of a word
  if (start > 0 && !/\s/.test(cleanFull[start - 1]) && !/\s/.test(cleanFull[start])) {
    const nextSpace = cleanFull.indexOf(' ', start);
    if (nextSpace !== -1 && (matchIdx === -1 || nextSpace < matchIdx)) {
      start = nextSpace + 1;
    }
  }

  if (
    end < cleanFull.length &&
    !/\s/.test(cleanFull[end - 1]) &&
    !/\s/.test(cleanFull[end])
  ) {
    const prevSpace = cleanFull.lastIndexOf(' ', end);
    const minEnd = matchIdx !== -1 ? matchIdx + cleanTarget.length : start;
    if (prevSpace > minEnd) {
      end = prevSpace;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < cleanFull.length ? '…' : '';
  return `${prefix}${cleanFull.slice(start, end).trim()}${suffix}`;
}

/**
 * Checks whether a DOM node lives inside an editable field (input, textarea, contenteditable).
 */
export function isEditableNode(node: Node | null): boolean {
  let current: Node | null = node;
  while (current) {
    if (current instanceof HTMLElement) {
      const tag = current.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return true;
      }
      if (current.isContentEditable) {
        return true;
      }
      const ce = current.getAttribute('contenteditable');
      if (ce === '' || ce === 'true' || ce === 'plaintext-only') {
        return true;
      }
    }
    current = current.parentNode;
  }
  return false;
}

/**
 * Walks upward to locate the most informative parent block element around the selection.
 */
function findContextContainer(node: Node | null, targetLength: number): HTMLElement | null {
  let el: HTMLElement | null =
    node instanceof HTMLElement ? node : node?.parentElement ?? null;

  let candidate: HTMLElement | null = null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (BLOCK_TAGS.has(el.tagName)) {
      candidate = el;
      const textLen = (el.innerText || '').trim().length;
      // Keep walking up one more block if this block barely contains more than the selection itself
      if (textLen >= Math.max(targetLength + 40, 120)) {
        return el;
      }
    }
    el = el.parentElement;
  }

  return candidate ?? (node instanceof HTMLElement ? node : node?.parentElement ?? null);
}

/**
 * Extracts targetText, surroundingContext (~600 chars), pageTitle, and viewport rect
 * from the active window selection. Returns null if selection is invalid or inside editable/extension UI.
 */
export function extractSelectionContext(
  selection: Selection | null,
  extensionHost: Element | null,
): ExtractedSelection | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  const targetText = normalizeText(selection.toString());
  if (!targetText || targetText.length < 1) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const commonNode = range.commonAncestorContainer;

  // Ignore selections originating inside our own Shadow DOM host
  if (extensionHost && (extensionHost === commonNode || extensionHost.contains(commonNode))) {
    return null;
  }

  // Ignore editable inputs/textareas/contenteditable regions
  if (
    isEditableNode(selection.anchorNode) ||
    isEditableNode(selection.focusNode) ||
    isEditableNode(commonNode)
  ) {
    return null;
  }

  // Determine accurate bounding rect in viewport coordinates
  let domRect = range.getBoundingClientRect();
  if (domRect.width === 0 && domRect.height === 0) {
    const rects = range.getClientRects();
    if (rects.length > 0) {
      domRect = rects[0];
    } else {
      return null;
    }
  }

  const container = findContextContainer(commonNode, targetText.length);
  const rawContext = container?.innerText ?? targetText;
  const surroundingContext = extractContextWindow(rawContext, targetText, 600);

  return {
    pageTitle: document.title?.trim() || window.location.hostname || 'Webpage',
    surroundingContext,
    targetText,
    rect: {
      x: domRect.left,
      y: domRect.top,
      width: domRect.width,
      height: domRect.height,
    },
  };
}
