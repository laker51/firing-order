import type { Cylinder } from './cycle.ts';

export type Side = 'left' | 'right';
export type PlugPosition = 'top' | 'bottom';

// One hidden defect. The page draws it, the page decides whether a repair cures it, and no tool ever returns it.
export type Fault =
  | { kind: 'none' }
  | { kind: 'fouled_plug'; cylinder: Cylinder; position: PlugPosition }
  | { kind: 'burnt_exhaust_valve'; cylinder: Cylinder }
  | { kind: 'dead_magneto'; side: Side }
  | { kind: 'late_magneto'; side: Side }
  | { kind: 'induction_leak'; cylinder: Cylinder }
  | { kind: 'carburettor_ice' };

export const HEALTHY: Fault = { kind: 'none' };

export const sideOf = (cylinder: Cylinder): Side => (cylinder % 2 ? 'right' : 'left');

// Each magneto fires the top plugs of one bank and the bottom plugs of the other, so losing a magneto never leaves a
// cylinder without a spark.
export function magnetoOf(cylinder: Cylinder, position: PlugPosition): Side {
  const right = sideOf(cylinder) === 'right';
  return position === 'top' ? (right ? 'left' : 'right') : right ? 'right' : 'left';
}

const pick = <T,>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)];

export function drawFault(random: () => number = Math.random): Fault {
  const cylinder = pick([1, 2, 3, 4] as const, random);
  const side = pick(['left', 'right'] as const, random);
  return pick<Fault>([
    { kind: 'fouled_plug', cylinder, position: pick(['top', 'bottom', 'bottom'] as const, random) },
    { kind: 'burnt_exhaust_valve', cylinder },
    { kind: 'dead_magneto', side },
    { kind: 'late_magneto', side },
    { kind: 'induction_leak', cylinder },
    { kind: 'carburettor_ice' },
  ], random);
}

// What the pilot wrote in the log. It tells the symptom, never the cause.
export function complaint(fault: Fault): string {
  switch (fault.kind) {
    case 'none': return 'Nothing reported. The engine runs well.';
    case 'fouled_plug': return 'Rough on one magneto during the run up. Smooth again on both.';
    case 'burnt_exhaust_valve': return 'Shakes at every power setting and will not make full power.';
    case 'dead_magneto': return 'Engine quit during the magneto check. Came back on both.';
    case 'late_magneto': return 'Magneto drop is over the limit on one side, but it stays smooth.';
    case 'induction_leak': return 'Idles rough. Clears up as soon as the throttle goes in.';
    case 'carburettor_ice': return 'Lost power slowly on a cool, damp morning. Throttle not touched.';
  }
}

export const REPAIRS = [
  'replace_spark_plug', 'overhaul_cylinder', 'replace_magneto', 'retime_magneto', 'replace_intake_gasket',
  'apply_carburettor_heat',
] as const;
export type RepairAction = (typeof REPAIRS)[number];

export interface Repair {
  action: RepairAction;
  cylinder?: Cylinder;
  position?: PlugPosition;
  side?: Side;
}

// Workshop hours, so guessing has a price.
export const REPAIR_HOURS: Record<RepairAction, number> = {
  replace_spark_plug: 0.5, overhaul_cylinder: 14, replace_magneto: 3, retime_magneto: 1.5, replace_intake_gasket: 2,
  apply_carburettor_heat: 0,
};

export function repairProblem(repair: Repair): string | null {
  const needsCylinder = ['replace_spark_plug', 'overhaul_cylinder', 'replace_intake_gasket'].includes(repair.action);
  if (needsCylinder && !repair.cylinder) return 'Say which cylinder, 1 to 4.';
  if (repair.action === 'replace_spark_plug' && !repair.position) return 'Say which plug, top or bottom.';
  if (['replace_magneto', 'retime_magneto'].includes(repair.action) && !repair.side) return 'Say which magneto, left or right.';
  return null;
}

export function cures(repair: Repair, fault: Fault): boolean {
  switch (fault.kind) {
    case 'none': return false;
    case 'fouled_plug':
      return repair.action === 'replace_spark_plug' && repair.cylinder === fault.cylinder && repair.position === fault.position;
    case 'burnt_exhaust_valve': return repair.action === 'overhaul_cylinder' && repair.cylinder === fault.cylinder;
    case 'dead_magneto': return repair.action === 'replace_magneto' && repair.side === fault.side;
    case 'late_magneto':
      return ['retime_magneto', 'replace_magneto'].includes(repair.action) && repair.side === fault.side;
    case 'induction_leak': return repair.action === 'replace_intake_gasket' && repair.cylinder === fault.cylinder;
    case 'carburettor_ice': return repair.action === 'apply_carburettor_heat';
  }
}

export function describeRepair(repair: Repair): string {
  const where = repair.cylinder ? ` ${repair.cylinder}` : '';
  switch (repair.action) {
    case 'replace_spark_plug': return `Replace the ${repair.position} spark plug of cylinder${where}`;
    case 'overhaul_cylinder': return `Remove and overhaul cylinder${where}`;
    case 'replace_magneto': return `Replace the ${repair.side} magneto`;
    case 'retime_magneto': return `Retime the ${repair.side} magneto`;
    case 'replace_intake_gasket': return `Replace the intake gasket of cylinder${where}`;
    case 'apply_carburettor_heat': return 'Clear the ice with carburettor heat';
  }
}
