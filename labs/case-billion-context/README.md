# Case: billion-context only

Same fixture and prompt as [lab 1](../01-the-loop), with only
`billion-context` loaded between the two tracers:

```sh
~/.pi/agent/npm/node_modules/billion-context/dist/agent/billion-context.js
```

Compare [`trace.html`](trace.html) with [lab 1's trace](../01-the-loop/trace.html), or switch scenarios in [`../index.html`](../index.html).

What the trace shows in this run:
- **Commands:** registers `/acp` and `/acp-cache` from the extension.
- **Tool loadout:** no tools added; `bash` remains the only tool.
- **No hook-level changes:** every `first`/`last` payload pair is unchanged. This short run never triggers compression, and billion-context's compression intercepts provider traffic below pi's hook layer, so the hook trace cannot see it.

## Re-run it yourself

```sh
cd labs/01-the-loop/fixture
rm -f ../../case-billion-context/trace.jsonl
PI_TRACE=../../case-billion-context/trace.jsonl pi -ne -ns -np --no-session --tools bash \
  -e ../../../tracer/first.ts \
  -e "$HOME/.pi/agent/npm/node_modules/billion-context/dist/agent/billion-context.js" \
  -e ../../../tracer/last.ts \
  -p "List the files in this directory using bash, then tell me how many there are."
cd ../../.. && node render/trace-to-html.mjs labs/case-billion-context/trace.jsonl labs/case-billion-context/trace.html
```
