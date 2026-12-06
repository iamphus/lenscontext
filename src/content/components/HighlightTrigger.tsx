import React from 'react';
import { Languages } from 'lucide-react';
import type { UiStrings } from '../../lib/i18n';
import type { Point } from '../../lib/positioning';

interface HighlightTriggerProps {
  position: Point;
  strings: UiStrings;
  onTranslate: () => void;
}

export const HighlightTrigger: React.FC<HighlightTriggerProps> = ({
  position,
  strings,
  onTranslate,
}) => {
  return (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onTranslate();
      }}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      title={strings.triggerTitle}
      aria-label={strings.triggerTitle}
      className="lc-enter fixed z-[2147483646] flex h-[30px] items-center gap-[6px] rounded-[7px] border border-hairline bg-surface px-[9px] text-[12px] font-medium tracking-[-0.01em] text-ink shadow-trigger transition-colors duration-100 hover:bg-surface-secondary active:scale-[0.98] cursor-pointer select-none"
    >
      <Languages size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
      <span>{strings.triggerLabel}</span>
    </button>
  );
};
