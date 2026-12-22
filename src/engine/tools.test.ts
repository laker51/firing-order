import { describe, expect, it } from 'vitest';
import { Engine } from './engine.ts';
import type { Fault } from './faults.ts';
import { EngineTools, TOOLS } from './tools.ts';

const open = (fault: Fault) => {
  const engine = new Engine(async () => {});
  engine.newJob(undefined, fault);
  return { engine, tools: new EngineTools(engine, async () => {}) };
};
const call = async (tools: EngineTools, name: string, args = {}) => JSON.parse(await tools.callTool(name, args));

describe('the instructor\'s tools', () => {
  it('never hand over the name of the fault', async () => {
    const faults: Fault[] = [
      { kind: 'fouled_plug', cylinder: 2, position: 'top' }, { kind: 'burnt_exhaust_valve', cylinder: 3 },
      { kind: 'dead_magneto', side: 'left' }, { kind: 'late_magneto', side: 'right' }, { kind: 'induction_leak', cylinder: 1 },
      { kind: 'carburettor_ice' },
    ];
    for (const fault of faults) {
      const { tools } = open(fault);
      const said = [
        await tools.callTool('read_instruments', {}), await tools.callTool('magneto_check', {}),
        await tools.callTool('inspect', { check: 'compression' }), await tools.callTool('look_at', { part: 'magneto', side: 'left' }),
      ].join(' ');
      expect(said).not.toContain(fault.kind);
      expect(said).not.toMatch(/"(fault|kind)"/);
    }
  });
  it('lead from the symptom to the repair of a fouled plug', async () => {
    const { tools, engine } = open({ kind: 'fouled_plug', cylinder: 2, position: 'bottom' });
    const check = await call(tools, 'magneto_check');
    expect(check.left.runs).toBe('rough');
    expect(check.right.runs).toBe('smooth');
    expect(check.left.egt.cylinder_2).toBeLessThan(500);
    const plugs = await call(tools, 'inspect', { check: 'spark_plugs' });
    expect(plugs.cylinder_2.bottom.found).toMatch(/lead/);
    const done = await call(tools, 'repair', { action: 'replace_spark_plug', cylinder: 2, position: 'bottom', evidence: 'cold on left' });
    expect(done.fault_gone).toBe(true);
    expect(engine.snapshot().job?.solved).toBe(true);
  });
  it('refuse arguments a model made up', async () => {
    const { tools } = open({ kind: 'carburettor_ice' });
    await expect(tools.callTool('look_at', { part: 'turbocharger' })).rejects.toThrow(/part must be/);
    await expect(tools.callTool('look_at', { part: 'piston', cylinder: 5 })).rejects.toThrow(/cylinder must be/);
    await expect(tools.callTool('set_controls', { throttle: 'full' })).rejects.toThrow(/throttle must be/);
    await expect(tools.callTool('repair', { action: 'replace_spark_plug', cylinder: 1 })).rejects.toThrow(/which plug/);
    await expect(tools.callTool('eject', {})).rejects.toThrow(/Unknown tool/);
  });
  it('mark as read only nothing that spends hours or changes the engine\'s condition', () => {
    const readOnly = TOOLS.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name);
    expect(readOnly).toEqual(['read_instruments', 'look_at', 'set_view', 'hold_crank']);
  });
});
