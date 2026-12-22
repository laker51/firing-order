import type { ToolDefinition, ToolSource } from '@tensorpass/aiconnect';
import { CYLINDERS, cylinderAngle, strokeOf, type Cylinder } from './cycle.ts';
import { INSPECTIONS, PARTS, type Engine, type Inspection, type Part, type Pointer } from './engine.ts';
import { describeRepair, REPAIRS, type Repair, type RepairAction } from './faults.ts';
import type { Magnetos } from './performance.ts';

export const INSTRUCTOR = `You are the instructor beside a sectioned four cylinder aircraft engine that the visitor sees in 3D. You run the engine with your tools.

How to teach
- Act first, then talk. Point at the part you are about to explain with look_at, and give it a note of at most eight words.
- To explain a moment of the cycle, hold the crank there with hold_crank. Start the engine again when you are done.
- Keep each answer under 90 words, in plain language, in the visitor's language. Explain a term the first time you use it.
- Speak of cylinders by number. Odd ones are on the pilot's right, even ones on the left, 1 and 2 at the propeller.

How to troubleshoot
- Never guess a reading. Every number you mention comes from a tool result of this conversation.
- You are not told the fault. Reason from the symptom, choose the cheapest check that separates the causes left, and say what you expect before you run it.
- Let the visitor think: after a check, ask what they make of it, unless they asked you to just fix it.
- One magneto rough points at a plug it fires. A smooth drop over 125 rpm points at timing. A cold cylinder on both magnetos points at compression. Rough only at idle points at an air leak. Power that fades on a damp day points at ice.
- Call repair only when the evidence names one part. The visitor approves or refuses it.

This is a teaching model of a generic engine. If the visitor asks about work on a real aircraft, send them to the maintenance manual and a licensed mechanic.`;

const cylinder = { type: 'integer', enum: [1, 2, 3, 4], description: 'Cylinder number' };
const side = { type: 'string', enum: ['left', 'right'], description: 'Which magneto, from the pilot\'s seat' };
const position = { type: 'string', enum: ['top', 'bottom'], description: 'Which spark plug of the cylinder' };
const object = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false });
const reads = { readOnlyHint: true };

export const TOOLS: ToolDefinition[] = [
  {
    name: 'read_instruments', annotations: reads, inputSchema: object({}),
    description: 'Reads the panel: rpm, exhaust gas and cylinder head temperature of each cylinder, lever positions, the crank angle, the stroke each cylinder is on, and the open job.',
  },
  {
    name: 'look_at', annotations: reads,
    description: 'Turns the camera to a part, lights it up and pins a short note on it. Use it whenever you mention a part.',
    inputSchema: object({
      part: { type: 'string', enum: PARTS }, cylinder, side, position,
      note: { type: 'string', description: 'At most eight words, shown on the part' },
    }, ['part']),
  },
  {
    name: 'set_view', annotations: reads,
    description: 'Opens or closes the section cut, and takes the engine apart along its axes. Leave out what should stay.',
    inputSchema: object({
      sectioned: { type: 'boolean' },
      apart: { type: 'number', minimum: 0, maximum: 1, description: '0 is assembled, 1 is fully apart' },
    }),
  },
  {
    name: 'hold_crank', annotations: reads,
    description: 'Shuts the engine down and holds the crank at an angle of the 720 degree cycle, so one moment can be looked at. 0 is cylinder 1 at the top of its compression stroke; 1, 3, 2 and 4 fire at 0, 180, 360 and 540.',
    inputSchema: object({ angle: { type: 'number', minimum: 0, maximum: 720 } }, ['angle']),
  },
  {
    name: 'set_controls',
    description: 'Moves the levers and starts or stops the engine. Returns the readings once the engine has settled.',
    inputSchema: object({
      engine: { type: 'string', enum: ['start', 'stop'] },
      throttle: { type: 'number', minimum: 0, maximum: 100, description: 'Percent. 0 is idle, 50 is the run up' },
      mixture: { type: 'number', minimum: 0, maximum: 100, description: 'Percent. 100 is full rich' },
      magnetos: { type: 'string', enum: ['off', 'right', 'left', 'both'] },
      carburettor_heat: { type: 'boolean' },
    }),
  },
  {
    name: 'magneto_check',
    description: 'Runs the engine up and switches to each magneto in turn, as before a flight. Takes about ten seconds. Returns rpm, drop, smoothness and exhaust temperatures. The limit is a 125 rpm drop.',
    inputSchema: object({}),
  },
  {
    name: 'inspect',
    description: 'Shuts the engine down and does one workshop check. It costs workshop hours, so choose the one that tells the most. compression 1 h, spark_plugs 1.5 h, magneto_timing 0.75 h, induction_smoke 0.5 h.',
    inputSchema: object({ check: { type: 'string', enum: INSPECTIONS } }, ['check']),
  },
  {
    name: 'repair', title: 'Repair the engine', annotations: { destructiveHint: true },
    description: 'Asks the visitor to approve one repair, then does it and says whether the fault is gone. Name the part exactly: a plug needs cylinder and position, a magneto needs side, a cylinder or gasket needs cylinder.',
    inputSchema: object({
      action: { type: 'string', enum: REPAIRS }, cylinder, side, position,
      evidence: { type: 'string', description: 'The readings that point here, in one sentence for the visitor' },
    }, ['action', 'evidence']),
  },
];

