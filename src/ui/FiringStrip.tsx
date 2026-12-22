import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { CYCLE, FIRING_ORDER, type Stroke } from '../engine/cycle.ts';
import type { Engine } from '../engine/engine.ts';
import { useFrame } from './hooks.ts';

const STROKES: Stroke[] = ['power', 'exhaust', 'intake', 'compression'];

// The whole cycle laid flat: a row for each cylinder in firing order, 720 degrees wide. Read down any line and it says
// what all four cylinders are doing at that moment. Dragging along it turns the crank by hand.
export function FiringStrip({ engine }: { engine: Engine }) {
  const cursor = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useFrame(() => {
    const { crank } = engine.snapshot();
    if (cursor.current) cursor.current.style.left = `${(crank / CYCLE) * 100}%`;
    strip.current?.setAttribute('aria-valuenow', String(Math.round(crank)));
  });

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    if (e.type === 'pointermove' && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    engine.holdAt(Math.min(0.9999, Math.max(0, (e.clientX - box.left) / box.width)) * CYCLE);
  };
  const nudge = (e: KeyboardEvent) => {
    const step = { ArrowRight: 5, ArrowLeft: -5, PageUp: 90, PageDown: -90 }[e.key];
    if (!step) return;
    e.preventDefault();
    engine.holdAt(engine.snapshot().crank + step);
  };

  return (
    <div className="strip">
      <div className="strip-names" aria-hidden="true">
        {FIRING_ORDER.map((c) => <span key={c}>{c}</span>)}
      </div>
      <div className="strip-rows" ref={strip} role="slider" tabIndex={0} aria-label="Crank angle in degrees. Drag to turn the engine by hand"
        aria-valuemin={0} aria-valuemax={CYCLE} aria-valuenow={0}
        onPointerDown={drag} onPointerMove={drag} onKeyDown={nudge}>
        {FIRING_ORDER.map((c, row) => (
          <div className="strip-row" key={c}>
            {STROKES.map((_, column) => {
              const stroke = STROKES[(column - row + 4) % 4];
              return <span key={column} className={stroke}>{stroke}</span>;
            })}
          </div>
        ))}
        <div className="strip-cursor" ref={cursor} />
      </div>
    </div>
  );
}
