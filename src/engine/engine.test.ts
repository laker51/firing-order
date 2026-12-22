import { describe, expect, it } from 'vitest';
import { CYLINDERS, cylinderAngle, exhaustLift, FIRING_ORDER, intakeLift, pinDistance, strokeOf, THROW } from './cycle.ts';
import { Engine } from './engine.ts';
import { cures, drawFault, HEALTHY, magnetoOf, type Fault, type Repair } from './faults.ts';
import { perform, RUN_UP } from './performance.ts';

const at = (magnetos: 'both' | 'left' | 'right', fault: Fault = HEALTHY) => perform({ ...RUN_UP, magnetos }, fault);
const engine = (fault: Fault) => {
  const e = new Engine(async () => {});
  e.newJob(undefined, fault);
  return e;
};

describe('the cycle', () => {
  it('fires one cylinder every 180 degrees, in the firing order', () => {
    FIRING_ORDER.forEach((cylinder, i) => expect(cylinderAngle(i * 180, cylinder)).toBe(0));
  });
  it('has the four strokes under way at once', () => {
    expect(new Set(CYLINDERS.map((c) => strokeOf(90, c))).size).toBe(4);
  });
  it('puts every firing piston at the top of its stroke', () => {
    FIRING_ORDER.forEach((cylinder, i) => {
      const bank = cylinder % 2 ? 0 : 180;
      expect((i * 180 + THROW[cylinder] + bank) % 360).toBe(0);
    });
    expect(pinDistance(0) - pinDistance(180)).toBeCloseTo(1.3);
  });
  it('keeps both valves shut at the moment of firing and both slightly open at overlap', () => {
    expect(intakeLift(0) + exhaustLift(0)).toBe(0);
    expect(intakeLift(360)).toBeGreaterThan(0);
    expect(exhaustLift(360)).toBeGreaterThan(0);
  });
});

describe('a healthy engine', () => {
  it('idles, runs up and drops within limits on either magneto', () => {
    const idle = perform({ ...RUN_UP, throttle: 0 }, HEALTHY).rpm;
    expect(idle).toBeGreaterThan(550);
    expect(idle).toBeLessThan(800);
    expect(at('both').rpm).toBeGreaterThan(1650);
    expect(at('both').rpm).toBeLessThan(1900);
    for (const side of ['left', 'right'] as const) {
      const drop = at('both').rpm - at(side).rpm;
      expect(drop).toBeGreaterThan(40);
      expect(drop).toBeLessThan(125);
    }
  });
  it('stops with the mixture pulled or the magnetos off', () => {
    expect(perform({ ...RUN_UP, mixture: 0 }, HEALTHY).rpm).toBe(0);
    expect(perform({ ...RUN_UP, magnetos: 'off' }, HEALTHY).rpm).toBe(0);
  });
});

