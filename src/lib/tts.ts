import { getLanguageLocale } from './languages';

export function mapSpeechLang(targetLanguage?: string): string {
  return getLanguageLocale(targetLanguage)?.speechLang ?? 'en-US';
}

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function stopSpeaking(): void {
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(
  text: string,
  lang?: string,
  callbacks?: { onEnd?: () => void; onError?: () => void },
): boolean {
  if (!isSpeechSupported() || !text.trim()) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.trim());
    if (lang) {
      utterance.lang = lang;
    }
    utterance.rate = 1.0;
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onError?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    callbacks?.onError?.();
    return false;
  }
}
