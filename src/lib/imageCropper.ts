import type { SelectionRect } from '../types';

export const SMALL_TEXT_UPSCALE_THRESHOLD_PX = 80;
export const SMALL_TEXT_UPSCALE_FACTOR = 2;
export const MAX_SNIP_DIMENSION_PX = 1024;

export interface CropGeometry {
  srcX: number;
  srcY: number;
  srcWidth: number;
  srcHeight: number;
  destWidth: number;
  destHeight: number;
  upscaled: boolean;
}

/**
 * Pure Retina/DPI-aware crop calculation:
 * - Multiplies CSS selection coordinates by devicePixelRatio (or exact captured-image-to-viewport scale).
 * - Clamps cleanly inside the captured bitmap boundaries.
 * - Upscales 2x whenever cropped height is below 80px to maximize OCR accuracy on small text.
 */
export function computeCropGeometry(
  rect: SelectionRect,
  imageWidth: number,
  imageHeight: number,
  devicePixelRatio: number,
): CropGeometry {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;

  const rawX = Math.round(rect.x * dpr);
  const rawY = Math.round(rect.y * dpr);
  const rawW = Math.round(rect.width * dpr);
  const rawH = Math.round(rect.height * dpr);

  const srcX = Math.max(0, Math.min(rawX, Math.max(0, imageWidth - 1)));
  const srcY = Math.max(0, Math.min(rawY, Math.max(0, imageHeight - 1)));
  const srcWidth = Math.max(1, Math.min(rawW, imageWidth - srcX));
  const srcHeight = Math.max(1, Math.min(rawH, imageHeight - srcY));

  const upscaled = srcHeight < SMALL_TEXT_UPSCALE_THRESHOLD_PX;
  let destWidth = upscaled ? srcWidth * SMALL_TEXT_UPSCALE_FACTOR : srcWidth;
  let destHeight = upscaled ? srcHeight * SMALL_TEXT_UPSCALE_FACTOR : srcHeight;

  // Cap overly huge 4K/Retina captures so Vision OCR uploads quickly without hurting legibility
  const maxDim = Math.max(destWidth, destHeight);
  if (maxDim > MAX_SNIP_DIMENSION_PX) {
    const ratio = MAX_SNIP_DIMENSION_PX / maxDim;
    destWidth = Math.max(1, Math.round(destWidth * ratio));
    destHeight = Math.max(1, Math.round(destHeight * ratio));
  }

  return {
    srcX,
    srcY,
    srcWidth,
    srcHeight,
    destWidth,
    destHeight,
    upscaled,
  };
}

export interface CroppedImageOutput {
  base64: string;
  dataUrl: string;
  width: number;
  height: number;
  upscaled: boolean;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode captured screenshot.'));
    img.src = dataUrl;
  });
}

/**
 * Losslessly crops a viewport screenshot PNG on an offscreen canvas using
 * Retina-aware coordinates and 2x high-quality upscaling for regions < 80px tall.
 */
export async function cropCapturedImage(
  capturedDataUrl: string,
  rect: SelectionRect,
  devicePixelRatio = window.devicePixelRatio || 1,
): Promise<CroppedImageOutput> {
  const img = await loadImage(capturedDataUrl);
  const geometry = computeCropGeometry(rect, img.naturalWidth, img.naturalHeight, devicePixelRatio);

  const canvas = document.createElement('canvas');
  canvas.width = geometry.destWidth;
  canvas.height = geometry.destHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  if (geometry.upscaled) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  } else {
    ctx.imageSmoothingEnabled = false;
  }

  ctx.drawImage(
    img,
    geometry.srcX,
    geometry.srcY,
    geometry.srcWidth,
    geometry.srcHeight,
    0,
    0,
    geometry.destWidth,
    geometry.destHeight,
  );

  // Always export lossless image/png — never JPEG
  const dataUrl = canvas.toDataURL('image/png');
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;

  return {
    base64,
    dataUrl,
    width: geometry.destWidth,
    height: geometry.destHeight,
    upscaled: geometry.upscaled,
  };
}
