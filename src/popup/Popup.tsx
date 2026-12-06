import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Crop,
  Globe,
  Monitor,
  Moon,
  Scan,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import { clearHistory, getHistory, subscribeHistory } from '../lib/history';
import { formatRelativeTime, getStrings, resolveUiLanguage } from '../lib/i18n';
import {
  getSettings,
  isHostDisabled,
  normalizeHostname,
  saveSettings,
  toggleDisabledHost,
} from '../lib/storage';
import {
  DEFAULT_SETTINGS,
  TARGET_LANGUAGES,
  type ExtensionMessage,
  type ExtensionSettings,
  type HighlightMode,
  type HistoryEntry,
  type ThemeMode,
  type UiLanguage,
} from '../types';

type ActiveTab = 'settings' | 'history';

function resolveTheme(pref: ThemeMode): 'light' | 'dark' {
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const Popup: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('settings');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [currentHost, setCurrentHost] = useState<string>('');
  const [snipShortcut, setSnipShortcut] = useState<string>('Alt+X');
  const [snipError, setSnipError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveTheme('system'),
  );

  const resolvedUiLang = resolveUiLanguage(settings.uiLanguage);
  const strings = getStrings(resolvedUiLang);

  useEffect(() => {
    getSettings().then((loaded) => {
      setSettings(loaded);
      setResolvedTheme(resolveTheme(loaded.theme));
    });

    getHistory().then(setHistory).catch(() => {});
    const unsubHistory = subscribeHistory(setHistory);

    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (!tab?.url) return;
        try {
          const parsed = new URL(tab.url);
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            setCurrentHost(normalizeHostname(parsed.hostname));
          }
        } catch {
          // Ignore invalid URLs
        }
      })
      .catch(() => {});

    chrome.commands
      ?.getAll()
      .then((cmds) => {
        const snipCmd = cmds.find((c) => c.name === 'trigger-snip');
        if (snipCmd) {
          setSnipShortcut(snipCmd.shortcut || '');
        }
      })
      .catch(() => {});

    return () => {
      unsubHistory();
    };
  }, []);

  useEffect(() => {
    const updateTheme = () => {
      const next = resolveTheme(settings.theme);
      setResolvedTheme(next);
      document.documentElement.setAttribute('data-theme', next);
    };
    updateTheme();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', updateTheme);
    return () => mq.removeEventListener('change', updateTheme);
  }, [settings.theme]);

  const updateSetting = async <K extends keyof ExtensionSettings>(
    key: K,
    value: ExtensionSettings[K],
  ) => {
    const next = await saveSettings({ [key]: value });
    setSettings(next);
  };

  const handleToggleCurrentSite = async () => {
    if (!currentHost) return;
    const next = await toggleDisabledHost(currentHost);
    setSettings(next);
  };

  const handleSnipNow = async () => {
    setSnipError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'START_SNIP',
      } satisfies ExtensionMessage)) as { ok?: boolean; error?: string } | undefined;

      if (res?.ok) {
        window.close();
      } else {
        setSnipError(res?.error || strings.errSnipStartFailed);
      }
    } catch {
      setSnipError(strings.errSnipStartFailed);
    }
  };

  const handleCopyHistory = async (entry: HistoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.translation);
      setCopiedId(entry.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === entry.id ? null : curr));
      }, 1300);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleClearHistory = async () => {
    await clearHistory();
    setHistory([]);
  };

  const currentSiteDisabled = currentHost
    ? isHostDisabled(settings.disabledHosts, currentHost)
    : false;

  const highlightOptions: Array<{ value: HighlightMode; label: string }> = [
    { value: 'button', label: strings.highlightButton },
    { value: 'instant', label: strings.highlightInstant },
    { value: 'off', label: strings.highlightOff },
  ];

  const themeOptions: Array<{
    value: ThemeMode;
    label: string;
    Icon: React.FC<{ size?: number; strokeWidth?: number }>;
  }> = [
    { value: 'system', label: strings.themeSystem, Icon: Monitor },
    { value: 'light', label: strings.themeLight, Icon: Sun },
    { value: 'dark', label: strings.themeDark, Icon: Moon },
  ];

  const uiLangOptions: Array<{ value: UiLanguage; label: string }> = [
    { value: 'auto', label: strings.uiLangAuto },
    { value: 'en', label: 'EN' },
    { value: 'vi', label: 'VI' },
  ];

  return (
    <div
      data-theme={resolvedTheme}
      className="w-[348px] bg-surface text-ink select-none"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-hairline px-[14px] py-[11px]">
        <div className="flex items-center gap-[8px]">
          <div className="flex h-[24px] w-[24px] items-center justify-center rounded-[6px] bg-accent text-accent-fg">
            <Scan size={14} strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="m-0 text-[13.5px] font-semibold leading-none tracking-[-0.02em] text-ink">
              LensContext
            </h1>
            <div className="mt-[3px] flex items-center gap-[5px]">
              <span className="inline-block h-[6px] w-[6px] rounded-full bg-success" />
              <span className="text-[11px] leading-none text-ink-muted">
                {strings.statusReady}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSnipNow}
          className="flex h-[28px] items-center gap-[6px] rounded-[6px] bg-accent px-[10px] text-[12px] font-medium tracking-[-0.01em] text-accent-fg transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
        >
          <Crop size={13} strokeWidth={1.75} />
          <span>{strings.snipButton}</span>
        </button>
      </header>

      {/* Clean 2-tab Switcher (Settings | Recent History) */}
      <div className="border-b border-hairline px-[14px] py-[8px]">
        <div
          role="tablist"
          className="grid grid-cols-2 rounded-[7px] border border-hairline bg-surface-secondary p-[2px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`flex h-[26px] items-center justify-center gap-[5px] rounded-[5px] text-[12px] font-medium transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'border border-hairline bg-surface text-ink'
                : 'border border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            <SlidersHorizontal size={12} strokeWidth={1.75} />
            <span>{strings.tabSettings}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`flex h-[26px] items-center justify-center gap-[5px] rounded-[5px] text-[12px] font-medium transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'border border-hairline bg-surface text-ink'
                : 'border border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            <Clock size={12} strokeWidth={1.75} />
            <span>{strings.tabHistory}</span>
            {history.length > 0 && (
              <span className="rounded-[4px] bg-surface-hover px-[5px] py-[0.5px] font-mono text-[10.5px] text-ink-muted">
                {history.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {snipError && (
        <div className="mx-[14px] mt-[10px] flex items-start gap-[7px] rounded-[6px] border border-hairline bg-surface-secondary px-[10px] py-[8px] text-[12px] text-danger">
          <AlertCircle size={14} strokeWidth={1.75} className="mt-[1px] shrink-0" />
          <span className="leading-[1.4]">{snipError}</span>
        </div>
      )}

      {activeTab === 'settings' ? (
        <main className="flex flex-col gap-[11px] px-[14px] py-[13px]">
          {/* Per-site Exclusion Toggle */}
          {currentHost && (
            <section className="flex items-center justify-between gap-[10px] rounded-[7px] border border-hairline bg-surface-secondary px-[10px] py-[8px]">
              <div className="flex min-w-0 items-center gap-[7px]">
                <Globe size={14} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium tracking-[-0.01em] text-ink">
                    {strings.disableOnSiteTitle}
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-ink-muted">
                    {currentHost}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={currentSiteDisabled}
                onClick={() => void handleToggleCurrentSite()}
                className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  currentSiteDisabled
                    ? 'border-transparent bg-accent'
                    : 'border-hairline bg-surface'
                }`}
              >
                <span
                  className={`inline-block h-[14px] w-[14px] rounded-full transition-transform ${
                    currentSiteDisabled
                      ? 'translate-x-[18px] bg-accent-fg'
                      : 'translate-x-[2px] bg-ink-muted'
                  }`}
                />
              </button>
            </section>
          )}

          {/* Target Language */}
          <section className="flex items-center justify-between gap-[10px]">
            <label
              htmlFor="lc-target-lang"
              className="text-[12.5px] font-medium tracking-[-0.01em] text-ink"
            >
              {strings.targetLanguageLabel}
            </label>
            <select
              id="lc-target-lang"
              value={settings.targetLanguage}
              onChange={(e) => void updateSetting('targetLanguage', e.target.value)}
              className="h-[30px] w-[166px] rounded-[6px] border border-hairline bg-surface-secondary px-[8px] text-[12.5px] font-medium text-ink focus:border-[var(--lc-border-strong)] focus:outline-none cursor-pointer"
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </section>

          {/* Highlight Mode (Button / Instant / Off) */}
          <section className="flex items-center justify-between gap-[10px]">
            <span className="text-[12.5px] font-medium tracking-[-0.01em] text-ink">
              {strings.highlightModeLabel}
            </span>
            <div
              role="radiogroup"
              aria-label={strings.highlightModeLabel}
              className="grid grid-cols-3 rounded-[7px] border border-hairline bg-surface-secondary p-[2px]"
            >
              {highlightOptions.map(({ value, label }) => {
                const active = settings.highlightMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => void updateSetting('highlightMode', value)}
                    className={`flex h-[24px] items-center justify-center rounded-[5px] px-[8px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border border-hairline bg-surface text-ink'
                        : 'border border-transparent text-ink-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Theme Preference */}
          <section className="flex items-center justify-between gap-[10px]">
            <span className="text-[12.5px] font-medium tracking-[-0.01em] text-ink">
              {strings.themeLabel}
            </span>
            <div
              role="radiogroup"
              aria-label={strings.themeLabel}
              className="grid grid-cols-3 rounded-[7px] border border-hairline bg-surface-secondary p-[2px]"
            >
              {themeOptions.map(({ value, label, Icon }) => {
                const active = settings.theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => void updateSetting('theme', value)}
                    className={`flex h-[24px] items-center justify-center gap-[4px] rounded-[5px] px-[8px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border border-hairline bg-surface text-ink'
                        : 'border border-transparent text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon size={12} strokeWidth={1.75} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* UI Language (Auto / EN / VI) */}
          <section className="flex items-center justify-between gap-[10px]">
            <span className="text-[12.5px] font-medium tracking-[-0.01em] text-ink">
              {strings.uiLanguageLabel}
            </span>
            <div
              role="radiogroup"
              aria-label={strings.uiLanguageLabel}
              className="grid grid-cols-3 rounded-[7px] border border-hairline bg-surface-secondary p-[2px]"
            >
              {uiLangOptions.map(({ value, label }) => {
                const active = settings.uiLanguage === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => void updateSetting('uiLanguage', value)}
                    className={`flex h-[24px] items-center justify-center rounded-[5px] px-[10px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border border-hairline bg-surface text-ink'
                        : 'border border-transparent text-ink-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          <div className="h-[1px] bg-hairline" />

          {/* Shortcut Hint Footer — reads real Chrome binding & opens chrome://extensions/shortcuts on click */}
          <footer className="flex items-center justify-between text-[12px] text-ink-muted">
            <span>{strings.shortcutLabel}</span>
            <button
              type="button"
              onClick={() => {
                void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
              }}
              title={strings.shortcutChangeTitle}
              className="flex items-center gap-[4px] rounded-[5px] px-[4px] py-[2px] transition-colors hover:bg-surface-hover cursor-pointer"
            >
              {snipShortcut ? (
                snipShortcut.split('+').map((key, idx, arr) => (
                  <React.Fragment key={`${key}-${idx}`}>
                    <kbd className="rounded-[4px] border border-hairline bg-surface-secondary px-[6px] py-[2px] font-mono text-[11px] font-medium text-ink">
                      {key.trim()}
                    </kbd>
                    {idx < arr.length - 1 && <span className="text-ink-subtle">+</span>}
                  </React.Fragment>
                ))
              ) : (
                <span className="text-[11.5px] font-medium text-ink-muted underline decoration-dotted">
                  {strings.shortcutNotSet}
                </span>
              )}
            </button>
          </footer>
        </main>
      ) : (
        /* Recent History Tab */
        <section className="flex flex-col">
          {history.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-[6px] px-[20px] py-[38px] text-center">
              <Clock size={18} strokeWidth={1.75} className="text-ink-subtle" />
              <p className="m-0 text-[12.5px] font-medium text-ink">
                {strings.historyEmptyTitle}
              </p>
              <p className="m-0 text-[11.5px] text-ink-muted">
                {strings.historyEmptyDesc}
              </p>
            </div>
          ) : (
            <>
              <div className="lc-scroll flex max-h-[320px] flex-col gap-[7px] overflow-y-auto px-[14px] py-[11px]">
                {history.map((item) => (
                  <article
                    key={item.id}
                    className="flex flex-col gap-[5px] rounded-[7px] border border-hairline bg-surface-secondary px-[10px] py-[8px]"
                  >
                    <div className="flex items-center justify-between gap-[6px]">
                      <div className="flex min-w-0 items-center gap-[5px]">
                        <span className="truncate rounded-[4px] border border-hairline bg-surface px-[5px] py-[0.5px] text-[10.5px] font-medium text-ink-muted">
                          {item.domain}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] uppercase text-ink-subtle">
                          {item.mode === 'image' ? 'OCR' : 'Text'}
                        </span>
                        <span className="shrink-0 text-[10.5px] text-ink-subtle">
                          · {formatRelativeTime(item.timestamp, resolvedUiLang)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopyHistory(item)}
                        title={
                          copiedId === item.id ? strings.copied : strings.copyTranslation
                        }
                        aria-label={strings.copyTranslation}
                        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <Check size={13} strokeWidth={2} className="text-success" />
                        ) : (
                          <Copy size={13} strokeWidth={1.75} />
                        )}
                      </button>
                    </div>

                    <div className="whitespace-pre-wrap break-words text-[12.5px] leading-[1.45] text-ink select-text line-clamp-4">
                      {item.translation}
                    </div>

                    {item.sourceText && (
                      <div className="truncate font-mono text-[10.5px] text-ink-muted select-text">
                        {item.sourceText}
                      </div>
                    )}
                  </article>
                ))}
              </div>

              <footer className="flex items-center justify-between border-t border-hairline px-[14px] py-[8px] text-[11px] text-ink-muted">
                <span>{strings.historyFooter}</span>
                <button
                  type="button"
                  onClick={() => void handleClearHistory()}
                  className="flex items-center gap-[4px] rounded-[5px] px-[6px] py-[2px] text-[11.5px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-danger cursor-pointer"
                >
                  <Trash2 size={12} strokeWidth={1.75} />
                  <span>{strings.historyClearAll}</span>
                </button>
              </footer>
            </>
          )}
        </section>
      )}
    </div>
  );
};
