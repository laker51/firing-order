import { useState } from 'react';
import { CYLINDERS } from '../engine/cycle.ts';
import { INSPECTION_HOURS, type Engine, type Inspection } from '../engine/engine.ts';
import { describeRepair, REPAIR_HOURS, type Repair } from '../engine/faults.ts';
import { useEngine } from './hooks.ts';

const CHECKS: [Inspection, string][] = [
  ['induction_smoke', 'Smoke test the intake'], ['magneto_timing', 'Check magneto timing'], ['compression', 'Test compression'],
  ['spark_plugs', 'Pull the spark plugs'],
];

const REPAIRS: Repair[] = [
  { action: 'apply_carburettor_heat' },
  ...CYLINDERS.flatMap((cylinder): Repair[] => [
    { action: 'replace_spark_plug', cylinder, position: 'top' }, { action: 'replace_spark_plug', cylinder, position: 'bottom' }]),
  ...(['left', 'right'] as const).flatMap((side): Repair[] => [{ action: 'retime_magneto', side }, { action: 'replace_magneto', side }]),
  ...CYLINDERS.map((cylinder): Repair => ({ action: 'replace_intake_gasket', cylinder })),
  ...CYLINDERS.map((cylinder): Repair => ({ action: 'overhaul_cylinder', cylinder })),
];

export const hours = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`;

export function Job({ engine }: { engine: Engine }) {
  const { job, log, checking } = useEngine(engine);
  const [chosen, setChosen] = useState('');

  if (!job) {
    return (
      <section className="job">
        <p>Four cylinders, eight spark plugs, one good engine. Run it, drag the chart to turn it by hand, or click a part to see its name.</p>
        <button type="button" className="primary" disabled={checking} onClick={() => engine.newJob()}>Give me a fault</button>
      </section>
    );
  }
  return (
    <section className={job.solved ? 'job solved' : 'job'}>
      <h2>{job.solved ? 'Signed off' : 'Pilot’s report'}</h2>
      <p className="complaint">{job.solved ? `Fault found and fixed in ${hours(job.hours)} of work.` : job.complaint}</p>
      {log.length > 0 ? (
        <ol className="log" aria-live="polite">
          {log.map((entry) => (
            <li key={entry.at} className={entry.tone}>{entry.text}{entry.hours > 0 ? <span>{hours(entry.hours)}</span> : null}</li>
          ))}
        </ol>
      ) : null}
      {job.solved ? null : (
        <details>
          <summary>Work on it yourself</summary>
          <div className="checks">
            {CHECKS.map(([check, name]) => (
              <button type="button" key={check} disabled={checking} onClick={() => engine.inspect(check)}>{name}<span>{hours(INSPECTION_HOURS[check])}</span></button>
            ))}
          </div>
          <div className="row">
            <select aria-label="Repair" value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">Choose a repair</option>
              {REPAIRS.map((repair, i) => (
                <option key={i} value={i}>{describeRepair(repair)}, {hours(REPAIR_HOURS[repair.action])}</option>
              ))}
            </select>
            <button type="button" disabled={chosen === '' || checking} onClick={() => { engine.repair(REPAIRS[Number(chosen)]); setChosen(''); }}>Repair</button>
          </div>
        </details>
      )}
      <div className="row">
        {job.solved ? <button type="button" className="primary" onClick={() => engine.newJob()}>Give me another fault</button> : null}
        <button type="button" className="quiet" disabled={checking} onClick={() => engine.reset()}>{job.solved ? 'Back to a good engine' : 'Give up'}</button>
      </div>
    </section>
  );
}
