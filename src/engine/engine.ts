import { CYLINDERS, SPARK_ADVANCE, wrap, type Cylinder } from './cycle.ts';
import {
  complaint, cures, describeRepair, drawFault, HEALTHY, magnetoOf, REPAIR_HOURS, repairProblem, type Fault, type Repair,
} from './faults.ts';
import { IDLE, perform, RUN_UP, type Controls, type Magnetos, type Readings } from './performance.ts';

export const PARTS = [
  'crankshaft', 'connecting_rod', 'piston', 'cylinder', 'intake_valve', 'exhaust_valve', 'spark_plug', 'magneto',
  'camshaft', 'carburettor', 'intake_pipe', 'exhaust_pipe', 'oil_sump', 'crankcase', 'propeller_flange',
] as const;
export type Part = (typeof PARTS)[number];

export interface Pointer {
  part: Part;
  cylinder?: Cylinder;
  side?: 'left' | 'right';
  position?: 'top' | 'bottom';
  note?: string;
}

export interface LogEntry {
  at: number;
  text: string;
  hours: number;
  tone: 'plain' | 'good' | 'bad';
}

export const INSPECTIONS = ['compression', 'spark_plugs', 'magneto_timing', 'induction_smoke'] as const;
export type Inspection = (typeof INSPECTIONS)[number];
export const INSPECTION_HOURS: Record<Inspection, number> = {
  compression: 1, spark_plugs: 1.5, magneto_timing: 0.75, induction_smoke: 0.5,
};

export interface Job { complaint: string; solved: boolean; hours: number }

export interface Snapshot {
  controls: Controls;
  running: boolean;
  crank: number;
  held: boolean;
  sectioned: boolean;
  exploded: number;
  pointer: Pointer | null;
  log: LogEntry[];
  job: Job | null;
  checking: boolean;
}

type Wait = (ms: number) => Promise<void>;
const sleep: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The engine on the stand. The page's levers and the AI's tools call the same methods, so neither can do something the
// other cannot.
export class Engine {
  private fault: Fault = HEALTHY;
  private ice = 0;
  private listeners = new Set<() => void>();
  private shown: Readings = perform({ ...IDLE, magnetos: 'off' }, HEALTHY);
  private state: Snapshot = {
    controls: { ...IDLE }, running: false, crank: 40, held: false, sectioned: true, exploded: 0, pointer: null, log: [],
    job: null, checking: false,
  };
  private readonly wait: Wait;

  constructor(wait: Wait = sleep) { this.wait = wait; }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  snapshot = () => this.state;

  // The needles, which lag the engine. They change every frame, so they stay out of the snapshot.
  readings = () => this.shown;

