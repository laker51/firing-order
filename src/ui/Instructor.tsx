import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ApprovalPolicy } from '@tensorpass/aiconnect';
import { ConnectButton, useAiChat, type ToolActivity } from '@tensorpass/aiconnect-react';
import type { Engine } from '../engine/engine.ts';
import { REPAIR_HOURS } from '../engine/faults.ts';
import { describeCall, EngineTools, INSTRUCTOR, repairFrom } from '../engine/tools.ts';
import { useEngine } from './hooks.ts';
import { hours } from './Job.tsx';

// Looking and measuring runs at once. A repair always waits for the visitor.
const APPROVAL: ApprovalPolicy = { mode: 'ask', rules: [{ tool: 'repair', effect: 'ask' }, { tool: '*', effect: 'allow' }] };

const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*)/).map((piece, i) => (piece.startsWith('**') ? <strong key={i}>{piece.slice(2, -2)}</strong> : piece));

function Answer({ text }: { text: string }) {
  return (
    <div className="answer">
      {text.trim().split(/\n{2,}/).map((block, i) => {
        const lines = block.split('\n');
        if (lines.every((line) => /^\s*([-*]|\d+\.)\s/.test(line))) {
          return <ul key={i}>{lines.map((line, n) => <li key={n}>{inline(line.replace(/^\s*([-*]|\d+\.)\s/, ''))}</li>)}</ul>;
        }
        return <p key={i}>{inline(block.replace(/^#+\s/, ''))}</p>;
      })}
    </div>
  );
}

function RepairTag({ activity }: { activity: ToolActivity }) {
  const { call, decide } = activity;
  let price = '';
  try { price = hours(REPAIR_HOURS[repairFrom(call.arguments).action]); } catch { /* the tool will refuse it with a reason */ }
  return (
    <div className="tag" role="group" aria-label="Repair waiting for your approval">
      <h3>{describeCall(call.name, call.arguments)}</h3>
      <p>{String(call.arguments.evidence ?? '')}</p>
      {price ? <p className="price">{price} of work</p> : null}
      <div className="row">
        <button type="button" onClick={() => decide?.('approve')}>Approve repair</button>
        <button type="button" className="quiet" onClick={() => decide?.('decline')}>Not yet</button>
      </div>
    </div>
  );
}

function Activity({ activity }: { activity: ToolActivity }) {
  const status = activity.approval?.status;
  if (status === 'pending') return <RepairTag activity={activity} />;
  const ending = status === 'declined' || status === 'expired' ? ', not approved' : '';
  return <p className={activity.result === null && !ending ? 'did busy' : 'did'}>{describeCall(activity.call.name, activity.call.arguments)}{ending}</p>;
}

export function Instructor({ engine }: { engine: Engine }) {
  const tools = useMemo(() => new EngineTools(engine), [engine]);
  const { job } = useEngine(engine);
  const chat = useAiChat({ system: INSTRUCTOR, tools, approval: APPROVAL });
  const [question, setQuestion] = useState('');
  const talk = useRef<HTMLDivElement>(null);
  useEffect(() => { talk.current?.scrollTo({ top: talk.current.scrollHeight }); }, [chat.turns]);

  const ask = (text: string) => {
    if (!text.trim() || chat.busy) return;
    setQuestion('');
    void chat.send(text);
  };
  const ideas = job && !job.solved
    ? ['Help me find the fault, one step at a time', 'Find it and fix it']
    : ['Walk me through one full cycle', 'Why does each cylinder have two spark plugs?', 'What does a dead cylinder sound like?'];

  return (
    <section className="instructor" aria-label="Instructor">
      <div className="talk" aria-live="polite" ref={talk}>
        {chat.turns.length === 0 ? (
          <div className="welcome">
            <h2>Ask the instructor</h2>
            <p>It can start the engine, stop it at any degree, point at parts and work through a fault with you.</p>
            {chat.answering ? null : (
              <>
                <p>The answers come from your own ChatGPT, Claude or Gemini account. This page never sees your password or key.</p>
                <ConnectButton className="connect" />
              </>
            )}
          </div>
        ) : null}
        {chat.turns.map((turn, i) => (
          <article key={i} className="turn">
            <p className="question">{turn.question}</p>
            {turn.tools.map((activity) => <Activity key={activity.call.id} activity={activity} />)}
            {turn.answer ? <Answer text={turn.answer} /> : null}
            {turn.stopped ? <p className="did">Stopped</p> : null}
          </article>
        ))}
        {chat.error ? <p role="alert" className="error">{chat.error}</p> : null}
      </div>
      {chat.answering ? (
        <>
          {chat.busy ? null : (
            <div className="ideas">
              {ideas.map((idea) => <button type="button" key={idea} onClick={() => ask(idea)}>{idea}</button>)}
              {chat.turns.length > 0 ? <button type="button" className="quiet" onClick={chat.reset}>Clear the conversation</button> : null}
            </div>
          )}
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); ask(question); }}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about the engine" aria-label="Your question" />
            {chat.busy ? <button type="button" onClick={chat.stop}>Stop</button> : <button type="submit" disabled={!question.trim()}>Ask</button>}
          </form>
        </>
      ) : null}
    </section>
  );
}
