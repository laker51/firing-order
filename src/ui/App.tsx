import { useEffect, useRef } from 'react';
import type { Engine } from '../engine/engine.ts';
import { describePointer } from '../engine/tools.ts';
import { Stage } from '../scene/stage.ts';
import { Dock } from './Dock.tsx';
import { useEngine } from './hooks.ts';
import { Instructor } from './Instructor.tsx';
import { Job } from './Job.tsx';

export function App({ engine }: { engine: Engine }) {
  const host = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const { pointer } = useEngine(engine);

  useEffect(() => {
    const stage = new Stage(host.current!, engine, ({ x, y, visible }) => {
      if (!label.current) return;
      label.current.style.transform = `translate(${x}px, ${y}px)`;
      // Near the right edge the note opens to the left of its part.
      const { clientWidth: width, clientHeight: height } = host.current!;
      label.current.classList.toggle('flip', x > width - 300);
      // On a phone there is no room beside the part, so the note rests in the corner and a dot marks the part.
      const note = label.current.firstElementChild as HTMLElement;
      note.style.cssText = width < 600 ? `left:${10 - x}px;right:auto;bottom:${y - height + 10}px` : '';
      label.current.style.visibility = visible ? 'visible' : 'hidden';
    });
    return () => stage.dispose();
  }, [engine]);

  return (
    <main>
      <div className="view">
        <div className="canvas" ref={host} />
        <header className={pointer ? 'away' : ''}>
          <h1>Firing Order</h1>
          <p>An aircraft engine you can run, cut open and mend. Shown 40 times slower than it turns.</p>
        </header>
        {pointer ? (
          <div className="label" ref={label}>
            <div className="label-text">
              <strong>{describePointer(pointer)}</strong>
              {pointer.note ? <span>{pointer.note}</span> : null}
              <button type="button" onClick={() => engine.point(null)}>Whole engine</button>
            </div>
          </div>
        ) : null}
      </div>
      <Dock engine={engine} />
      <aside>
        <Job engine={engine} />
        <Instructor engine={engine} />
      </aside>
    </main>
  );
}
