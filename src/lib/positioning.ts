import type { SelectionRect } from '../types';

export interface Point {
  x: number;
  y: number;
}

export interface Dimensions {
  width: number;
  height: number;
}

/**
 * Computes a viewport-clamped position for the floating popover anchored to a selection or snip box.
 * Automatically flips above the anchor when space below is insufficient and shifts horizontally
 * so the popover never clips off-screen.
 */
export function computePopoverPosition(
  anchor: SelectionRect,
  popover: Dimensions,
  viewport: Dimensions,
  margin = 12,
  gap = 10,
): Point {
  // Horizontal: align with left edge of anchor, then clamp within viewport margins
  const maxX = Math.max(margin, viewport.width - popover.width - margin);
  const x = Math.max(margin, Math.min(anchor.x, maxX));

  // Vertical: prefer placing below the anchor; flip above if it overflows bottom and above fits better
  const spaceBelow = viewport.height - (anchor.y + anchor.height) - margin;
  const spaceAbove = anchor.y - margin;

  let y: number;
  if (spaceBelow >= popover.height + gap) {
    y = anchor.y + anchor.height + gap;
  } else if (spaceAbove >= popover.height + gap) {
    y = anchor.y - popover.height - gap;
  } else if (spaceBelow >= spaceAbove) {
    y = viewport.height - popover.height - margin;
  } else {
    y = margin;
  }

  const maxY = Math.max(margin, viewport.height - popover.height - margin);
  y = Math.max(margin, Math.min(y, maxY));

  return {
    x: Math.round(x),
    y: Math.round(y),
  };
}

/**
 * Computes a compact viewport-clamped position for the highlight trigger button.
 */
export function computeTriggerPosition(
  anchor: SelectionRect,
  trigger: Dimensions,
  viewport: Dimensions,
  margin = 8,
  gap = 6,
): Point {
  const desiredX = anchor.x + anchor.width - trigger.width;
  const maxX = Math.max(margin, viewport.width - trigger.width - margin);
  const x = Math.max(margin, Math.min(desiredX, maxX));

  let y = anchor.y + anchor.height + gap;
  if (y + trigger.height + margin > viewport.height) {
    y = anchor.y - trigger.height - gap;
  }
  const maxY = Math.max(margin, viewport.height - trigger.height - margin);
  y = Math.max(margin, Math.min(y, maxY));

  return {
    x: Math.round(x),
    y: Math.round(y),
  };
}

export function clampPointToViewport(
  point: Point,
  size: Dimensions,
  viewport: Dimensions,
  margin = 8,
): Point {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);
  return {
    x: Math.round(Math.max(margin, Math.min(point.x, maxX))),
    y: Math.round(Math.max(margin, Math.min(point.y, maxY))),
  };
}
