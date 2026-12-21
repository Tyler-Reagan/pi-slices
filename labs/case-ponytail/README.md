# Case: ponytail on top of vanilla pi

This uses the same prompt and fixture as [lab 1](../01-the-loop), with the ponytail extension loaded between the two tracers. Compare [`trace.html`](trace.html) with [lab 1's trace](../01-the-loop/trace.html), or switch scenarios in [`../index.html`](../index.html). The pi steps are the same; the purple layer is what ponytail adds.

What the trace shows ponytail doing in this run:
- **`before_agent_start`:** adds a `ponytail` section to the system prompt (1997 → 4881 chars). Pi's own sections are unchanged.
- **Commands:** registers 7 commands (`/ponytail`, `/ponytail-review`, ...). It adds no tools.
- **Nothing else changes what the model receives:** there is no change at `input`, `context`, `before_provider_request`, `tool_call` or `tool_result`.

The trace can't show handlers that only observe. Ponytail also listens to `input`, `session_start`, `agent_start`, `agent_end` and `session_tree` to track its mode and status line (`pi-extension/index.js:193-233`). For those, read the source.

## Re-run it yourself

```sh
cd labs/01-the-loop/fixture
rm -f ../../case-ponytail/trace.jsonl
PI_TRACE=../../case-ponytail/trace.jsonl pi -ne -ns -np --no-session --tools bash \
  -e ../../../tracer/first.ts \
  -e "$HOME/.pi/agent/npm/node_modules/@dietrichgebert/ponytail/pi-extension/index.js" \
  -e ../../../tracer/last.ts \
  -p "List the files in this directory using bash, then tell me how many there are."
cd ../../.. && node render/trace-to-html.mjs labs/case-ponytail/trace.jsonl labs/case-ponytail/trace.html
```
