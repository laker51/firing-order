import { CYLINDERS, type Cylinder } from './cycle.ts';
import { magnetoOf, type Fault, type Side } from './faults.ts';

export type Magnetos = 'off' | 'right' | 'left' | 'both';

export interface Controls {
  throttle: number;
  mixture: number;
  magnetos: Magnetos;
  carburettorHeat: boolean;
}

export interface Readings {
  rpm: number;
  egt: Record<Cylinder, number>;
  cht: Record<Cylinder, number>;
  // What each cylinder gives, 1 being a healthy one on two plugs. The sound and the shake of the engine read it.
  work: Record<Cylinder, number>;
  roughness: number;
}

export const IDLE: Controls = { throttle: 0, mixture: 1, magnetos: 'both', carburettorHeat: false };
export const RUN_UP: Controls = { throttle: 0.5, mixture: 1, magnetos: 'both', carburettorHeat: false };

const STATIC_RPM = 2380;
const ONE_PLUG = 0.885;
const DEAD = -0.08;

const byCylinder = (read: (cylinder: Cylinder) => number) =>
  Object.fromEntries(CYLINDERS.map((c) => [c, read(c)])) as Record<Cylinder, number>;

const grounded = (magnetos: Magnetos, side: Side) => magnetos !== 'both' && magnetos !== side;

function plugsFiring(cylinder: Cylinder, magnetos: Magnetos, fault: Fault) {
  let firing = 0;
  let late = 0;
  for (const position of ['top', 'bottom'] as const) {
    const side = magnetoOf(cylinder, position);
    if (grounded(magnetos, side)) continue;
    if (fault.kind === 'dead_magneto' && fault.side === side) continue;
    if (fault.kind === 'fouled_plug' && fault.cylinder === cylinder && fault.position === position) continue;
    firing += 1;
    if (fault.kind === 'late_magneto' && fault.side === side) late += 1;
  }
  return { firing, onlyLate: firing > 0 && late === firing };
}

// The settled state of the engine for given controls. `ice` runs from 0, clear, to 1, a carburettor throat well iced.
export function perform(controls: Controls, fault: Fault, ice = 0): Readings {
  const throttle = Math.min(1, Math.max(0, controls.throttle));
  const air = (0.021 + 0.979 * throttle ** 1.25) * (1 - 0.42 * ice) * (controls.carburettorHeat ? 0.9 : 1);
  const richness = controls.mixture * 1.25 * (controls.carburettorHeat ? 1.06 : 1) * (1 + 0.1 * ice);

  const phi = byCylinder((c) => {
    const leaking = fault.kind === 'induction_leak' && fault.cylinder === c;
    return richness - (leaking ? 0.62 * (1 - throttle) ** 1.6 : 0);
  });

  const work = byCylinder((c) => {
    const { firing, onlyLate } = plugsFiring(c, controls.magnetos, fault);
    if (firing === 0 || phi[c] < 0.62) return DEAD;
    const burning = Math.max(0, 1 - 1.6 * (phi[c] - 1.15) ** 2);
    const sealing = fault.kind === 'burnt_exhaust_valve' && fault.cylinder === c ? 0.12 : 1;
    return burning * sealing * (firing === 2 ? 1 : ONE_PLUG) * (onlyLate ? 0.82 : 1);
  });

  const mean = CYLINDERS.reduce((sum, c) => sum + work[c], 0) / 4;
  const running = mean > 0.2;
  const rpm = running ? STATIC_RPM * Math.cbrt(air * mean) : 0;

  const egt = byCylinder((c) => {
    if (!running) return 70;
    if (work[c] <= 0) return 380;
    const { firing, onlyLate } = plugsFiring(c, controls.magnetos, fault);
    const peak = 1080 + 420 * Math.sqrt(air);
    const burnt = fault.kind === 'burnt_exhaust_valve' && fault.cylinder === c;
    return peak - 1500 * (phi[c] - 1) ** 2 + (firing === 1 ? 55 : 0) + (onlyLate ? 70 : 0) - (burnt ? 420 : 0);
  });

  const cht = byCylinder((c) => (running ? 190 + 175 * Math.sqrt(air) * Math.max(0.15, work[c]) : 70));
  const spread = Math.max(...CYLINDERS.map((c) => work[c])) - Math.min(...CYLINDERS.map((c) => work[c]));
  return { rpm, egt, cht, work, roughness: running ? Math.min(1, spread) : 0 };
}
