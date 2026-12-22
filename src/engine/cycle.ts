// The four stroke cycle of a direct drive flat four, in degrees of crankshaft. Every cylinder repeats the same
// 720 degrees; the firing order says how far each one lags cylinder 1.
//
// Odd cylinders sit on the pilot's right, even ones on the left, and 1 and 2 are at the propeller end. The angles are
// typical of a 320 cubic inch carburetted engine. They are for teaching, not for setting up a real one.

export const CYLINDERS = [1, 2, 3, 4] as const;
export type Cylinder = (typeof CYLINDERS)[number];

export const FIRING_ORDER: readonly Cylinder[] = [1, 3, 2, 4];
export const CYCLE = 720;
export const SPARK_ADVANCE = 25;

// Crankpin positions, front to back. Pistons 1 and 2 reach the top together, and so do 3 and 4.
export const THROW: Record<Cylinder, number> = { 1: 0, 2: 180, 3: 180, 4: 0 };

export const STROKE = 1.3;
export const ROD = 2.18;

const EXHAUST_OPENS = 120;
const EXHAUST_CLOSES = 375;
const INTAKE_OPENS = 345;
const INTAKE_CLOSES = 600;

export type Stroke = 'power' | 'exhaust' | 'intake' | 'compression';

export const wrap = (angle: number) => ((angle % CYCLE) + CYCLE) % CYCLE;

// Degrees since this cylinder's piston was at the top of its compression stroke.
export function cylinderAngle(crank: number, cylinder: Cylinder): number {
  return wrap(crank - FIRING_ORDER.indexOf(cylinder) * 180);
}

export function strokeOf(crank: number, cylinder: Cylinder): Stroke {
  return (['power', 'exhaust', 'intake', 'compression'] as const)[Math.floor(cylinderAngle(crank, cylinder) / 180)];
}

// How far the piston pin stands from the crank's centre line.
export function pinDistance(angle: number): number {
  const radius = STROKE / 2;
  const rad = (angle * Math.PI) / 180;
  return radius * Math.cos(rad) + Math.sqrt(ROD ** 2 - (radius * Math.sin(rad)) ** 2);
}

function lift(angle: number, opens: number, closes: number): number {
  if (angle <= opens || angle >= closes) return 0;
  return Math.sin(((angle - opens) / (closes - opens)) * Math.PI) ** 1.4;
}

// Valve lift from 0, shut, to 1, fully open.
export const intakeLift = (angle: number) => lift(wrap(angle), INTAKE_OPENS, INTAKE_CLOSES);
export const exhaustLift = (angle: number) => lift(wrap(angle), EXHAUST_OPENS, EXHAUST_CLOSES);

// How bright the charge burns: it lights before the top and is spent about a third of the way down.
export function burn(angle: number): number {
  const since = wrap(angle + SPARK_ADVANCE);
  if (since > 95) return 0;
  return since < 25 ? since / 25 : (1 - (since - 25) / 70) ** 1.5;
}
