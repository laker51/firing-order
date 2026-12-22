import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Engine } from '../engine/engine.ts';

export const useEngine = (engine: Engine) => useSyncExternalStore(engine.subscribe, engine.snapshot);

// Runs on every frame outside React, for needles and anything else that never stops moving.
export function useFrame(run: () => void) {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    let id = requestAnimationFrame(function step() {
      latest.current();
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}
