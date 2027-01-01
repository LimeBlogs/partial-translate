import { AnimatePresence, motion } from 'motion/react';
import {
  type FocusEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../../lib/motion';

export interface PopupTooltipState {
  title: string;
  desc: string;
  rect: { left: number; top: number; bottom: number; width: number };
}

export type PopupTipBinder = (
  title: string,
  desc: string,
) => {
  onMouseEnter: (e: MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
  onFocus: (e: FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
  onMouseDown: () => void;
};

function computeTooltipCoords(
  rect: PopupTooltipState['rect'],
  tipW: number,
  tipH: number,
): { x: number; y: number; below: boolean; originX: number } {
  const margin = 12;
  const vw = window.innerWidth;
  const centerX = rect.left + rect.width / 2;
  const x = Math.round(Math.max(margin, Math.min(vw - tipW - margin, centerX - tipW / 2)));
  const below = rect.top - tipH - 10 < margin;
  const y = Math.round(below ? rect.bottom + 10 : rect.top - tipH - 10);
  const originX = Math.round(Math.max(16, Math.min(tipW - 16, centerX - x)));
  return { x, y, below, originX };
}

export function usePopupTooltip(): {
  tooltip: PopupTooltipState | null;
  bindTip: PopupTipBinder;
  hideTooltipNow: () => void;
} {
  const [tooltip, setTooltip] = useState<PopupTooltipState | null>(null);
  const tooltipOpenRef = useRef(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  tooltipOpenRef.current = tooltip !== null;

  function clearTipTimers() {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function hideTooltipNow() {
    clearTipTimers();
    setTooltip(null);
  }

  function scheduleHideTooltip() {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setTooltip(null);
    }, 90);
  }

  function showTooltip(title: string, desc: string, el: HTMLElement) {
    clearTipTimers();
    const r = el.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, bottom: r.bottom, width: r.width };
    if (tooltipOpenRef.current) {
      setTooltip({ title, desc, rect });
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setTooltip({ title, desc, rect });
    }, 180);
  }

  const bindTip: PopupTipBinder = (title, desc) => ({
    onMouseEnter: (e) => showTooltip(title, desc, e.currentTarget),
    onMouseLeave: scheduleHideTooltip,
    onFocus: (e) => showTooltip(title, desc, e.currentTarget),
    onBlur: scheduleHideTooltip,
    onMouseDown: hideTooltipNow,
  });

  useEffect(() => {
    return () => {
      clearTipTimers();
    };
  }, []);

  return { tooltip, bindTip, hideTooltipNow };
}

export function PopupTooltip({ tip }: { tip: PopupTooltipState | null }) {
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 236, h: 64 });

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return;
    const w = tipRef.current.offsetWidth;
    const h = tipRef.current.offsetHeight;
    if (w > 0 && h > 0 && (w !== size.w || h !== size.h)) {
      setSize({ w, h });
    }
  }, [tip, size.w, size.h]);

  const coords = tip ? computeTooltipCoords(tip.rect, size.w, size.h) : null;

  return (
    <AnimatePresence>
      {tip && coords && (
        <motion.div
          ref={tipRef}
          key="m3-rich-tooltip"
          role="tooltip"
          className="popup-tooltip"
          style={{
            transformOrigin: `${coords.originX}px ${coords.below ? '0%' : '100%'}`,
          }}
          initial={{
            opacity: 0,
            scale: 0.92,
            x: coords.x,
            y: coords.y + (coords.below ? -8 : 8),
          }}
          animate={{
            opacity: 1,
            scale: 1,
            x: coords.x,
            y: coords.y,
          }}
          exit={{
            opacity: 0,
            scale: 0.94,
            x: coords.x,
            y: coords.y + (coords.below ? -4 : 4),
            transition: M3_TRANSITION_EXIT,
          }}
          transition={M3_SPRING_SPATIAL}
        >
          <motion.div
            key={`${tip.title}-${tip.desc}`}
            initial={{ opacity: 0.25, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: M3_EASE_DECELERATE }}
          >
            <div className="popup-tooltip-title">
              <span className="popup-tooltip-dot" />
              <span>{tip.title}</span>
            </div>
            <div className="popup-tooltip-desc">{tip.desc}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