const oneOf = <T,>(list: readonly T[], value: unknown, name: string): T => {
  if (!list.includes(value as T)) throw new Error(`${name} must be one of ${list.join(', ')}.`);
  return value as T;
};
const optional = <T,>(list: readonly T[], value: unknown, name: string) =>
  (value === undefined || value === null ? undefined : oneOf(list, value, name));
const number = (value: unknown, low: number, high: number, name: string) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < low || n > high) throw new Error(`${name} must be a number from ${low} to ${high}.`);
  return n;
};

// The model fills these in, so each one is checked as if a stranger had typed it.
export function repairFrom(args: Record<string, unknown>): Repair {
  return {
    action: oneOf<RepairAction>(REPAIRS, args.action, 'action'), cylinder: optional<Cylinder>(CYLINDERS, args.cylinder, 'cylinder'),
    side: optional(['left', 'right'] as const, args.side, 'side'),
    position: optional(['top', 'bottom'] as const, args.position, 'position'),
  };
}

function panel(engine: Engine) {
  const { controls, running, crank, held, job } = engine.snapshot();
  const settled = engine.settled();
  return {
    running, rpm: Math.round(settled.rpm), smooth: !running ? undefined : settled.roughness > 0.5 ? 'rough' : settled.roughness > 0.15 ? 'uneven' : 'smooth',
    cylinders: Object.fromEntries(CYLINDERS.map((c) => [c, {
      exhaust_f: Math.round(settled.egt[c]), head_f: Math.round(settled.cht[c]),
      ...(running ? {} : { stroke: strokeOf(crank, c), degrees_after_firing_top: Math.round(cylinderAngle(crank, c)) }),
    }])),
    controls: {
      throttle: Math.round(controls.throttle * 100), mixture: Math.round(controls.mixture * 100), magnetos: controls.magnetos,
      carburettor_heat: controls.carburettorHeat,
    },
    crank_held_at: held ? Math.round(crank) : undefined,
    job: job ? { pilot_wrote: job.complaint, hours_spent: job.hours, signed_off: job.solved } : 'none open',
  };
}

export class EngineTools implements ToolSource {
  private readonly engine: Engine;
  private readonly settle: () => Promise<void>;

  constructor(engine: Engine, settle = () => new Promise<void>((resolve) => setTimeout(resolve, 1800))) {
    this.engine = engine;
    this.settle = settle;
  }

