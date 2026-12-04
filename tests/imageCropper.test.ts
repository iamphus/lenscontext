import { describe, expect, it } from 'vitest';
import {
  computeCropGeometry,
  SMALL_TEXT_UPSCALE_FACTOR,
  SMALL_TEXT_UPSCALE_THRESHOLD_PX,
} from '../src/lib/imageCropper';

describe('imageCropper.computeCropGeometry', () => {
  it('scales coordinates accurately by devicePixelRatio (Retina 2x)', () => {
    const geo = computeCropGeometry(
      { x: 100, y: 200, width: 300, height: 120 },
      2880,
      1800,
      2,
    );

    expect(geo).toEqual({
      srcX: 200,
      srcY: 400,
      srcWidth: 600,
      srcHeight: 240,
      destWidth: 600,
      destHeight: 240,
      upscaled: false,
    });
  });

  it('handles Windows 125% / 150% DPI scaling cleanly', () => {
    const geo = computeCropGeometry(
      { x: 80, y: 100, width: 200, height: 100 },
      2400,
      1350,
      1.25,
    );

    expect(geo.srcX).toBe(100);
    expect(geo.srcY).toBe(125);
    expect(geo.srcWidth).toBe(250);
    expect(geo.srcHeight).toBe(125);
    expect(geo.upscaled).toBe(false);
  });

  it('upscales 2x when cropped height is less than 80px', () => {
    const geo = computeCropGeometry(
      { x: 20, y: 30, width: 180, height: 32 },
      1920,
      1080,
      1,
    );

    expect(geo.srcHeight).toBeLessThan(SMALL_TEXT_UPSCALE_THRESHOLD_PX);
    expect(geo.upscaled).toBe(true);
    expect(geo.destWidth).toBe(180 * SMALL_TEXT_UPSCALE_FACTOR);
    expect(geo.destHeight).toBe(32 * SMALL_TEXT_UPSCALE_FACTOR);
  });

  it('does not upscale when cropped height is exactly 80px', () => {
    const geo = computeCropGeometry(
      { x: 10, y: 10, width: 200, height: 80 },
      1920,
      1080,
      1,
    );

    expect(geo.upscaled).toBe(false);
    expect(geo.destWidth).toBe(200);
    expect(geo.destHeight).toBe(80);
  });

  it('clamps coordinates safely inside captured image bounds', () => {
    const geo = computeCropGeometry(
      { x: 950, y: 550, width: 300, height: 200 },
      2000,
      1200,
      2,
    );

    expect(geo.srcX).toBe(1900);
    expect(geo.srcY).toBe(1100);
    expect(geo.srcWidth).toBe(100);
    expect(geo.srcHeight).toBe(100);
  });
});
