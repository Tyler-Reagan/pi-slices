# pi-slices

Visual explanations of how the pi coding agent harness works, and of what extensions change.

Open [`labs/index.html`](labs/index.html) in a browser. It has two recorded scenarios: vanilla pi and billion-context only. There is no server or build step.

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
- `labs/case-billion-context/` — same prompt with only billion-context loaded; it registers `/acp` and `/acp-cache`, and its compression happens below pi's hook layer.
- `tracer/` — two pi extensions, `first.ts` and `last.ts`, that log the same hooks on either side of loaded extensions. Differences between the two are the extension layer. `format.mjs` is the compact, lossless trace format (content-addressed blobs plus `same: true` for unchanged last-phase events); `record.mjs` runs a command and renders it.
- `catalog/events.json` — one catalog of traced hooks and their renderer descriptors. Add a hook here; the tracer and renderer both read it.
- `render/` — the renderer. `sites/pi-1.10.0.json` cites where pi emits each event. `snapshot/pi-1.10.0/` is the read-only source used for citations.
- `docs/pi-harness-dissection/` — design notes and the breakdown this slice came from.

## Run

Open [`labs/index.html`](labs/index.html) in a browser. There is no server or build step.

To rebuild the generated pages from the committed traces:

```sh
node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html
node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html
node render/trace-to-html.mjs labs/case-billion-context/trace.jsonl labs/case-billion-context/trace.html
```

To record the two lab traces again, run from the shared fixture so the prompt sees `a.txt` and `b.txt`:

```sh
cd labs/01-the-loop/fixture

# Vanilla pi
node ../../../tracer/record.mjs ../trace.jsonl \
  "List the files in this directory using bash, then tell me how many there are." \
  --html ../trace.html

# Billion-context only
node ../../../tracer/record.mjs ../../case-billion-context/trace.jsonl \
  "List the files in this directory using bash, then tell me how many there are." \
  --ext "$HOME/.pi/agent/npm/node_modules/billion-context/dist/agent/billion-context.js" \
  --html ../../case-billion-context/trace.html
```

Requires `pi` on your `PATH` and an authenticated model. `record.mjs` sets `PI_TRACE` and runs pi with `-ne -ns -np --no-session --tools bash` around `first.ts`, any `--ext` extensions, and `last.ts`. Use `-- <pi args>` for anything else:

```sh
node tracer/record.mjs out.jsonl "your prompt" --ext path/to/extension.js --html out.html
```

Load extensions between `first.ts` and `last.ts`. `-ne -ns -np` disables your installed extensions, skills, and prompt templates so the baseline is vanilla pi. The tracer only sees what passes through hooks; observing listeners, extension state, and transport-layer interception don't appear in the layer. Traces use format v1; traces without a v1 header are rejected.

## Test

```sh
node --test render/render.test.mjs tracer/tracer.test.mjs
```
