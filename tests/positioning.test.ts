import { describe, expect, it } from 'vitest';
import { clampPointToViewport, computePopoverPosition } from '../src/lib/positioning';

describe('positioning', () => {
  it('places popover below anchor when viewport space allows', () => {
    const pos = computePopoverPosition(
      { x: 120, y: 100, width: 150, height: 24 },
      { width: 360, height: 180 },
      { width: 1440, height: 900 },
    );

    expect(pos.x).toBe(120);
    expect(pos.y).toBe(134); // 100 + 24 + 10 gap
  });

  it('flips popover above anchor when near bottom edge', () => {
    const pos = computePopoverPosition(
      { x: 200, y: 780, width: 100, height: 30 },
      { width: 360, height: 200 },
      { width: 1440, height: 900 },
    );

    expect(pos.y).toBe(570); // 780 - 200 - 10 gap
  });

  it('shifts popover left so it never clips off the right viewport edge', () => {
    const pos = computePopoverPosition(
      { x: 1300, y: 100, width: 120, height: 20 },
      { width: 360, height: 180 },
      { width: 1440, height: 900 },
      12,
    );

    expect(pos.x).toBe(1440 - 360 - 12);
  });

  it('clamps dragged coordinates strictly inside viewport bounds', () => {
    const clamped = clampPointToViewport(
      { x: -50, y: 1200 },
      { width: 360, height: 200 },
      { width: 1000, height: 800 },
      8,
    );

    expect(clamped).toEqual({ x: 8, y: 592 });
  });
});
