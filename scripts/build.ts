import { build, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const distDir = resolve(rootDir, 'dist');

async function buildExtension() {
  const env = loadEnv('production', rootDir, 'VITE_');
  const proxyUrl = (env.VITE_PROXY_URL || '').trim();
  const proxyToken = (env.VITE_PROXY_TOKEN || '').trim();

  const sharedDefines = {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __LC_PROXY_URL__: JSON.stringify(proxyUrl),
    __LC_PROXY_TOKEN__: JSON.stringify(proxyToken),
  };

  console.log('[LensContext] Cleaning dist/...');
  if (existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });

  // 1. Build Popup (HTML + React + Tailwind)
  console.log('[LensContext] Building popup...');
  await build({
    configFile: false,
    root: resolve(rootDir, 'src/popup'),
    base: './',
    plugins: [react()],
    css: {
      postcss: resolve(rootDir, 'postcss.config.js'),
    },
    resolve: {
      alias: { '@': resolve(rootDir, 'src') },
    },
    define: sharedDefines,
    build: {
      outDir: resolve(distDir, 'popup'),
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: resolve(rootDir, 'src/popup/index.html'),
      },
    },
  });

  // 1b. Build PDF / Restricted-Tab Fallback Snip Page
  console.log('[LensContext] Building fallback snip page...');
  await build({
    configFile: false,
    root: resolve(rootDir, 'src/snip'),
    base: './',
    plugins: [react()],
    css: {
      postcss: resolve(rootDir, 'postcss.config.js'),
    },
    resolve: {
      alias: { '@': resolve(rootDir, 'src') },
    },
    define: sharedDefines,
    build: {
      outDir: resolve(distDir, 'snip'),
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: resolve(rootDir, 'src/snip/index.html'),
      },
    },
  });

  // 2. Build Background Service Worker (single self-contained ES module)
  console.log('[LensContext] Building background service worker...');
  await build({
    configFile: false,
    root: rootDir,
    resolve: {
      alias: { '@': resolve(rootDir, 'src') },
    },
    define: sharedDefines,
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: resolve(rootDir, 'src/background/index.ts'),
        name: 'LensContextBackground',
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 3. Build Content Script (single self-contained IIFE with inline Shadow DOM CSS)
  console.log('[LensContext] Building content script (Shadow DOM IIFE)...');
  await build({
    configFile: false,
    root: rootDir,
    plugins: [react()],
    css: {
      postcss: resolve(rootDir, 'postcss.config.js'),
    },
    resolve: {
      alias: { '@': resolve(rootDir, 'src') },
    },
    define: sharedDefines,
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: resolve(rootDir, 'src/content/index.tsx'),
        name: 'LensContextContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 4. Write production manifest.json (strict minimal host_permissions for Chrome Web Store) and copy icons
  console.log('[LensContext] Writing production manifest.json and copying icons...');
  const manifestRaw = readFileSync(resolve(rootDir, 'manifest.json'), 'utf-8');
  const manifest = JSON.parse(manifestRaw) as {
    host_permissions?: string[];
  };
  const perms = new Set<string>(manifest.host_permissions ?? []);
  if (proxyUrl) {
    try {
      const origin = new URL(proxyUrl).origin;
      perms.add(`${origin}/*`);
    } catch {
      console.warn('[LensContext] Warning: invalid VITE_PROXY_URL:', proxyUrl);
    }
  }
  manifest.host_permissions = Array.from(perms);
  writeFileSync(resolve(distDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  const iconsSrc = resolve(rootDir, 'public/icons');
  if (existsSync(iconsSrc)) {
    cpSync(iconsSrc, resolve(distDir, 'icons'), { recursive: true });
  }

  console.log(
    `[LensContext] Build complete -> dist/ (Proxy: ${proxyUrl ? proxyUrl : 'not set -> Quick Translate fallback + optional BYOK'})`,
  );
}

buildExtension().catch((err) => {
  console.error('[LensContext] Build failed:', err);
  process.exit(1);
});
