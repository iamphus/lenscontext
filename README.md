<div align="center">

<img src="./public/icons/icon128.png" alt="LensContext Logo" width="76" height="76" />

# LensContext

**Context-aware text translation & lossless Retina region OCR for Chrome.**

<p>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Manifest V3" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Gemini-3.x_Flash-1A73E8?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini API" />
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" />
</p>

<p>
  <a href="#-features">Features</a> •
  <a href="#%EF%B8%8F-architecture">Architecture</a> •
  <a href="#-quick-start-self-host-in-3-minutes">Quick Start</a> •
  <a href="#%EF%B8%8F-usage--shortcuts">Shortcuts</a> •
  <a href="#-security--privacy">Security</a>
</p>

<br />

<img src="./docs/demo.gif" alt="LensContext Demo — Context Highlight Translation and Region Snip OCR" width="900" />

</div>

---

## ✨ Features

> [!TIP]
> **Built for real-world reading:** LensContext automatically switches between **English** and **Vietnamese** UI based on your browser locale (with an instant `Auto / EN / VI` toggle in the Popup).

| Capability | What Makes It Different |
| :--- | :--- |
| 🎯 **Context Highlight Translation** | Sends `document.title` + ~600 characters of surrounding paragraph context so idioms, pronouns, and domain jargon (engineering, finance, legal, manga) translate naturally. |
| ⚡ **Hybrid 0.3s Speed** | Displays an instant preview in `~0.3s`, then smoothly upgrades to a domain-aware Gemini translation (`~0.9–2.0s`), with `0ms` LRU cache on repeat lookups. |
| 🖼️ **Lossless Retina Region OCR (`Alt + X`)** | 4-panel cutout crosshair overlay, `window.devicePixelRatio`-scaled `<canvas>` PNG cropping, and automatic **2× high-quality upscaling** for small text (`< 80px`). |
| 🧠 **2-Tier Model Strategy** | Fast `gemini-3.1-flash-lite` (`MINIMAL` thinking) by default + one-click **Pro** (`gemini-3.5-flash-lite`, `MEDIUM` thinking) inside the popover for complex text. |
| 📌 **Daily-Driver Popover** | Draggable & viewport-clamped, **Pin** to keep open while scrolling, inline target-language switcher, **Inspect source** OCR check, **Snip Again**, 1-click Copy, and native **TTS playback**. |
| 🛡️ **Zero-Leak Shadow DOM UI** | Isolated inside `<lenscontext-root>` with `rem`→`px` PostCSS conversion, auto Light/Dark sync, per-site exclusion toggle, right-click context menus, and 20-item local history. |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Web["Webpage (Shadow DOM)"]
        HL["Text Highlight\n(~600ch + pageTitle)"]
        SNIP["Region Snip (Alt+X)\nRetina PNG + 2x <80px"]
        POP["Draggable Popover\nPin · TTS · Pro · OCR"]
    end

    subgraph SW["MV3 Service Worker"]
        CACHE["LRU Cache (0ms)"]
        QUICK["Instant Preview (~0.3s)"]
    end

    subgraph Edge["Cloudflare Worker (Singapore)"]
        GUARD["Origin Guard + Token\n3-Tier Rate Limits"]
        GEMINI["Gemini 3.x API\n(Server Secret)"]
    end

    HL --> CACHE
    SNIP --> CACHE
    CACHE -->|Text Preview| QUICK --> POP
    CACHE -->|Context AI & OCR| GUARD --> GEMINI --> POP

    style Web fill:#f8fafc,stroke:#94a3b8,color:#0f172a
    style SW fill:#eff6ff,stroke:#3b82f6,color:#1e3a8a
    style Edge fill:#fff7ed,stroke:#f97316,color:#7c2d12
    style GEMINI fill:#ecfdf5,stroke:#10b981,color:#065f46
