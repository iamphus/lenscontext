import type { HistoryEntry } from '../types';

const HISTORY_KEY = 'lenscontext_history';
export const MAX_HISTORY_ITEMS = 20;

export function mergeHistoryEntries(
  existing: HistoryEntry[],
  incoming: Omit<HistoryEntry, 'id' | 'timestamp'>,
  now = Date.now(),
): HistoryEntry[] {
  const cleanTranslation = incoming.translation.trim();
  if (!cleanTranslation) return existing;

  const cleanSource = incoming.sourceText.trim();
  const entry: HistoryEntry = {
    id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    mode: incoming.mode,
    sourceText: cleanSource.slice(0, 400),
    translation: cleanTranslation.slice(0, 1200),
    domain: incoming.domain.trim() || 'General',
    targetLanguage: incoming.targetLanguage,
    pageTitle: incoming.pageTitle.trim().slice(0, 120) || 'Webpage',
  };

  // Deduplicate identical recent source+targetLanguage+translation
  const filtered = existing.filter(
    (item) =>
      !(
        item.targetLanguage === entry.targetLanguage &&
        item.translation === entry.translation &&
        item.sourceText === entry.sourceText
      ),
  );

  return [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS);
}

export async function getHistory(): Promise<HistoryEntry[]> {
  const result = await chrome.storage.local.get(HISTORY_KEY);
  const raw = result[HISTORY_KEY];
  return Array.isArray(raw) ? (raw as HistoryEntry[]) : [];
}

export async function addHistoryEntry(
  incoming: Omit<HistoryEntry, 'id' | 'timestamp'>,
): Promise<HistoryEntry[]> {
  const existing = await getHistory();
  const next = mergeHistoryEntries(existing, incoming);
  await chrome.storage.local.set({ [HISTORY_KEY]: next });
  return next;
}

export async function clearHistory(): Promise<void> {
  await chrome.storage.local.set({ [HISTORY_KEY]: [] });
}

export function subscribeHistory(
  onChange: (entries: HistoryEntry[]) => void,
): () => void {
  const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (
    changes,
    areaName,
  ) => {
    if (areaName !== 'local' || !changes[HISTORY_KEY]) return;
    const raw = changes[HISTORY_KEY].newValue;
    onChange(Array.isArray(raw) ? (raw as HistoryEntry[]) : []);
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
