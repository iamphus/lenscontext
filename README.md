# LensContext

**High-accuracy, context-aware Chrome Extension (Manifest V3) for webpage text translation and lossless Retina region OCR.**

Built with TypeScript, React 19, Tailwind CSS (isolated inside Shadow DOM), and a lightweight Cloudflare Workers edge proxy powered by Gemini.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-111113?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-111113?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Proxy-Cloudflare%20Workers-111113?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-111113?style=flat-square)

<p align="center">
  <img src="./docs/demo.gif" alt="LensContext Demo — Context Highlight Translation and Region Snip OCR" width="900" />
</p>

---

## Why LensContext?

Most browser translators either translate selected words out of context (mangling technical jargon, idioms, and pronouns) or fail completely on images, manga, PDFs, charts, and paused videos.

**LensContext** solves both in a minimal, zero-clutter monochrome interface:

1. **Context Highlight Translation**
   - Extracts `document.title` + ~600 characters of surrounding parent paragraph text alongside your selection so idioms, pronouns, and domain terms (software engineering, finance, manga, legal, medical) are translated accurately.
   - **Hybrid 2-stage speed:** shows an instant preview in `~0.3s`, then seamlessly refines into a domain-aware Gemini translation (`~0.9–2.0s`), backed by an in-memory LRU cache (`0ms` on repeat lookups).
   - Ignores `<input>`, `<textarea>`, and `contenteditable` fields so it never gets in the way while typing.

2. **Lossless Region Snip & OCR (`Alt + X`)**
   - Full-viewport crosshair overlay with a crisp 4-panel cutout (keeps the selected region 100% un-dimmed) and live pixel dimensions (`W × H`).
   - **Retina / Windows DPI-aware cropping:** multiplies CSS coordinates by `window.devicePixelRatio` on an offscreen `<canvas>` and exports strictly lossless `image/png`.
   - **Small-text 2x upscaling:** regions shorter than `80px` are automatically upscaled `2x` with `imageSmoothingQuality = 'high'` before OCR.
   - Includes a collapsible **"Xem chữ gốc"** (Inspect OCR source text) toggle and a 1-click **Snip Again** button for reading manga, slides, or PDFs continuously.

3. **Daily-Driver Convenience**
   - **2-Tier Model Strategy:** Fast `gemini-3.1-flash-lite` (`thinkingLevel: MINIMAL`) by default + on-demand **Pro** deep translation (`gemini-3.5-flash-lite`, `thinkingLevel: MEDIUM`) inside the popover.
   - **Draggable, Pin-able Popover:** Smart viewport clamping, `Pin` to keep open while scrolling, inline target-language switcher, 1-click Copy, and native Web Speech API **TTS playback**.
   - **Right-Click Context Menus:** Translate selection or trigger Region Snip right from Chrome's context menu.
   - **Per-Site Exclusion & Local History:** One-click "Disable on this site" toggle + local 20-item recent translation history stored strictly in `chrome.storage.local`.
   - **True Style Isolation:** All injected UI renders inside an open Shadow DOM (`<lenscontext-root>`) with `rem`→`px` PostCSS conversion so host website CSS never breaks the layout.

---

## Architecture

```text
Webpage (Content Script / Shadow DOM)
  ├── Text Highlight ──► contextExtractor (~600 chars + pageTitle)
  └── Region Snip    ──► chrome.tabs.captureVisibleTab (PNG) ─► Retina Canvas Crop (2x if h < 80px)
                                          │
                                          ▼
                       Background Service Worker (LRU Cache + Context Menus)
                         ├── Instant Preview (~0.3s) ──► Quick Translate (Text Mode)
                         └── Context AI & OCR        ──► Cloudflare Worker Proxy (Singapore placement)
                                                           ├── Origin Guard (chrome-extension://)
                                                           ├── X-LensContext-Token auth
                                                           ├── 3-Tier Rate Limits (min / hour / day)
                                                           └── Gemini API (Secrets stored server-side)
```

---

## Quick Start (Self-Host in 3 Minutes)

You can run LensContext with your own free **Cloudflare Workers** + **Google AI Studio (Gemini)** account so end users need **zero setup**.

