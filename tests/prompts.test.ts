import { describe, expect, it } from 'vitest';
import {
  buildImageUserPrompt,
  buildSystemInstruction,
  buildTextUserPrompt,
} from '../src/lib/prompts';
import type { ImageTranslationPayload, TextTranslationPayload } from '../src/types';

const textPayload: TextTranslationPayload = {
  mode: 'text',
  pageTitle: 'React Docs',
  surroundingContext: 'Hooks let you use state without writing a class.',
  targetText: 'state',
};

const imagePayload: ImageTranslationPayload = {
  mode: 'image',
  pageTitle: 'One Piece Chapter 1100',
  imageBase64: 'iVBORw0KGgo=',
  mimeType: 'image/png',
};

describe('prompts', () => {
  it('should name the target language and require strict JSON in the system instruction', () => {
    const instruction = buildSystemInstruction('日本語');

    expect(instruction).toContain('context-aware translation into 日本語');
    expect(instruction).toContain('Return strictly valid JSON');
  });

  it('should wrap text payload fields in their delimiter tags', () => {
    const prompt = buildTextUserPrompt(textPayload, 'Tiếng Việt');

    expect(prompt.split('\n')[0]).toBe('Target language: Tiếng Việt');
    expect(prompt).toContain('<page_title>React Docs</page_title>');
    expect(prompt).toContain(
      '<surrounding_context>Hooks let you use state without writing a class.</surrounding_context>',
    );
    expect(prompt).toContain('<target_text>state</target_text>');
  });

  it('should ask for transcription before translation in the image prompt', () => {
    const prompt = buildImageUserPrompt(imagePayload, 'English');

    expect(prompt).toContain('<page_title>One Piece Chapter 1100</page_title>');
    expect(prompt.indexOf('Step 1')).toBeLessThan(prompt.indexOf('Step 2'));
    expect(prompt).toContain('Translate the transcribed text accurately into English');
  });

  it('should not embed raw image data in the image prompt', () => {
    const prompt = buildImageUserPrompt(imagePayload, 'English');

    expect(prompt).not.toContain(imagePayload.imageBase64);
  });
});
