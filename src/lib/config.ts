// Injected at build time via .env (VITE_PROXY_URL / VITE_PROXY_TOKEN)
declare const __LC_PROXY_URL__: string | undefined;
declare const __LC_PROXY_TOKEN__: string | undefined;

export function getDefaultProxyUrl(): string {
  try {
    return (typeof __LC_PROXY_URL__ === 'string' ? __LC_PROXY_URL__ : '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getDefaultProxyToken(): string {
  try {
    return (typeof __LC_PROXY_TOKEN__ === 'string' ? __LC_PROXY_TOKEN__ : '').trim();
  } catch {
    return '';
  }
}

export function normalizeProxyUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}