### Prerequisites
- Node.js `>= 20`
- A free [Google AI Studio API Key](https://aistudio.google.com/apikey)
- A free [Cloudflare account](https://dash.cloudflare.com/) (Workers Free Plan includes 100,000 requests/day)

### 1. Clone & Install
```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
npm install
```

### 2. Deploy the Cloudflare Worker Proxy
```bash
cd worker
npm install
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
```

*(Recommended)* Protect your Worker from unauthorized callers with a random client token:
```bash
# Generate a random token and upload it as a Cloudflare secret
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
npx wrangler secret put CLIENT_TOKEN
```

Deploy the Worker (configured with `gcp:asia-southeast1` placement to avoid unsupported-region edge routing):
```bash
npx wrangler deploy
```

Copy your deployed Worker URL, e.g. `https://lenscontext-proxy.<your-subdomain>.workers.dev`.

### 3. Configure `.env` & Build the Extension
Return to the repository root, copy `.env.example` to `.env`, and fill in your Worker URL (and optional token):

```bash
cd ..
cp .env.example .env
```

```env
VITE_PROXY_URL=https://lenscontext-proxy.<your-subdomain>.workers.dev
VITE_PROXY_TOKEN=your_generated_client_token
```

Run typecheck, unit tests, and build:
```bash
npm run verify
```

Or build + create a Chrome Web Store-ready `.zip` archive in `release/`:
```bash
npm run zip
```

### 4. Load into Google Chrome
1. Open `chrome://extensions` and enable **Developer mode** (top-right).
2. Click **Load unpacked** and select the generated `dist/` folder.
3. Pin **LensContext** to your Chrome toolbar.

---

## Usage & Shortcuts

| Action | How to Trigger |
| :--- | :--- |
| **Translate Highlighted Text** | Highlight any text → click **Dịch** *(or switch to **Dịch ngay** in the Popup for instant highlight translation)* |
| **Right-Click Translate** | Select text → Right-click → **Dịch với LensContext** |
| **Region Snip & OCR** | Press `Alt + X`, click **Chụp dịch** in the Popup, or Right-click → **Chụp vùng ảnh dịch** |
| **Snip Next Region** | Click the Crop icon in the Popover header (Snip Mode) |
| **Deep Translation (Pro)** | Click **Pro** in the Popover header to re-run with deeper reasoning |
| **Cancel / Close** | Press `Esc` |

> Tip: You can customize the `Alt + X` shortcut anytime at `chrome://extensions/shortcuts`.

---

## Security & Privacy Model

- **Zero secrets in the repo:** `.env`, `dist/`, `release/`, and `.wrangler/` are gitignored. `GEMINI_API_KEY` and `CLIENT_TOKEN` live exclusively in Cloudflare Secrets.
- **Abuse protection on Worker:** Enforces `chrome-extension://` Origin checks, constant-time `X-LensContext-Token` verification, payload size caps (`3 MB` PNG / `2,000` chars text), and 3-tier rate limiting (`15 req/min`, `120 req/hour`, `1,500 req/day`).
- **Stateless proxy:** Request payloads and images are forwarded directly to Gemini and never persisted to any database.
- **Built-in Privacy Policy endpoint:** The Worker serves a Chrome Web Store-ready Privacy Policy page at `GET /privacy`.

---

## Project Structure

```text
├── manifest.json              # Chrome Extension Manifest V3 source
├── scripts/
│   ├── build.ts               # Multi-entry Vite build (popup, SW, Shadow DOM IIFE)
│   ├── zip.ts                 # Release .zip packager for Chrome Web Store
│   └── generate-icons.mjs     # Procedural monochrome icon generator (16–128px)
├── src/
│   ├── background/            # MV3 Service Worker (capture, menus, LRU cache, routing)
│   ├── content/               # Shadow DOM root, HighlightTrigger, SnipOverlay, TranslationPopover
│   ├── popup/                 # Single-screen Settings + Recent History UI
│   ├── lib/                   # contextExtractor, imageCropper, gemini, proxy, tts, storage, history
│   └── types/                 # Shared strict TypeScript contracts
├── tests/                     # Vitest unit tests (23 tests across 6 suites)
└── worker/                    # Cloudflare Worker proxy (wrangler.toml + src/index.ts)
```

---

## Scripts

```bash
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm run test        # Run Vitest unit tests (23 tests)
npm run build       # Build dist/ ready for Load Unpacked
npm run verify      # typecheck + test + build
npm run zip         # verify + package release/lenscontext-v<version>.zip
```

---

## License

MIT
