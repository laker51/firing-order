# Firing Order

A sectioned aircraft engine in the browser. You can run it, stop it at any degree, take it apart, and ask an instructor who works the same levers you do. The instructor is the visitor's own ChatGPT, Claude or Gemini account, through [AI Connect](https://github.com/tensorpass/aiconnect).

Press **Give me a fault** and the page hides one defect in the engine. The pilot's note gives the symptom. You and the instructor find the cause.

I trained as an aircraft mechanic before I built websites, so I picked something I know from the inside.

![The engine cut open, with the instructor pointing at a piston](docs/screenshot.jpg)

## Why an engine

Most site assistants answer questions beside the page. This one has something to do on it:

- **It acts on what you see.** It holds the crank at 35 degrees, lights up a valve and pins a note on it.
- **It cannot make up a reading.** The numbers come from a simulation in the page, through tools.
- **It is not told the answer.** The page draws the fault, no tool returns it, and a test checks that. The model has to reason from the same evidence as you.
- **It needs your signature.** Looking and measuring run at once. A repair waits on a red tag until you approve it.

Everything works by hand too, with no AI account.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:4620 with [AI Wallet](https://tensorpass.app/wallet) in the browser. To see the tool loop without an account, open http://localhost:4620/?played, where a short script stands in for the model. That mode exists only in development.

For visitors without the wallet, put your site key in `.env.local`:

```
VITE_TENSORPASS_SITE_KEY=tpk_...
```

`npm test` runs the tests and `npm run build` writes a static site to `dist`.

## How it uses AI Connect

| Piece | Where |
| --- | --- |
| Eight tools that run in the page, as a `ToolSource` with no MCP server | `src/engine/tools.ts` |
| `useAiChat` with an interface of its own | `src/ui/Instructor.tsx` |
| Tool approval: an `ask` rule for `repair`, `allow` for the rest | `src/ui/Instructor.tsx` |
| Arguments checked before they reach the engine, since a model wrote them | `src/engine/tools.ts` |

The levers on the page and the instructor's tools call the same methods of one `Engine` class, so neither can do something the other cannot.

## The engine

A flat four with direct drive, firing 1, 3, 2, 4. It is generic, with valve timing and spark advance typical of a 320 cubic inch carburetted engine. All of it is geometry written in code with three.js. The red faces are where the casting is cut, as on a museum engine.

Six kinds of fault can be drawn: a fouled plug, a burnt exhaust valve, a dead magneto, a magneto that fires late, an induction leak and carburettor ice. Each one shows on the instruments the way a mechanic would expect. A fouled plug is cold and rough on one magneto only. A burnt valve is cold on both. A late magneto drops too far but stays smooth.

It is a teaching model. Do not use it to work on a real aircraft.

## Licence

MIT. Built with Claude Code.
