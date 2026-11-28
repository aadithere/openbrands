import { useCallback, useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { modules } from '../data/modules';
import { Icon } from './Icon';

type DockProps = {
  activeModule: string | null;
  pendingApprovals: number;
  onPick: (id: string) => void;
};

/** Pointer distance (px) over which an icon reaches full magnification. */
const REACH = 84;
/** Extra scale at full magnification; must match the .dock-icon transform. */
const POP_SCALE = 0.38;
/** Widest sideways nudge a neighbour gives way by, in px. */
const MAX_NUDGE = 10;
/** Pixels of travel per wheel unit while the tray has nothing to scroll. */
const WHEEL_STEP = 0.5;

/**
 * macOS-style dock: icons magnify by proximity, neighbours step aside so a
 * popped tile never covers them, and the wheel either scrolls the tray or —
 * when everything already fits — walks the magnification across it.
 */
export function Dock({ activeModule, pendingApprovals, onPick }: DockProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  /** Where magnification is centred: the cursor, or a virtual one the wheel moves. */
  const focusX = useRef<number | null>(null);
  const nudges = useRef<number[]>([]);

  // Layout positions, so a previously applied transform is never measured back.
  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return [];
    const origin = track.getBoundingClientRect().left + track.clientLeft - track.scrollLeft;
    return items.current.map((item) => {
      if (!item) return null;
      const icon = item.firstElementChild;
      return {
        center: origin + item.offsetLeft + item.offsetWidth / 2,
        icon: icon instanceof HTMLElement ? icon.offsetWidth : 42,
      };
    });
  }, []);

  // A clipped tray would cut the popped tiles off, so scrolling is only switched
  // on when the icons genuinely overflow. Re-checked on every interaction: it
  // must not depend on a frame being rendered.
  const syncScrollable = useCallback(() => {
    const track = trackRef.current;
    if (!track) return false;
    const overflows = track.scrollWidth > track.clientWidth + 1;
    track.classList.toggle('is-scrollable', overflows);
    return overflows;
  }, []);

  const paint = useCallback(() => {
    syncScrollable();
    const boxes = measure();
    const x = focusX.current;
    // Read everything first, then write, so the loop never forces a reflow.
    const pops = boxes.map((box) => {
      if (!box || x === null) return 0;
      const closeness = Math.max(0, 1 - Math.abs(x - box.center) / REACH);
      return closeness * closeness * (3 - 2 * closeness);
    });
    // A popped tile is wider than its slot: push the tiles on either side of it
    // outwards by its extra half-width, so the tray never overlaps itself.
    const growth = pops.map((pop, index) => ((boxes[index]?.icon ?? 42) / 2) * pop * POP_SCALE);
    const next = growth.map((_, index) => {
      let shift = 0;
      growth.forEach((value, other) => {
        if (other < index) shift += value;
        else if (other > index) shift -= value;
      });
      return Math.round(Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, shift)) * 10) / 10;
    });

    items.current.forEach((item, index) => {
      if (!item) return;
      item.style.setProperty('--pop', pops[index].toFixed(3));
      if (nudges.current[index] !== next[index]) {
        item.style.setProperty('--shift', `${next[index]}px`);
        nudges.current[index] = next[index];
      }
    });
  }, [measure, syncScrollable]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const span = () => {
      const centers = measure()
        .map((box) => box?.center)
        .filter((center): center is number => typeof center === 'number');
      return centers.length ? { first: centers[0], last: centers[centers.length - 1] } : null;
    };

    const onMove = (event: PointerEvent) => {
      focusX.current = event.clientX;
      paint();
    };
    const onLeave = () => {
      focusX.current = null;
      paint();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;

      if (syncScrollable()) {
        focusX.current = event.clientX;
        track.scrollLeft += delta;
        paint();
      } else {
        // Nothing to scroll: walk the focus along the tray so each tile pops as
        // the wheel passes over it, the way icons pop while a dock scrolls.
        const edges = span();
        if (!edges) return;
        const from = focusX.current ?? event.clientX;
        focusX.current = Math.min(edges.last, Math.max(edges.first, from + delta * WHEEL_STEP));
        paint();
      }
      event.preventDefault();
    };

    let syncTimer = 0;
    const scheduleSync = () => {
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(syncScrollable, 60);
    };
    const observer = new ResizeObserver(scheduleSync);
    observer.observe(track);
    window.addEventListener('resize', scheduleSync);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    track.addEventListener('pointermove', onMove);
    track.addEventListener('pointerleave', onLeave);
    track.addEventListener('scroll', paint, { passive: true });
    if (!reduced) track.addEventListener('wheel', onWheel, { passive: false });
    syncScrollable();

    return () => {
      window.clearTimeout(syncTimer);
      observer.disconnect();
      window.removeEventListener('resize', scheduleSync);
      track.removeEventListener('pointermove', onMove);
      track.removeEventListener('pointerleave', onLeave);
      track.removeEventListener('scroll', paint);
      track.removeEventListener('wheel', onWheel);
    };
  }, [measure, paint, syncScrollable]);

  return (
    <div className="dock-wrap">
      <div className="app-dock" ref={trackRef} aria-label="OpenBrands tools">
        {modules.map((module, index) => (
          <button
            key={module.id}
            ref={(element) => {
              items.current[index] = element;
            }}
            className={`dock-item ${activeModule === module.id ? 'selected' : ''}`}
            style={{ '--i': index } as CSSProperties}
            onClick={() => onPick(module.id)}
            title={module.description}
          >
            <span className={`dock-icon dock-${module.id}`}>
              <Icon name={module.icon} size={22} />
              {module.id === 'approvals' && pendingApprovals > 0 && <i>{pendingApprovals}</i>}
            </span>
            <small>{module.label}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