  async listTools() { return TOOLS; }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    return JSON.stringify(await this.run(name, args));
  }

  private async run(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { engine } = this;
    if (engine.snapshot().checking) throw new Error('A magneto check is running. Wait for its result.');
    switch (name) {
      case 'read_instruments': return panel(engine);
      case 'look_at': {
        const pointer: Pointer = {
          part: oneOf<Part>(PARTS, args.part, 'part'), cylinder: optional<Cylinder>(CYLINDERS, args.cylinder, 'cylinder'),
          side: optional(['left', 'right'] as const, args.side, 'side'),
          position: optional(['top', 'bottom'] as const, args.position, 'position'),
          note: typeof args.note === 'string' ? args.note.slice(0, 80) : undefined,
        };
        // The top plugs and the lid are cut away in the section view.
        if (pointer.part === 'spark_plug') engine.view({ sectioned: pointer.position === 'bottom' });
        else if (!['magneto', 'carburettor', 'oil_sump', 'exhaust_pipe', 'intake_pipe'].includes(pointer.part)) engine.view({ sectioned: true });
        engine.point(pointer);
        return { shown: pointer.part, cylinder: pointer.cylinder, side: pointer.side, position: pointer.position };
      }
      case 'set_view':
        engine.view({
          sectioned: typeof args.sectioned === 'boolean' ? args.sectioned : undefined,
          exploded: args.apart === undefined ? undefined : number(args.apart, 0, 1, 'apart'),
        });
        return { sectioned: engine.snapshot().sectioned, apart: engine.snapshot().exploded };
      case 'hold_crank':
        engine.holdAt(number(args.angle, 0, 720, 'angle'));
        return panel(engine);
      case 'set_controls': {
        engine.setControls({
          ...(args.throttle === undefined ? {} : { throttle: number(args.throttle, 0, 100, 'throttle') / 100 }),
          ...(args.mixture === undefined ? {} : { mixture: number(args.mixture, 0, 100, 'mixture') / 100 }),
          ...(args.magnetos === undefined ? {} : { magnetos: oneOf<Magnetos>(['off', 'right', 'left', 'both'], args.magnetos, 'magnetos') }),
          ...(args.carburettor_heat === undefined ? {} : { carburettorHeat: args.carburettor_heat === true }),
        });
        if (args.engine === 'stop') engine.stop();
        const refusal = args.engine === 'start' ? engine.start() : null;
        if (refusal) throw new Error(refusal);
        await this.settle();
        return panel(engine);
      }
      case 'magneto_check': return engine.magnetoCheck();
      case 'inspect': return engine.inspect(oneOf<Inspection>(INSPECTIONS, args.check, 'check'));
      case 'repair': {
        const { cured, text } = engine.repair(repairFrom(args));
        return { done: text, fault_gone: cured, hours_spent: engine.snapshot().job?.hours };
      }
      default: throw new Error(`Unknown tool ${name}.`);
    }
  }
}

const spoken = (part: string) => part.replaceAll('_', ' ');

export function describePointer(p: Pointer): string {
  const own = [p.position, p.side].filter(Boolean).join(' ');
  const name = p.part === 'cylinder' ? `Cylinder ${p.cylinder ?? ''}` : `${own} ${spoken(p.part)}${p.cylinder ? `, cylinder ${p.cylinder}` : ''}`;
  const text = name.trim();
  return text[0].toUpperCase() + text.slice(1);
}

// What the visitor reads beside an answer for each thing the instructor did.
export function describeCall(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'read_instruments': return 'Read the instruments';
    case 'look_at': return `Pointed at: ${describePointer(args as unknown as Pointer).toLowerCase()}`;
    case 'set_view': return args.apart ? 'Took the engine apart' : args.apart === 0 ? 'Put the engine together' : 'Changed the view';
    case 'hold_crank': return `Held the crank at ${Math.round(Number(args.angle))}°`;
    case 'set_controls':
      return args.engine === 'start' ? 'Started the engine' : args.engine === 'stop' ? 'Stopped the engine' : 'Moved the levers';
    case 'magneto_check': return 'Ran a magneto check';
    case 'inspect': return `Inspected: ${spoken(String(args.check))}`;
    case 'repair':
      try { return describeRepair(repairFrom(args)); } catch { return 'Proposed a repair'; }
    default: return spoken(name);
  }
}
