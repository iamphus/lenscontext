# LensContext — Development Timeline & Changelog

## 2026-12-07 → 2026-12-11
- **Chặn phá thẻ phân cách trong prompt:** Text bôi đen, ngữ cảnh xung quanh và tiêu đề trang chứa `</target_text>`, `</surrounding_context>` hoặc `</page_title>` được đổi dấu `<` `>` thành `‹` `›` trước khi đưa vào prompt, ở cả `src/lib/prompts.ts` lẫn Worker proxy. Markup khác (ví dụ `Array<string>`) được giữ nguyên.
- **Gom bảng mã ngôn ngữ:** `src/lib/languages.ts` là nguồn duy nhất cho mã Google Translate và mã giọng đọc TTS, kiểu dữ liệu gắn với `TARGET_LANGUAGES` nên thiếu ngôn ngữ sẽ báo lỗi typecheck. Tra cứu bỏ qua các key kế thừa như `toString`.
- **Mở rộng unit tests (28 → 49):** Thêm test cho `freeTranslate`, `prompts`, `languages` và các nhánh còn thiếu của lịch sử dịch.

## 2026-12-06 (Hôm nay)
- **Fix khu vực Gemini API (`User location is not supported`):** Cấu hình `[placement] mode = "targeted", region = "gcp:asia-southeast1"` trong `worker/wrangler.toml` để mọi request từ Việt Nam & các khu vực khác luôn thực thi tại Singapore (`remote-SIN`), tránh trạm Hong Kong (`HKG`) và hạ độ trễ xuống ~0.8–1.0s.
- **Tối giản giao diện người dùng cuối:** Ẩn mục `Nâng cao (Proxy / API Key)` khỏi Popup, hiển thị trạng thái `Sẵn sàng dịch`, thu gọn `host_permissions` trong `dist/manifest.json` chỉ còn đúng 2 domain thiết yếu.
- **Đóng gói phát hành:** Cập nhật `release/lenscontext-v1.0.0.zip` (171.4 KiB) pass 23/23 unit tests.

## 2026-12-05 (Hôm qua)
- **Shadow DOM UI & Popup chuẩn Linear/Raycast:** Hoàn thiện `<lenscontext-root>` Shadow DOM cách ly CSS (PostCSS `rem` → `px`), Popover kéo thả, khung cắt 4 mảng `SnipOverlay`, shimmer skeleton, chế độ Light/Dark đồng bộ hệ thống.
- **Zero-Setup Cloudflare Worker Proxy (`worker/`):** Triển khai `lenscontext-proxy` trên Cloudflare Workers giữ `GEMINI_API_KEY` trong Secrets, rate limit 30 req/phút/IP, bật Observability Logs & Traces.
- **Tối ưu tốc độ & độ ổn định:** Nâng cấp sang `gemini-3.1-flash-lite` (Flash, `thinkingLevel: MINIMAL`) & `gemini-3.5-flash-lite` (Pro, `thinkingLevel: MEDIUM`), thêm timeout 12s chống treo 524, thêm **Hybrid 0.3s Instant Preview → Context AI Upgrade** và **LRU Cache** trong Service Worker.
- **5 nâng cấp tiện lợi cho người dùng:** Menu chuột phải (`Dịch với LensContext` / `Chụp vùng ảnh dịch`), nút **Chụp tiếp** trên Popover, **Ghim (`Pin`)** + đổi ngôn ngữ đích trực tiếp trên Popover, nghe phát âm **TTS**, công tắc **Tắt tự động trên trang này**, và tab **Gần đây** lưu 20 bản dịch cục bộ.
- **Chuẩn bị phát hành Chrome Web Store:** Thêm trang Privacy Policy tại `/privacy` và script `npm run zip` đóng gói bản release.

## 2026-12-04 (Hôm kia)
- **Khởi tạo kiến trúc Chrome Extension MV3:** Thiết lập TypeScript strict, React 19, Tailwind CSS, pipeline build đa entry (`scripts/build.ts`), và bộ icon đơn sắc (`16/32/48/128px`).
- **Xây dựng Accuracy Engine cốt lõi:**
  - `contextExtractor.ts`: trích xuất `document.title` + đoạn ngữ cảnh ~600 ký tự quanh vùng bôi đen, bỏ qua `<input>`/`<textarea>`/`contenteditable`.
  - `imageCropper.ts`: crop lossless `image/png` theo `window.devicePixelRatio`, tự động upscale `2x` (`imageSmoothingQuality = 'high'`) cho vùng chữ nhỏ `< 80px`.
  - `gemini.ts` & `prompts.ts`: thiết lập structured JSON output (`detected_text`, `domain`, `translation`, `note`) với `temperature: 0.1` và bộ unit tests ban đầu.
