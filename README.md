# pi-slices

Visual explanations of how the pi coding agent harness works, and of what extensions change.

Open [`labs/index.html`](labs/index.html) in a browser. It has five recorded scenarios: vanilla pi, ponytail, discovery, Anthropic wire format, and an authoring exercise. There is no server or build step.

Each scenario shows the same harness timeline (pick a scenario from the header dropdown):

1. Your prompt arrives (`input`).
2. Pi builds the system prompt (`before_agent_start`).
3. Pi assembles the context (`context`, `context_with_system`).
4. Pi builds the provider request (`before_provider_request`).
5. The model replies.
6. Pi runs tool calls (`tool_call`, `tool_result`).
7. The turn ends and the loop decides whether to go again (`turn_end`, `agent_before_settle`).

At every step the inspector explains the concept, shows what the recorded run actually did, links the pi 1.10.0 source line that does it, and marks in purple what extensions changed. Click any stage in the timeline to inspect it, or use the prev/next buttons and arrow keys.

## What's here

- `labs/index.html` — scenario explorer built from the committed traces.
- `labs/01-the-loop/` — vanilla pi, one bash call, two requests.
- `labs/case-ponytail/` — same prompt with the ponytail extension loaded; it adds a `ponytail` system prompt section and seven commands.
- `labs/02-discovery/` — the `/brief` prompt template expands, and pi discovers `AGENTS.md`, a project skill, and a prompt template before the run starts.
- `labs/03-anthropic-wire/` — the lab 1 prompt through `opencode-go/claude-haiku-5-5` (Anthropic messages): top-level `system`, `tool_use`/`tool_result` blocks, and unchanged canonical context.
- `labs/04-extension-authoring/` — a ~40-line extension with a `count_words` tool, a `/count` command, and a `tool_result` hook; includes guided edit-and-rerun exercises.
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
node render/trace-to-html.mjs labs/case-ponytail/trace.jsonl labs/case-ponytail/trace.html
node render/trace-to-html.mjs labs/02-discovery/trace.jsonl labs/02-discovery/trace.html
node render/trace-to-html.mjs labs/03-anthropic-wire/trace.jsonl labs/03-anthropic-wire/trace.html
node render/trace-to-html.mjs labs/04-extension-authoring/trace.jsonl labs/04-extension-authoring/trace.html
```

To regenerate the lab traces from the repository root:

```sh
# all scenarios: trace.jsonl, trace.html, and labs/index.html
node tracer/record.mjs --scenario all

# or just one scenario
node tracer/record.mjs --scenario 01-the-loop
```

Each entry in `labs/scenarios.json` holds its prompt, fixture directory, tools, extension paths, optional `record.discovery` flag, optional `record.model`, and a `record.replay` fixture path under `record`. `record.model` adds `--model <value>` to live runs; replay uses the fixture's model and fails before spawning if `record.model` disagrees with the fixture's `provider/model`. Recording runs pi from the fixture directory, renders the trace's `.html` page, and rebuilds `labs/index.html`.

By default a scenario **replays offline**: model replies come from the committed `replay.json` fixture, so the run is deterministic and needs no model authentication or network. Pass `--live` to record against the model instead (the answer will differ; a scenario's `record.model` chooses the model), or `--replay <path>` to use another fixture. Replay runs pi with `-e tracer/replay.ts --offline --model <provider>/<model>` and sets `PI_REPLAY` to the fixture; live runs use the scenario's `record.model` when set. Replay re-emits the recorded `before_provider_request` payload and assistant messages verbatim — it does not recompute the wire conversion or reproduce chunk timing — and it still runs the real pi loop, tools, and tracer. A `--live` run is a new sample: model prose and tool choice may differ from the committed trace, so refresh the replay fixture and answer key if its facts change. Build a fixture from a committed trace with `node tracer/extract-replay.mjs labs/<lab>/trace.jsonl`.

Requires `pi` on your `PATH`; `--live` also needs an authenticated model. `record.mjs` sets `PI_TRACE` and runs pi with `-ne -ns -np -nc --no-session --tools bash` around `first.ts`, any `--ext` extensions, and `last.ts`. Use `-- <pi args>` for anything else:

```sh
node tracer/record.mjs out.jsonl "your prompt" --ext path/to/extension.js --html out.html
```

Load extensions between `first.ts` and `last.ts`. `-ne -ns -np -nc` disables your installed extensions, skills, prompt templates, and context files so the baseline is vanilla pi. The tracer only sees what passes through hooks; observing listeners, extension state, and transport-layer interception don't appear in the layer. Traces use format v1; traces without a v1 header are rejected.

### Discovery scenarios

A scenario entry can set `record.discovery: true` to let pi discover project resources before the prompt runs. Instead of the default `-ns -np -nc` isolation, `record.mjs` runs pi with `-ne -a --no-session`: skills, prompt templates, and context files load, and `-a` trusts the fixture's `.pi` and `.agents` files so they load without a prompt. The `resources_discover` event is captured and rendered in the session card. Lab 02 (`labs/02-discovery/`) is the example; its fixture is `AGENTS.md`, `.agents/skills/demo/SKILL.md`, and `.pi/prompts/brief.md`, and its prompt is `/brief`. Discovery also loads the recording machine's global skills and templates, so answer-key assertions check that the fixture resources are present rather than that the loadout is exactly those.

### Create a new lab

```sh
node tracer/record.mjs --new-lab my-lab --prompt "list the files"
```

This creates `labs/my-lab/` with a default `fixture/`, records the prompt through both tracers, renders `labs/my-lab/trace.html`, appends the lab to `labs/scenarios.json`, and rebuilds `labs/index.html`. Options: `--fixture <dir>` records from an existing directory instead of creating a default fixture, `--ext <path>` loads an extension between the tracers (repeatable), `--tools <name>` sets the tool (default `bash`), and `--manifest <path>` uses a different manifest (default `labs/scenarios.json`). The id must be lowercase letters, digits, and single hyphens. Everything is validated before anything is written; if recording or rendering fails, the manifest is left unchanged and any directory the command created is removed (a `--fixture` directory you point at is never deleted).

To diff two traces (or two `labs/scenarios.json` scenario ids) as a plain-text report:

```sh
node tracer/diff.mjs 01-the-loop case-ponytail
```

Each argument is a scenario id (from `labs/scenarios.json`) or a path to a `.jsonl` trace. Pass `--manifest path` to use a different manifest. The report prints to stdout only and exits `0` when the traces match, `1` when they differ, and `2` on error.

## Test

```sh
node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs
```
