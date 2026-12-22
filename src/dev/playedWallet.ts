import type { ChatMessage, ToolCall, WalletChatParams } from '@tensorpass/aiconnect';

// A stand-in for AI Wallet, for development only: a few rules in place of a model. It reads the tools' real results, so
// it exercises the same loop, approval card and simulation a visitor's model does. The production build leaves it out.

type Step = { say: string } | { call: [string, Record<string, unknown>] };

function next(messages: ChatMessage[]): Step {
  const from = messages.findLastIndex((m) => m.role === 'user');
  const results = messages.slice(from).filter((m) => m.role === 'tool');
  const read = (name: string) => {
    const found = results.findLast((m) => m.name === name);
    if (!found) return null;
    // The SDK's guards wrap each result in an envelope that marks it as data.
    const text = String(found.content);
    try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return { refused: text }; }
  };
  const question = JSON.stringify(messages[from]?.content ?? '');
  const count = results.length;

  if (!/fault|fix/i.test(question)) {
    const tour: Step[] = [
      { call: ['hold_crank', { angle: 35 }] },
      { call: ['look_at', { part: 'piston', cylinder: 1, note: 'Pushed out by burning gas' }] },
      { say: 'Cylinder 1 is on its **power stroke**. Both valves are shut and the burning charge drives the piston towards the crank. Half a turn from now cylinder 3 does the same.' },
    ];
    return tour[Math.min(count, 2)];
  }

  const repair = read('repair');
  if (repair) {
    return { say: repair.fault_gone ? 'That was it. Start the engine and run the magneto check again to prove it.' : 'Understood. Tell me what you would rather check first.' };
  }
  const check = read('magneto_check');
  if (!check) return { call: ['magneto_check', {}] };
  const propose = (args: Record<string, unknown>, look: Record<string, unknown>): Step =>
    (read('look_at') ? { call: ['repair', args] } : { call: ['look_at', look] });

  for (const side of ['left', 'right'] as const) {
    if (check[side].stopped) {
      return propose({ action: 'replace_magneto', side, evidence: `The engine stops on the ${side} magneto and runs on the other.` },
        { part: 'magneto', side, note: 'No spark from this one' });
    }
  }
  const cold = [1, 2, 3, 4].find((c) => check.both.egt[`cylinder_${c}`] < check.both.egt.cylinder_1 - 250 || check.both.egt[`cylinder_${c}`] < check.both.egt.cylinder_2 - 250);
  if (cold) {
    const compression = read('inspect');
    if (!compression) return { call: ['inspect', { check: 'compression' }] };
    return propose({ action: 'overhaul_cylinder', cylinder: cold, evidence: `Cylinder ${cold} holds ${compression.psi_held_of_80?.[`cylinder_${cold}`]} of 80 psi and leaks into the exhaust.` },
      { part: 'exhaust_valve', cylinder: cold, note: 'Leaks when it should seal' });
  }
  for (const side of ['left', 'right'] as const) {
    if (check[side].runs === 'rough') {
      const plugs = read('inspect');
      if (!plugs) return { call: ['inspect', { check: 'spark_plugs' }] };
      for (const cylinder of [1, 2, 3, 4]) for (const position of ['top', 'bottom']) {
        if (/lead/.test(plugs[`cylinder_${cylinder}`]?.[position]?.found ?? '')) {
          return propose({ action: 'replace_spark_plug', cylinder, position, evidence: `Cylinder ${cylinder} goes cold on the ${side} magneto, and its ${position} plug is bridged with lead.` },
            { part: 'spark_plug', cylinder, position, note: 'Bridged with lead' });
        }
      }
    }
    if (check[side].drop > 125) {
      return propose({ action: 'retime_magneto', side, evidence: `The ${side} magneto drops ${check[side].drop} rpm but stays smooth, so every plug fires late.` },
        { part: 'magneto', side, note: 'Fires too late' });
    }
  }
  const smoke = read('inspect');
  if (!smoke) return { call: ['inspect', { check: 'induction_smoke' }] };
  const leak = [1, 2, 3, 4].find((c) => /smoke/.test(smoke[`cylinder_${c}`] ?? ''));
  if (leak) {
    return propose({ action: 'replace_intake_gasket', cylinder: leak, evidence: `Smoke escapes at the intake flange of cylinder ${leak}.` },
      { part: 'intake_pipe', cylinder: leak, note: 'Draws in extra air here' });
  }
  return propose({ action: 'apply_carburettor_heat', evidence: 'Every cylinder is even and power is low, which leaves ice in the carburettor.' },
    { part: 'carburettor', note: 'Ice forms in the throat' });
}

export function playWallet() {
  const link = { connected: true, providerName: 'Played wallet', model: 'scripted' };
  let id = 0;
  Object.assign(window, {
    aiwallet: {
      isAIWallet: true, host: 'extension', onLink: () => () => undefined,
      request: async (method: string, params: unknown, onEvent?: (event: unknown) => void) => {
        if (method === 'status' || method === 'connect') return link;
        if (method !== 'chat') return {};
        onEvent?.({ kind: 'start', providerName: link.providerName, model: link.model });
        await new Promise((resolve) => setTimeout(resolve, 500));
        const step = next((params as WalletChatParams).messages);
        if ('say' in step) {
          onEvent?.({ kind: 'text', delta: step.say });
          return { message: { role: 'assistant', content: step.say }, finishReason: 'stop', model: link.model };
        }
        const call: ToolCall = { id: `played-${id += 1}`, name: step.call[0], arguments: step.call[1] };
        return { message: { role: 'assistant', content: '', toolCalls: [call] }, finishReason: 'toolCalls', model: link.model };
      },
    },
  });
}
