export type UiLanguage = 'auto' | 'en' | 'vi';
export type ResolvedUiLanguage = 'en' | 'vi';

export interface UiStrings {
  // Brand & status
  statusReady: string;
  snipButton: string;
  tabSettings: string;
  tabHistory: string;

  // Popup settings
  disableOnSiteTitle: string;
  targetLanguageLabel: string;
  highlightModeLabel: string;
  highlightButton: string;
  highlightInstant: string;
  highlightOff: string;
  themeLabel: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  uiLanguageLabel: string;
  uiLangAuto: string;
  shortcutLabel: string;
  shortcutChangeTitle: string;
  shortcutNotSet: string;

  // Popup history
  historyEmptyTitle: string;
  historyEmptyDesc: string;
  historyFooter: string;
  historyClearAll: string;
  copyTranslation: string;
  copied: string;

  // Highlight trigger
  triggerLabel: string;
  triggerTitle: string;

  // Snip overlay
  snipHintDrag: string;
  snipHintCancel: string;

  // Popover header & body
  loadingPro: string;
  loadingImage: string;
  loadingText: string;
  refiningBadge: string;
  snipAgainTitle: string;
  proTitle: string;
  speakTranslation: string;
  stopSpeaking: string;
  pinPopover: string;
  unpinPopover: string;
  closeEsc: string;
  retry: string;
  translateToPrefix: string;
  changeTargetLangAria: string;
  viewSourceText: string;
  speakSource: string;
  stopSpeakingSource: string;

  // Context menus
  menuTranslateSelection: string;
  menuSnipRegion: string;

  // Errors
  errNoResponse: string;
  errReloadPage: string;
  errCaptureFailed: string;
  errCaptureNoPermission: string;
  errImageProcess: string;
  errRestrictedPage: string;
  errNoActiveTab: string;
  errStartFailed: string;
  errSnipStartFailed: string;
  errImageServiceUnavailable: string;
  errFileUrlAccess: string;
}

const VI_STRINGS: UiStrings = {
  statusReady: 'Sẵn sàng dịch',
  snipButton: 'Chụp dịch',
  tabSettings: 'Cài đặt',
  tabHistory: 'Gần đây',

  disableOnSiteTitle: 'Tắt tự động trên trang này',
  targetLanguageLabel: 'Ngôn ngữ đích',
  highlightModeLabel: 'Khi bôi đen',
  highlightButton: 'Nút nổi',
  highlightInstant: 'Dịch ngay',
  highlightOff: 'Tắt',
  themeLabel: 'Giao diện',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
  uiLanguageLabel: 'Ngôn ngữ UI',
  uiLangAuto: 'Auto',
  shortcutLabel: 'Phím tắt chụp vùng ảnh',
  shortcutChangeTitle: 'Bấm để đổi phím tắt trong Chrome',
  shortcutNotSet: 'Chưa gán',

  historyEmptyTitle: 'Chưa có bản dịch gần đây',
  historyEmptyDesc:
    'Các đoạn văn bản hoặc vùng ảnh bạn dịch sẽ tự lưu tại đây để dễ sao chép lại.',
  historyFooter: 'Lưu cục bộ (tối đa 20 mục)',
  historyClearAll: 'Xóa tất cả',
  copyTranslation: 'Sao chép bản dịch',
  copied: 'Đã sao chép',

  triggerLabel: 'Dịch',
  triggerTitle: 'Dịch với LensContext',

  snipHintDrag: 'Kéo chọn vùng cần dịch',
  snipHintCancel: 'hủy',

  loadingPro: 'Đang dịch sâu hơn (Pro)…',
  loadingImage: 'Đang đọc và dịch vùng ảnh…',
  loadingText: 'Đang dịch theo ngữ cảnh…',
  refiningBadge: 'Tinh chỉnh…',
  snipAgainTitle: 'Chụp tiếp vùng khác (Alt+X)',
  proTitle: 'Dịch sâu hơn (Pro) cho văn bản phức tạp',
  speakTranslation: 'Nghe phát âm bản dịch',
  stopSpeaking: 'Dừng đọc',
  pinPopover: 'Ghim khung dịch trên màn hình',
  unpinPopover: 'Bỏ ghim khung dịch',
  closeEsc: 'Đóng (Esc)',
  retry: 'Thử lại',
  translateToPrefix: 'Sang',
  changeTargetLangAria: 'Đổi ngôn ngữ đích',
  viewSourceText: 'Xem chữ gốc',
  speakSource: 'Nghe chữ gốc',
  stopSpeakingSource: 'Dừng đọc chữ gốc',

  menuTranslateSelection: 'Dịch với LensContext',
  menuSnipRegion: 'Chụp vùng ảnh dịch (Alt+X)',

  errNoResponse: 'Không nhận được phản hồi từ tiện ích. Vui lòng thử lại.',
  errReloadPage: 'Tiện ích vừa được cập nhật. Hãy tải lại trang (F5) và thử lại.',
  errCaptureFailed: 'Không thể chụp màn hình tab hiện tại.',
  errCaptureNoPermission: 'Không có quyền chụp tab hiện tại. Hãy thử nhấn Alt + X.',
  errImageProcess: 'Không thể xử lý ảnh vùng chọn. Vui lòng thử lại.',
  errRestrictedPage: 'Chrome không cho phép chạy tiện ích trên trang hệ thống này.',
  errNoActiveTab: 'Không tìm thấy tab đang hoạt động.',
  errStartFailed: 'Không thể khởi chạy trên trang này. Hãy thử tải lại trang.',
  errSnipStartFailed: 'Không thể kích hoạt chụp vùng trên tab hiện tại.',
  errImageServiceUnavailable: 'Dịch vụ nhận diện ảnh tạm thời gián đoạn. Vui lòng thử lại.',
  errFileUrlAccess:
    'Để dịch file PDF trên máy, hãy bật "Cho phép truy cập vào URL tệp" (Allow access to file URLs) trong chrome://extensions.',
};