```

---

## 🚀 Quick Start (Self-Host in 3 Minutes)

Run LensContext on your own free **Cloudflare Workers** + **Google AI Studio** account so end users get a **100% zero-setup** experience.

### Prerequisites
- **Node.js `>= 20`**
- Free [Google AI Studio API Key](https://aistudio.google.com/apikey)
- Free [Cloudflare Account](https://dash.cloudflare.com/) *(100,000 free Worker requests/day)*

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

> [!IMPORTANT]
> **Protect your quota:** Always set a random `CLIENT_TOKEN` secret so unauthorized scripts cannot call your Worker endpoint directly.

```bash
# Generate a random 32-char token & upload to Cloudflare Secrets
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
npx wrangler secret put CLIENT_TOKEN

# Deploy Worker (pinned to Singapore gcp:asia-southeast1 for low latency & full Gemini availability)
npx wrangler deploy
```

### 3. Configure `.env` & Build
```bash
cd ..
cp .env.example .env
```

Edit `.env` with your deployed Worker URL and token:
```env
VITE_PROXY_URL=https://lenscontext-proxy.<your-subdomain>.workers.dev
VITE_PROXY_TOKEN=your_generated_client_token
```

Verify and build:
```bash
npm run verify   # TypeScript check + 24 Vitest unit tests + production build -> dist/
npm run zip      # Also packages release/lenscontext-v1.0.0.zip for Chrome Web Store
```

### 4. Load into Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** → select the `dist/` folder.
3. Pin **LensContext** to your toolbar and start translating.

---

## ⌨️ Usage & Shortcuts

| Action | Trigger |
| :--- | :--- |
| **Translate Highlighted Text** | Highlight text → click **Translate** *(or switch to **Instant** in Popup)* |
| **Right-Click Menu** | Select text → Right-click → **Translate with LensContext** |
| **Region Snip & OCR** | Press `Alt + X`, click **Snip OCR** in Popup, or Right-click → **Snip & Translate Region** |
| **Snip Next Region** | Click the Crop icon on the Popover header |
| **Deep Translation (Pro)** | Click **Pro** on the Popover header |
| **Close / Cancel** | Press `Esc` |

> [!NOTE]
> Customize the global shortcut anytime at `chrome://extensions/shortcuts`.

---

## 🔒 Security & Privacy

- **Zero secrets in Git:** `.env`, `dist/`, `release/`, and `.wrangler/` are strictly gitignored. API keys and client tokens live only in Cloudflare Encrypted Secrets.
- **Defense-in-depth Worker proxy:** Enforces `chrome-extension://` Origin checks (`403`), constant-time `X-LensContext-Token` verification (`401`), payload caps (`3 MB` PNG / `2,000` chars), and 3-tier rate limits (`15/min`, `120/hr`, `1,500/day`).
- **Stateless & Private:** Translations are never stored on any remote server. Preferences and recent history (up to 20 items) stay strictly in `chrome.storage.local`.
- **Built-in Privacy Policy:** Served automatically at `GET /privacy` for Chrome Web Store submission.

---

<details>
<summary><strong>📁 Project Structure & NPM Scripts</strong></summary>

```text
├── manifest.json              # Chrome Extension Manifest V3 source
├── docs/demo.gif              # Animated feature demo (845 KiB)
├── scripts/
│   ├── build.ts               # Multi-entry Vite build (Popup, SW, Shadow DOM IIFE)
│   ├── zip.ts                 # Chrome Web Store .zip packager
│   └── generate-icons.mjs     # Procedural monochrome icon generator (16–128px)
├── src/
│   ├── background/            # MV3 Service Worker (capture, menus, LRU cache, routing)
│   ├── content/               # Shadow DOM root, HighlightTrigger, SnipOverlay, TranslationPopover
│   ├── popup/                 # Settings + Recent History UI (Auto EN/VI)
│   ├── lib/                   # contextExtractor, imageCropper, gemini, proxy, i18n, tts, storage, history
│   └── types/                 # Strict TypeScript contracts
├── tests/                     # Vitest unit tests (24 tests across 6 suites)
└── worker/                    # Cloudflare Worker proxy (wrangler.toml + src/index.ts)
```

```bash
npm run typecheck   # Strict TypeScript check (tsc --noEmit)
npm run test        # Run all 24 Vitest unit tests
npm run build       # Build dist/ ready for Load Unpacked
npm run verify      # typecheck + test + build
npm run zip         # verify + package release/lenscontext-v<version>.zip
```

</details>

---

## 📄 License

MIT © LensContext
