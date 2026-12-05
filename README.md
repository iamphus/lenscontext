# LensContext

Production-grade Chrome Extension (Manifest V3) for context-aware text translation and lossless Retina region OCR — designed for **zero-setup end-user experience** via a lightweight Cloudflare Worker proxy (with optional BYOK override and instant zero-key fallback for text).

## Architecture
1. **End-User Zero-Setup (Cloudflare Worker Proxy in `worker/`):** Keeps `GEMINI_API_KEY` securely on Cloudflare's edge with per-IP rate limiting so users never have to configure an API key.
2. **Instant Text Fallback:** Even before a Worker URL is set, highlighting text works out-of-the-box via Quick Translate.
3. **Optional BYOK Override:** Power users can optionally paste their own Gemini API Key inside the collapsed **Nâng cao** drawer in the Popup.

## 1. Deploy the Cloudflare Worker (Free Tier — 100k req/day)

```bash
cd worker
npm install
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

Copy the deployed `https://lenscontext-proxy.<your-subdomain>.workers.dev` URL.

## 2. Build the Extension with Zero-Setup Proxy

Create `.env` from `.env.example`:
```env
VITE_PROXY_URL=https://lenscontext-proxy.<your-subdomain>.workers.dev
```

Then verify and build:
```bash
npm install
npm run verify   # runs tsc --noEmit, vitest run, and builds dist/
```

## 3. Load into Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `dist/`.
3. Highlight any text (choose `Nút nổi` or `Dịch ngay` in the Popup) or press `Alt + X` to snip & translate any region.