const EN_STRINGS: UiStrings = {
  statusReady: 'Ready to translate',
  snipButton: 'Snip OCR',
  tabSettings: 'Settings',
  tabHistory: 'Recent',

  disableOnSiteTitle: 'Disable auto-translate here',
  targetLanguageLabel: 'Target language',
  highlightModeLabel: 'On highlight',
  highlightButton: 'Button',
  highlightInstant: 'Instant',
  highlightOff: 'Off',
  themeLabel: 'Appearance',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
  uiLanguageLabel: 'Interface',
  uiLangAuto: 'Auto',
  shortcutLabel: 'Region Snip shortcut',
  shortcutChangeTitle: 'Click to customize shortcut in Chrome',
  shortcutNotSet: 'Not set',

  historyEmptyTitle: 'No recent translations',
  historyEmptyDesc:
    'Your highlighted and snipped translations are saved locally here for quick copying.',
  historyFooter: 'Stored locally (up to 20 items)',
  historyClearAll: 'Clear all',
  copyTranslation: 'Copy translation',
  copied: 'Copied',

  triggerLabel: 'Translate',
  triggerTitle: 'Translate with LensContext',

  snipHintDrag: 'Drag to select region',
  snipHintCancel: 'cancel',

  loadingPro: 'Running deep translation (Pro)…',
  loadingImage: 'Reading & translating region…',
  loadingText: 'Translating in context…',
  refiningBadge: 'Refining…',
  snipAgainTitle: 'Snip another region (Alt+X)',
  proTitle: 'Deep translation (Pro) for complex text',
  speakTranslation: 'Listen to translation',
  stopSpeaking: 'Stop playback',
  pinPopover: 'Pin popover on screen',
  unpinPopover: 'Unpin popover',
  closeEsc: 'Close (Esc)',
  retry: 'Retry',
  translateToPrefix: 'To',
  changeTargetLangAria: 'Change target language',
  viewSourceText: 'Inspect source',
  speakSource: 'Listen to source text',
  stopSpeakingSource: 'Stop playback',

  menuTranslateSelection: 'Translate with LensContext',
  menuSnipRegion: 'Snip & Translate Region (Alt+X)',

  errNoResponse: 'No response from the extension. Please try again.',
  errReloadPage: 'Extension was updated. Refresh this tab (F5) and try again.',
  errCaptureFailed: 'Unable to capture the current tab.',
  errCaptureNoPermission: 'Missing tab capture permission. Try pressing Alt + X.',
  errImageProcess: 'Failed to process the cropped region. Please try again.',
  errRestrictedPage: 'Chrome restricts extensions on this system page.',
  errNoActiveTab: 'No active tab found.',
  errStartFailed: 'Unable to start on this page. Please refresh and try again.',
  errSnipStartFailed: 'Unable to launch Region Snip on the active tab.',
  errImageServiceUnavailable: 'Image OCR service is temporarily unavailable. Please retry.',
  errFileUrlAccess:
    'To translate local PDF files, enable "Allow access to file URLs" for LensContext in chrome://extensions.',
};

export const UI_STRINGS: Record<ResolvedUiLanguage, UiStrings> = {
  en: EN_STRINGS,
  vi: VI_STRINGS,
};

export function detectBrowserUiLanguage(locale?: string): ResolvedUiLanguage {
  let raw = locale;
  if (!raw) {
    try {
      if (typeof chrome !== 'undefined' && typeof chrome.i18n?.getUILanguage === 'function') {
        raw = chrome.i18n.getUILanguage();
      }
    } catch {
      // ignore
    }
  }
  if (!raw && typeof navigator !== 'undefined') {
    raw = navigator.language;
  }
  return (raw || '').toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

export function resolveUiLanguage(
  pref: UiLanguage,
  browserLocale?: string,
): ResolvedUiLanguage {
  if (pref === 'en') return 'en';
  if (pref === 'vi') return 'vi';
  return detectBrowserUiLanguage(browserLocale);
}

export function getDefaultTargetLanguage(browserLocale?: string): string {
  return detectBrowserUiLanguage(browserLocale) === 'vi' ? 'Tiếng Việt' : 'English';
}

export function getStrings(lang: ResolvedUiLanguage): UiStrings {
  return UI_STRINGS[lang];
}

export function formatRelativeTime(
  ts: number,
  lang: ResolvedUiLanguage,
  now = Date.now(),
): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (lang === 'vi') {
    if (diffSec < 60) return 'Vừa xong';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    return `${Math.floor(hours / 24)} ngày trước`;
  }
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
