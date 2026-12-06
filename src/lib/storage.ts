import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
  type HighlightMode,
  type ThemeMode,
  type UiLanguage,
} from '../types';
import { getDefaultTargetLanguage } from './i18n';

const STORAGE_KEY = 'lenscontext_settings';

export function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

export function isHostDisabled(disabledHosts: string[], hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  return disabledHosts.some((h) => normalizeHostname(h) === normalized);
}

function normalizeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const validThemes: ThemeMode[] = ['system', 'light', 'dark'];
  const validHighlightModes: HighlightMode[] = ['button', 'instant', 'off'];
  const validUiLangs: UiLanguage[] = ['auto', 'en', 'vi'];

  const theme =
    raw?.theme && validThemes.includes(raw.theme) ? raw.theme : DEFAULT_SETTINGS.theme;

  const uiLanguage =
    raw?.uiLanguage && validUiLangs.includes(raw.uiLanguage)
      ? raw.uiLanguage
      : DEFAULT_SETTINGS.uiLanguage;

  let highlightMode: HighlightMode = DEFAULT_SETTINGS.highlightMode;
  if (raw?.highlightMode && validHighlightModes.includes(raw.highlightMode)) {
    highlightMode = raw.highlightMode;
  } else if (typeof raw?.autoShowTrigger === 'boolean') {
    highlightMode = raw.autoShowTrigger ? 'button' : 'off';
  }

  const disabledHosts = Array.isArray(raw?.disabledHosts)
    ? Array.from(
        new Set(
          raw.disabledHosts
            .filter((h): h is string => typeof h === 'string')
            .map(normalizeHostname)
            .filter(Boolean),
        ),
      )
    : [];

  return {
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : DEFAULT_SETTINGS.apiKey,
    proxyUrl: typeof raw?.proxyUrl === 'string' ? raw.proxyUrl : DEFAULT_SETTINGS.proxyUrl,
    targetLanguage:
      typeof raw?.targetLanguage === 'string' && raw.targetLanguage.trim()
        ? raw.targetLanguage
        : getDefaultTargetLanguage(),
    highlightMode,
    autoShowTrigger: highlightMode !== 'off',
    disabledHosts,
    theme,
    uiLanguage,
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeSettings(result[STORAGE_KEY] as Partial<ExtensionSettings> | undefined);
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const merged: Partial<ExtensionSettings> = { ...current, ...patch };
  if (patch.highlightMode) {
    merged.autoShowTrigger = patch.highlightMode !== 'off';
  } else if (typeof patch.autoShowTrigger === 'boolean' && !patch.highlightMode) {
    merged.highlightMode = patch.autoShowTrigger ? 'button' : 'off';
  }
  const next = normalizeSettings(merged);
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function toggleDisabledHost(hostname: string): Promise<ExtensionSettings> {
  const normalized = normalizeHostname(hostname);
  const current = await getSettings();
  if (!normalized) return current;

  const exists = isHostDisabled(current.disabledHosts, normalized);
  const nextHosts = exists
    ? current.disabledHosts.filter((h) => normalizeHostname(h) !== normalized)
    : [...current.disabledHosts, normalized];

  return saveSettings({ disabledHosts: nextHosts });
}

export function subscribeSettings(
  onChange: (settings: ExtensionSettings) => void,
): () => void {
  const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (
    changes,
    areaName,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    onChange(normalizeSettings(changes[STORAGE_KEY].newValue as Partial<ExtensionSettings>));
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
