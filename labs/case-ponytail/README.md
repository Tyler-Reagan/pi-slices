# Case: ponytail on top of vanilla pi

This uses the same prompt and fixture as [lab 1](../01-the-loop), with the ponytail extension loaded between the two tracers. Compare [`trace.html`](trace.html) with [lab 1's trace](../01-the-loop/trace.html), or switch scenarios in [`../index.html`](../index.html). The pi steps are the same; the purple layer is what ponytail adds.

What the trace shows ponytail doing in this run:
- **`before_agent_start`:** adds a `ponytail` section to the system prompt (1997 → 4881 chars). Pi's own sections are unchanged.
- **Commands:** registers 7 commands (`/ponytail`, `/ponytail-review`, ...). It adds no tools.
- **Nothing else changes what the model receives:** there is no change at `input`, `context`, `before_provider_request`, `tool_call` or `tool_result`.

What the trace cannot show here: handlers that only observe, and effects below the hook layer. Ponytail also listens to `input`, `session_start`, `agent_start`, `agent_end` and `session_tree` to track its mode and status line (`pi-extension/index.js:193-233`); for those, read the source. The purple layer records only hook-visible mutations on captured events, so no layer change at `input`, `context`, `before_provider_request`, `tool_call`, or `tool_result` means no such mutation — not that ponytail did nothing. See [`../01-the-loop/GAPS.md`](../01-the-loop/GAPS.md) for the full list.

## Re-run it yourself

From the repository root:

```sh
node tracer/record.mjs --scenario case-ponytail
```

This replays offline by default: model replies come from `replay.json`, so the run is deterministic and needs no model call or network, while still loading the ponytail extension between the tracers. It rewrites `trace.jsonl`, `trace.html`, and `labs/index.html` from the prompt, fixture directory, tools, extension path, and `replay.json` in `labs/scenarios.json`. To record against the model instead, pass `--live`.
