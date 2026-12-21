# pi-slices

Visual explanations of how the pi coding agent harness works, and of what extensions change.

Open [`labs/index.html`](labs/index.html) in a browser. It has three recorded scenarios: vanilla pi, ponytail, and a guard extension that blocks a tool call.

Each scenario shows the same harness map:

1. Your prompt arrives (`input`).
2. Pi builds the system prompt (`before_agent_start`).
3. Pi assembles the context (`context`, `context_with_system`).
4. Pi builds the provider request (`before_provider_request`).
5. The model replies.
6. Pi runs tool calls (`tool_call`, `tool_result`).
7. The turn ends and the loop decides whether to go again (`turn_end`, `agent_before_settle`).

At every step the page explains the concept, shows what the recorded run actually did, links the pi 1.10.0 source line that does it, and marks in purple what extensions changed. Click any step in the map to jump to it.

## What's here

- `labs/index.html` — scenario explorer built from the committed traces.
- `labs/01-the-loop/` — vanilla pi, one bash call, two requests.
- `labs/case-ponytail/` — same run with ponytail; it adds a system prompt section and commands.
- `labs/case-guard/` — an extension that blocks `rm` and rewrites a tool result.
- `tracer/` — two pi extensions, `first.ts` and `last.ts`, that log the same hooks on either side of loaded extensions. Differences between the two are the extension layer.
- `render/` — the renderer. `events.json` describes each event; `sites/pi-1.10.0.json` cites where pi emits it. `snapshot/pi-1.10.0/` is the read-only source used for citations.
- `docs/pi-harness-dissection/` — design notes and the breakdown this slice came from.

## Re-render

```sh
node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html
node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html
```

## Re-record a trace

Each lab's README has the exact command. Short version:

```sh
PI_TRACE=out.jsonl pi -ne -ns -np --no-session --tools bash \
  -e tracer/first.ts -e path/to/extension.js -e tracer/last.ts \
  -p "..."
```

Load extensions between `first.ts` and `last.ts`. `-ne -ns -np` disables your installed extensions, skills, and prompt templates so the baseline is vanilla pi. The tracer only sees what passes through hooks; observing listeners and extension internal state don't appear in the layer.

## Test

```sh
node --test render/render.test.mjs
```