describe('each fault shows where a mechanic would look', () => {
  it('a fouled plug: cold and rough only on the magneto that fires it', () => {
    const fault: Fault = { kind: 'fouled_plug', cylinder: 3, position: 'bottom' };
    const bad = magnetoOf(3, 'bottom');
    const good = bad === 'left' ? 'right' : 'left';
    expect(at('both').rpm - at(bad, fault).rpm).toBeGreaterThan(175);
    expect(at(bad, fault).egt[3]).toBeLessThan(500);
    expect(at(good, fault).rpm).toBeCloseTo(at(good).rpm);
    expect(at('both', fault).egt[3]).toBeGreaterThan(at('both', fault).egt[1]);
  });
  it('a burnt valve: one cold cylinder on both magnetos', () => {
    const r = at('both', { kind: 'burnt_exhaust_valve', cylinder: 2 });
    expect(r.egt[2]).toBeLessThan(r.egt[1] - 300);
    expect(r.rpm).toBeLessThan(at('both').rpm - 100);
  });
  it('a dead magneto: stops alone, runs on the other', () => {
    const fault: Fault = { kind: 'dead_magneto', side: 'left' };
    expect(at('left', fault).rpm).toBe(0);
    expect(at('right', fault).rpm).toBeCloseTo(at('right').rpm);
  });
  it('a late magneto: a large drop that stays smooth', () => {
    const r = at('right', { kind: 'late_magneto', side: 'right' });
    expect(at('both').rpm - r.rpm).toBeGreaterThan(125);
    expect(r.roughness).toBeLessThan(0.1);
  });
  it('an induction leak: rough at idle, gone at full throttle', () => {
    const fault: Fault = { kind: 'induction_leak', cylinder: 4 };
    expect(perform({ ...RUN_UP, throttle: 0 }, fault).roughness).toBeGreaterThan(0.2);
    expect(perform({ ...RUN_UP, throttle: 1 }, fault).roughness).toBeLessThan(0.02);
  });
  it('carburettor ice: clearing it with heat gives the power back', () => {
    const e = engine({ kind: 'carburettor_ice' });
    e.setControls({ throttle: 0.5 });
    expect(e.start()).toBeNull();
    for (let i = 0; i < 40; i += 1) e.tick(0.05, 60);
    const iced = e.readings().rpm;
    e.setControls({ carburettorHeat: true });
    for (let i = 0; i < 400; i += 1) e.tick(0.05, 60);
    expect(e.readings().rpm).toBeGreaterThan(iced + 100);
  });
});

describe('jobs', () => {
  it('every fault that can be drawn has a cure, and only the right one works', () => {
    for (let i = 0; i < 300; i += 1) {
      const fault = drawFault();
      const all: Repair[] = [
        { action: 'apply_carburettor_heat' },
        ...(['left', 'right'] as const).flatMap((side): Repair[] => [
          { action: 'replace_magneto', side }, { action: 'retime_magneto', side }]),
        ...CYLINDERS.flatMap((cylinder): Repair[] => [
          { action: 'overhaul_cylinder', cylinder }, { action: 'replace_intake_gasket', cylinder },
          { action: 'replace_spark_plug', cylinder, position: 'top' },
          { action: 'replace_spark_plug', cylinder, position: 'bottom' },
        ]),
      ];
      const count = all.filter((repair) => cures(repair, fault)).length;
      expect(count).toBe(fault.kind === 'late_magneto' ? 2 : 1);
    }
  });
  it('the magneto check brings the engine back after a dead magneto stops it', async () => {
    const e = engine({ kind: 'dead_magneto', side: 'right' });
    const result = await e.magnetoCheck();
    expect(result.right.stopped).toBe(true);
    expect(result.left.stopped).toBe(false);
    expect(e.snapshot().running).toBe(true);
    expect(e.snapshot().checking).toBe(false);
  });
  it('ice does not grow during a magneto check and blame whichever magneto is read last', async () => {
    const e: Engine = new Engine(async (ms) => { for (let t = 0; t < ms; t += 50) e.tick(0.05, 40); });
    e.newJob(undefined, { kind: 'carburettor_ice' });
    const { left, right } = await e.magnetoCheck();
    expect(left.drop).toBe(right.drop);
    expect(left.drop).toBeLessThan(125);
  });
  it('a wrong repair costs hours and a right one closes the job', () => {
    const e = engine({ kind: 'fouled_plug', cylinder: 1, position: 'top' });
    expect(e.repair({ action: 'overhaul_cylinder', cylinder: 1 }).cured).toBe(false);
    expect(e.snapshot().job).toMatchObject({ solved: false, hours: 14 });
    expect(e.repair({ action: 'replace_spark_plug', cylinder: 1, position: 'top' }).cured).toBe(true);
    expect(e.snapshot().job).toMatchObject({ solved: true, hours: 14.5 });
    expect(() => e.repair({ action: 'replace_spark_plug', cylinder: 1, position: 'top' })).toThrow();
  });
});
