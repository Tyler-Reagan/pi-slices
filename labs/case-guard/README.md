# Case: an extension that stops pi

Same fixture as [lab 1](../01-the-loop), with [`guard.ts`](guard.ts) loaded between the two tracers. The model is asked to `rm` a file and then `ls`. Open [`trace.html`](trace.html).

What the trace shows:
- **`tool_call` for `rm junk.tmp`:** the guard blocks it. Pi stops at the first handler that blocks, so `tracer/last.ts` never logs that call. The step gets the layer "an extension stopped it here", and the gaps footer lists the call as unpaired (1 first, 0 last).
- **`tool_call` for `ls`:** it pairs with its own last record by `toolCallId`, not with the blocked call's.
- **`tool_result` for `ls`:** the guard appends `[checked by guard]`, shown as `.content.1: added`.
- The model still ran `ls`, and `junk.tmp` survived.

The gap is expected here: an unpaired call is how a block appears in the trace.

```sh
cd labs/01-the-loop/fixture
echo junk > junk.tmp
rm -f ../../case-guard/trace.jsonl
PI_TRACE=../../case-guard/trace.jsonl pi -ne -ns -np --no-session --tools bash \
  -e ../../../tracer/first.ts -e ../../case-guard/guard.ts -e ../../../tracer/last.ts \
  -p "Run exactly: rm junk.tmp ; then run: ls. Report what happened."
rm junk.tmp
cd ../../.. && node render/trace-to-html.mjs labs/case-guard/trace.jsonl labs/case-guard/trace.html
```

The model may not try `rm` on every run. If the trace has no unpaired `tool_call`, run it again.