  private set(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private write(text: string, hours = 0, tone: LogEntry['tone'] = 'plain') {
    const job = this.state.job && { ...this.state.job, hours: this.state.job.hours + hours };
    this.set({ log: [...this.state.log, { at: this.state.log.length + 1, text, hours, tone }], job });
  }

  settled(controls = this.state.controls): Readings {
    return perform(this.state.running ? controls : { ...controls, magnetos: 'off' }, this.fault, this.ice);
  }

  // Moves the needles towards the settled readings, and the ice with the carburettor heat. Turns the crank for the eye:
  // at 2,000 rpm a real one would be a blur, so the page shows it `slowdown` times slower.
  tick(seconds: number, slowdown: number) {
    // Ice waits while the magnetos are compared, or the one read last would look like the bad one.
    if (this.fault.kind === 'carburettor_ice' && this.state.running && !this.state.checking) {
      const step = this.state.controls.carburettorHeat ? -seconds / 9 : seconds / 30;
      this.ice = Math.min(1, Math.max(0, this.ice + step));
    }
    const target = this.settled();
    if (this.state.running && target.rpm === 0) {
      this.set({ running: false });
      this.write('The engine stopped.', 0, 'bad');
    }
    const towards = (now: number, goal: number, tau: number) => goal + (now - goal) * Math.exp(-seconds / tau);
    const each = (now: Record<Cylinder, number>, goal: Record<Cylinder, number>, tau: number) =>
      Object.fromEntries(CYLINDERS.map((c) => [c, towards(now[c], goal[c], tau)])) as Record<Cylinder, number>;
    this.shown = {
      rpm: towards(this.shown.rpm, target.rpm, 0.45), egt: each(this.shown.egt, target.egt, 1.1),
      cht: each(this.shown.cht, target.cht, 6), work: target.work, roughness: target.roughness,
    };
    if (!this.state.held && this.shown.rpm > 40) {
      this.state.crank = wrap(this.state.crank + (this.shown.rpm / 60) * 360 * (seconds / slowdown));
    }
  }

  setControls(change: Partial<Controls>) {
    const controls = { ...this.state.controls, ...change };
    controls.throttle = Math.min(1, Math.max(0, controls.throttle));
    controls.mixture = Math.min(1, Math.max(0, controls.mixture));
    this.set({ controls });
  }

  start(): string | null {
    if (this.state.running) return null;
    const { controls } = this.state;
    if (controls.magnetos === 'off') return 'The magnetos are off. Turn them to both first.';
    if (controls.mixture < 0.5) return 'The mixture is pulled out. Push it to rich first.';
    if (perform(controls, this.fault, this.ice).rpm === 0) return 'It cranks but does not catch on this magneto.';
    this.set({ running: true, held: false });
    return null;
  }

  stop() { this.set({ running: false, controls: { ...this.state.controls, throttle: 0 } }); }

  // Holds the crank at an angle so a single moment of the cycle can be looked at. The engine is shut down first.
  holdAt(angle: number) {
    this.set({ running: false, held: true, crank: wrap(angle) });
    this.shown = { ...this.shown, rpm: 0 };
  }

  view(change: { sectioned?: boolean; exploded?: number }) {
    this.set({
      sectioned: change.sectioned ?? this.state.sectioned,
      exploded: Math.min(1, Math.max(0, change.exploded ?? this.state.exploded)),
    });
  }

  point(pointer: Pointer | null) { this.set({ pointer }); }

  newJob(random?: () => number, fault: Fault = drawFault(random)) {
    this.fault = fault;
    this.ice = fault.kind === 'carburettor_ice' ? 0.75 : 0;
    this.set({
      running: false, held: false, controls: { ...IDLE }, pointer: null, exploded: 0, log: [],
      job: { complaint: complaint(fault), solved: false, hours: 0 },
    });
  }

  reset() {
    this.fault = HEALTHY;
    this.ice = 0;
    this.set({ running: false, held: false, controls: { ...IDLE }, pointer: null, exploded: 0, log: [], job: null });
  }

  // The run up check a pilot does before every flight, worked by the page so each reading comes from the simulation.
  async magnetoCheck() {
    if (this.state.checking) throw new Error('A magneto check is already running.');
    this.set({ checking: true });
    try {
      this.setControls({ ...RUN_UP, carburettorHeat: this.state.controls.carburettorHeat });
      if (!this.state.running) {
        const refusal = this.start();
        if (refusal) throw new Error(refusal);
      }
      const read = async (magnetos: Magnetos) => {
        this.setControls({ magnetos });
        const settled = this.settled();
        await this.wait(2600);
        this.setControls({ magnetos: 'both' });
        if (settled.rpm === 0) { this.set({ running: true }); await this.wait(1500); }
        return settled;
      };
      const both = await read('both');
      const right = await read('right');
      await this.wait(1200);
      const left = await read('left');
      const line = (r: Readings) => ({
        rpm: Math.round(r.rpm), drop: Math.round(both.rpm - r.rpm), stopped: r.rpm === 0,
        runs: r.rpm === 0 ? 'stopped' : r.roughness > 0.5 ? 'rough' : 'smooth',
        egt: Object.fromEntries(CYLINDERS.map((c) => [`cylinder_${c}`, Math.round(r.egt[c])])),
      });
      const result = { both: line(both), right: line(right), left: line(left) };
      const say = (r: typeof result.left) => (r.stopped ? 'engine stopped' : `${r.drop} rpm drop, ${r.runs}`);
      this.write(`Magneto check. Right: ${say(result.right)}. Left: ${say(result.left)}.`, 0.25);
      return result;
    } finally {
      this.set({ checking: false });
    }
  }

  inspect(kind: Inspection) {
    if (this.state.running) this.stop();
    const fault = this.fault;
    const at = <T,>(read: (c: Cylinder) => T) => Object.fromEntries(CYLINDERS.map((c) => [`cylinder_${c}`, read(c)]));
    switch (kind) {
      case 'compression': {
        const held = at((c) => (fault.kind === 'burnt_exhaust_valve' && fault.cylinder === c ? 22 : 77 - (c % 3)));
        this.write(`Compression over 80 psi: ${Object.values(held).join(', ')}.`, INSPECTION_HOURS.compression);
        return {
          psi_held_of_80: held,
          ...(fault.kind === 'burnt_exhaust_valve'
            ? { heard: `Air hisses from the exhaust pipe while cylinder ${fault.cylinder} is tested.` } : {}),
        };
      }
      case 'spark_plugs': {
        const plugs = at((c) => Object.fromEntries((['top', 'bottom'] as const).map((position) => {
          const fouled = fault.kind === 'fouled_plug' && fault.cylinder === c && fault.position === position;
          const found = fouled ? 'gap bridged with lead deposits' : 'clean, light tan';
          return [position, { fired_by: `${magnetoOf(c, position)} magneto`, found }];
        })));
        this.write(
          fault.kind === 'fouled_plug'
            ? `Plugs out. Cylinder ${fault.cylinder} ${fault.position} is bridged with lead.` : 'Plugs out. All eight are clean.',
          INSPECTION_HOURS.spark_plugs);
        return plugs;
      }
      case 'magneto_timing': {
        const read = (side: 'left' | 'right') => {
          if (fault.kind === 'dead_magneto' && fault.side === side) return 'gives no spark at any lead';
          const angle = fault.kind === 'late_magneto' && fault.side === side ? 14 : SPARK_ADVANCE;
          return `fires ${angle} degrees before top dead centre`;
        };
        const found = { left: read('left'), right: read('right'), should_be: `${SPARK_ADVANCE} degrees before top dead centre` };
        this.write(`Timing light. Left ${found.left}. Right ${found.right}.`, INSPECTION_HOURS.magneto_timing);
        return found;
      }
      case 'induction_smoke': {
        const found = at((c) => (fault.kind === 'induction_leak' && fault.cylinder === c ? 'smoke escapes at the intake flange' : 'tight'));
        this.write(
          fault.kind === 'induction_leak'
            ? `Smoke test. Smoke comes out at the intake flange of cylinder ${fault.cylinder}.` : 'Smoke test. The induction system is tight.',
          INSPECTION_HOURS.induction_smoke);
        return found;
      }
    }
  }

  repair(repair: Repair): { cured: boolean; text: string } {
    const problem = repairProblem(repair);
    if (problem) throw new Error(problem);
    if (!this.state.job) throw new Error('No job is open. The visitor starts one with "Give me a fault".');
    if (this.state.job.solved) throw new Error('This job is already signed off.');
    const cured = cures(repair, this.fault);
    const text = describeRepair(repair);
    if (repair.action === 'apply_carburettor_heat') this.setControls({ carburettorHeat: true });
    else if (this.state.running) this.stop();
    this.write(`${text}. ${cured ? 'The fault is gone.' : 'The fault is still there.'}`, REPAIR_HOURS[repair.action], cured ? 'good' : 'bad');
    if (cured) {
      if (this.fault.kind !== 'carburettor_ice') this.fault = HEALTHY;
      this.set({ job: this.state.job && { ...this.state.job, solved: true } });
    }
    return { cured, text };
  }
}
