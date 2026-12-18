import { useEffect, useRef, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';

/** Stick radius (px) and how far the thumb travels; past RUN_AT of the way out the walker runs. */
const SIZE = 112;
const TRAVEL = 38;
const RUN_AT = 0.92;

/**
 * Street level on a touch screen, which has no W A S D: a stick at the bottom left (up walks forward, sideways steps
 * aside; pushed to the rim it runs) and a Leave button. Dragging the map still looks around. Shown only for a coarse
 * pointer, so a desktop keeps its keys and an uncluttered view.
 */
export function StreetPad() {
  const street = useCityStore((s) => s.street);
  const setWalkPad = useCityStore((s) => s.setWalkPad);
  const toggleStreet = useCityStore((s) => s.toggleStreet);
  const [coarse, setCoarse] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [thumb, setThumb] = useState<[number, number]>([0, 0]);
  const pointer = useRef<number | null>(null);
  const base = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const on = () => setCoarse(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => () => setWalkPad(null), [setWalkPad]);

  if (!street || !coarse) return null;

  const move = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId || !base.current) return;
    const r = base.current.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > TRAVEL) {
      dx = (dx / d) * TRAVEL;
      dy = (dy / d) * TRAVEL;
    }
    setThumb([dx, dy]);
    const x = dx / TRAVEL;
    const y = -dy / TRAVEL;
    // A small dead zone so a resting thumb doesn't creep.
    const live = Math.hypot(x, y) > 0.15;
    setWalkPad(live ? { x, y, run: Math.hypot(x, y) > RUN_AT } : { x: 0, y: 0, run: false });
  };
  const end = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setThumb([0, 0]);
    setWalkPad(null);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[7] flex items-end justify-between px-5 pb-[calc(env(safe-area-inset-bottom)+28px)]">
      <div
        ref={base}
        role="slider"
        aria-label="Walk: push up to go forward, sideways to step aside, to the edge to run"
        aria-valuetext={thumb[0] || thumb[1] ? 'walking' : 'standing'}
        className="pointer-events-auto relative touch-none rounded-full border border-white/40 bg-black/35 shadow-lg backdrop-blur-sm select-none"
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={(e) => {
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] tracking-wider text-white/70">▲</span>
        <span
          className="absolute top-1/2 left-1/2 size-12 rounded-full border border-white/70 bg-white/85 shadow"
          style={{ transform: `translate(calc(-50% + ${thumb[0]}px), calc(-50% + ${thumb[1]}px))` }}
        />
      </div>
      <button
        type="button"
        onClick={toggleStreet}
        className="pointer-events-auto rounded-full bg-black/55 px-4 py-2.5 text-sm font-medium text-white shadow-lg backdrop-blur-sm"
      >
        Leave street level
      </button>
    </div>
  );
}
