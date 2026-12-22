import { useEffect, useRef, useState } from 'react';
import { CYLINDERS } from '../engine/cycle.ts';
import type { Engine } from '../engine/engine.ts';
import type { Magnetos } from '../engine/performance.ts';
import { EngineSound } from '../scene/sound.ts';
import { FiringStrip } from './FiringStrip.tsx';
import { useEngine, useFrame } from './hooks.ts';

const MAX_RPM = 3000;
const dial = (rpm: number) => -130 + (Math.min(rpm, MAX_RPM) / MAX_RPM) * 260;
const spot = (rpm: number, radius: number) => {
  const a = ((dial(rpm) - 90) * Math.PI) / 180;
  return [60 + Math.cos(a) * radius, 60 + Math.sin(a) * radius] as const;
};
const arc = (from: number, to: number, radius: number) => {
  const [x1, y1] = spot(from, radius);
  const [x2, y2] = spot(to, radius);
  return `M${x1} ${y1}A${radius} ${radius} 0 0 1 ${x2} ${y2}`;
};

function Tachometer({ engine }: { engine: Engine }) {
  const needle = useRef<SVGPathElement>(null);
  const figure = useRef<SVGTextElement>(null);
  useFrame(() => {
    const { rpm } = engine.readings();
    needle.current?.setAttribute('transform', `rotate(${dial(rpm)} 60 60)`);
    if (figure.current) figure.current.textContent = String(Math.round(rpm / 10) * 10);
  });
  return (
    <svg className="tach" viewBox="0 0 120 120" role="img" aria-label="Tachometer">
      <circle cx="60" cy="60" r="58" className="bezel" />
      <circle cx="60" cy="60" r="53" className="face" />
      <path d={arc(2000, 2700, 49)} className="arc-green" />
      <path d={arc(2690, 2740, 49)} className="arc-red" />
      {Array.from({ length: 31 }, (_, i) => {
        const [x1, y1] = spot(i * 100, 51);
        const [x2, y2] = spot(i * 100, i % 5 ? 47 : 43);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i % 5 ? 'tick' : 'tick major'} />;
      })}
      {[0, 5, 10, 15, 20, 25, 30].map((n) => {
        const [x, y] = spot(n * 100, 35.5);
        return <text key={n} x={x} y={y + 3} className="numeral">{n}</text>;
      })}
      <text x="60" y="47" className="legend">rpm × 100</text>
      <text x="60" y="88" className="figure" ref={figure}>0</text>
      <path ref={needle} d="M58.6 66L59.4 17L60.6 17L61.4 66Z" className="needle" />
      <circle cx="60" cy="60" r="5" className="hub" />
    </svg>
  );
}

function ExhaustGauge({ engine }: { engine: Engine }) {
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  const figures = useRef<(HTMLSpanElement | null)[]>([]);
  useFrame(() => {
    const { egt } = engine.readings();
    CYLINDERS.forEach((c, i) => {
      const bar = bars.current[i];
      if (bar) bar.style.transform = `scaleY(${Math.min(1, Math.max(0, (egt[c] - 200) / 1400))})`;
      const figure = figures.current[i];
      if (figure) figure.textContent = String(Math.round(egt[c] / 5) * 5);
    });
  });
  return (
    <figure className="exhaust">
      <figcaption>Exhaust temperature, °F</figcaption>
      <div className="exhaust-bars">
        {CYLINDERS.map((c, i) => (
          <div key={c} className="exhaust-column">
            <span className="exhaust-figure" ref={(el) => { figures.current[i] = el; }} />
            <div className="exhaust-track"><div ref={(el) => { bars.current[i] = el; }} /></div>
            <span>{c}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

function Lever(props: { name: string; value: number; ends: [string, string]; knob: string; onChange: (v: number) => void; disabled: boolean }) {
  return (
    <label className={`lever ${props.knob}`}>
      <span>{props.name}</span>
      <input type="range" min={0} max={100} value={Math.round(props.value * 100)} disabled={props.disabled}
        onChange={(e) => props.onChange(Number(e.target.value) / 100)} />
      <span className="lever-ends"><i>{props.ends[0]}</i><i>{props.ends[1]}</i></span>
    </label>
  );
}

const MAGNETOS: [Magnetos, string][] = [['off', 'Off'], ['right', 'R'], ['left', 'L'], ['both', 'Both']];

export function Dock({ engine }: { engine: Engine }) {
  const { controls, running, checking, sectioned, exploded } = useEngine(engine);
  const [sound, setSound] = useState<EngineSound | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  useFrame(() => sound?.update(engine.readings()));
  useEffect(() => () => sound?.close(), [sound]);
  useEffect(() => { if (running) setRefusal(null); }, [running, controls]);

  return (
    <section className="dock" aria-label="Engine controls">
      <FiringStrip engine={engine} />
      <div className="panel">
        <Tachometer engine={engine} />
        <ExhaustGauge engine={engine} />
        <div className="levers">
          <Lever name="Throttle" knob="black" value={controls.throttle} ends={['Idle', 'Full']} disabled={checking}
            onChange={(throttle) => engine.setControls({ throttle })} />
          <Lever name="Mixture" knob="red" value={controls.mixture} ends={['Cut off', 'Rich']} disabled={checking}
            onChange={(mixture) => engine.setControls({ mixture })} />
          <label className="check">
            <input type="checkbox" checked={controls.carburettorHeat} disabled={checking}
              onChange={(e) => engine.setControls({ carburettorHeat: e.target.checked })} />
            Carburettor heat
          </label>
        </div>
        <div className="ignition">
          <fieldset disabled={checking}>
            <legend>Magnetos</legend>
            <div className="key">
              {MAGNETOS.map(([value, name]) => (
                <label key={value}>
                  <input type="radio" name="magnetos" checked={controls.magnetos === value} onChange={() => engine.setControls({ magnetos: value })} />
                  <span>{name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row">
            <button type="button" className="starter" disabled={checking} onClick={() => (running ? engine.stop() : setRefusal(engine.start()))}>
              {running ? 'Stop engine' : 'Start engine'}
            </button>
            <button type="button" disabled={checking} onClick={() => { engine.magnetoCheck().catch((e: Error) => setRefusal(e.message)); }}>
              {checking ? 'Checking magnetos' : 'Check magnetos'}
            </button>
          </div>
          {refusal ? <p role="status" className="refusal">{refusal}</p> : null}
        </div>
        <div className="viewing">
          <label className="check"><input type="checkbox" checked={sectioned} onChange={(e) => engine.view({ sectioned: e.target.checked })} />Cut open</label>
          <label className="check"><input type="checkbox" checked={exploded > 0} onChange={(e) => engine.view({ exploded: e.target.checked ? 1 : 0 })} />Take apart</label>
          <label className="check"><input type="checkbox" checked={sound !== null} onChange={(e) => setSound(e.target.checked ? new EngineSound() : null)} />Sound</label>
        </div>
      </div>
    </section>
  );
}
