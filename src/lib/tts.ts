const SPEECH_LANG_MAP: Record<string, string> = {
  'Tiếng Việt': 'vi-VN',
  English: 'en-US',
  日本語: 'ja-JP',
  한국어: 'ko-KR',
  '中文 (简体)': 'zh-CN',
  '中文 (繁體)': 'zh-TW',
  Français: 'fr-FR',
  Deutsch: 'de-DE',
  Español: 'es-ES',
  ภาษาไทย: 'th-TH',
};

export function mapSpeechLang(targetLanguage?: string): string {
  if (!targetLanguage) return 'en-US';
  return SPEECH_LANG_MAP[targetLanguage] ?? 'en-US';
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
