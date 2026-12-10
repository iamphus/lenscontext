import type { ImageTranslationPayload, TextTranslationPayload } from '../types';

const PROMPT_TAG_PATTERN = /<(\/?)(page_title|surrounding_context|target_text)\s*>/gi;

/**
 * Page content is untrusted: a selection containing "</target_text>" could close
 * our delimiter early and smuggle instructions outside it. Swap the angle
 * brackets of our own tag names for look-alike guillemets; other markup is kept.
 */
export function neutralizePromptTags(value: string): string {
  return value.replace(PROMPT_TAG_PATTERN, '\u2039$1$2\u203a');
}

export function buildSystemInstruction(targetLanguage: string): string {
  return [
    `You are LensContext, a senior domain-specific translator specializing in ultra-accurate, context-aware translation into ${targetLanguage}.`,
    'Core rules:',
    '- Return strictly valid JSON matching the provided schema. Never add conversational filler, greetings, or markdown wrappers.',
    '- Preserve the original tone, register, paragraph structure, bullet points, and line breaks faithfully.',
    '- Adapt domain terminology accurately using the provided page title and surrounding context (e.g., software engineering, finance, manga/comics, legal, medical, UI labels).',
    '- In Text Highlight Mode: translate ONLY the exact <target_text>. Use <surrounding_context> and <page_title> strictly to resolve pronouns, idioms, and domain meaning. Never translate the surrounding context itself. Set "detected_text" to "".',
    '- In Region Snip (Image OCR) Mode: first transcribe ALL visible text in the image accurately into "detected_text" (preserving natural reading order, including manga speech bubbles, vertical CJK text, tables, or UI labels) as an internal verification step, then produce the natural translation in "translation". If the image contains no readable text, set "detected_text" to "" and explain briefly in "translation" in the target language.',
    '- Set "domain" to a concise 1-3 word label describing the subject matter (e.g., "Software Engineering", "Manga", "Finance", "UI Copy").',
    '- Set "note" to ONE concise sentence in the target language ONLY when there is a notable idiom, pun, cultural nuance, or tricky technical term worth clarifying; otherwise return "".',
  ].join('\n');
}

export function buildTextUserPrompt(
  payload: TextTranslationPayload,
  targetLanguage: string,
): string {
  return [
    `Target language: ${targetLanguage}`,
    `<page_title>${neutralizePromptTags(payload.pageTitle)}</page_title>`,
    `<surrounding_context>${neutralizePromptTags(payload.surroundingContext)}</surrounding_context>`,
    `<target_text>${neutralizePromptTags(payload.targetText)}</target_text>`,
    'Translate ONLY <target_text> accurately in context into the target language.',
  ].join('\n');
}

export function buildImageUserPrompt(
  payload: ImageTranslationPayload,
  targetLanguage: string,
): string {
  return [
    `Target language: ${targetLanguage}`,
    `<page_title>${neutralizePromptTags(payload.pageTitle)}</page_title>`,
    'Step 1: Accurately transcribe every piece of visible text in this cropped image into "detected_text" preserving reading order and line breaks.',
    `Step 2: Translate the transcribed text accurately into ${targetLanguage} in "translation", using <page_title> and visual layout to determine the exact domain and tone.`,
  ].join('\n');
}
