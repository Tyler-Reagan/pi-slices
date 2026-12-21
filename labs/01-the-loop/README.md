# Lab 1: The loop

One prompt, one `bash` call, two model requests. Source: pi 1.10.0, snapshot in [`snapshot/pi-1.10.0`](../../snapshot/pi-1.10.0).

## Setup

In `fixture/` (two files, `a.txt` and `b.txt`), pi runs with only the `bash` tool, no skills, no other extensions:

> List the files in this directory using bash, then tell me how many there are.

The model calls `bash` once and then answers.

## Predict

Before opening the trace, write down:

1. How many requests go to the model?
2. For request 2: which messages does it contain, in order? What is in it that was not in request 1?
3. Does the system prompt change between requests? The tool list?
4. Which line of `agent-loop.ts` decides to send request 2, and which decides to stop after it?

## Check

Open [`trace.html`](trace.html) (rendered from [`trace.jsonl`](trace.jsonl)).

<details><summary>Answer key</summary>

1. **Two.** One per turn. A turn is one model request plus the tools it asked for (`agent-loop.ts:251`).
2. **`system, user, assistant, tool`.** Request 2 is request 1 unchanged, plus two messages:
   - the assistant message holding the `bash` tool call (put in the context at `agent-loop.ts:457`/`:459`, emitted at `:464`)
   - the tool result (pushed at `agent-loop.ts:284`)

   The model keeps no state between calls. Pi resends the whole history every turn.
3. **Neither changes.** The trace shows the same system message and the same `tools` both times. Pi sends tool schemas on every request; the model cannot see a tool that is not in the payload.
4. **Loop:** the tool call sets `hasMoreToolCalls` (`agent-loop.ts:281`), and the inner `while` (`:192`) runs another turn. **Stop:** request 2's reply has no tool calls, so `hasMoreToolCalls` stays `false` (`:271`). No follow-ups are queued (`:311`), so the loop breaks and emits `agent_end` (`:329`).

**Where an extension can step in** (each is a purple hook on the map and a step in `trace.html`):
- `before_agent_start`: once per prompt, can change the system prompt.
- `context`: every request, can change the messages.
- `before_provider_request`: every request, can replace the payload.
- `tool_call` / `tool_result`: once per tool call, can block, patch, or rewrite.

</details>

## Re-run it yourself

The run costs one small two-request model call. It checks the answer key against the real harness, and it catches drift when pi moves past 1.10.0.

```sh
cd labs/01-the-loop/fixture
rm -f ../trace.jsonl
PI_TRACE=../trace.jsonl pi -ne -ns -np --no-session --tools bash \
  -e ../../../tracer/first.ts -e ../../../tracer/last.ts \
  -p "List the files in this directory using bash, then tell me how many there are."
cd ../../.. && node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html
```

`-ne -ns -np` turn off your installed extensions, skills, and prompt templates, so this is vanilla pi plus the tracer. To see an extension's effect, load it between `first.ts` and `last.ts`, as in [`../case-billion-context`](../case-billion-context). The committed trace used `deepseek-flash`, and payload shape depends on the provider. Anthropic's format, for example, puts the system prompt outside `messages`.
