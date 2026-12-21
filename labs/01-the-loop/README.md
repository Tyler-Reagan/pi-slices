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

## What the trace cannot show

The tracer subscribes to 18 pi events plus a `loadout` record. Everything else is invisible, including:

- **Loop decisions.** `hasMoreToolCalls`, the follow-up check, and `finishTurn` are not logged as events. The page's loop narration is derived from `turn_end` data (`stopReason`, tool results, `continue`) and marked *derived*; the answer key cites pi source (`agent-loop.ts:281,271,311,329`) for what the trace only infers.
- **Below-hook effects.** Anything that bypasses pi's hook layer — or transport-layer changes like compression — is invisible. First and last tracers show only hook-visible mutations on captured events, so the absence of an extension layer does not prove an extension did nothing.
- **The session file.** This run uses `--no-session`, so no session file is written and session entries/tree are not captured. They appear only inside fields the tracer does not record.
- **Provider payload shape.** This lab records DeepSeek's chat-completions format. Other providers differ — Anthropic's format, for example, puts the system prompt in top-level `payload.system`; see [`../03-anthropic-wire`](../03-anthropic-wire).
- **Streaming updates.** They are counted (as `streamedUpdates` on each `message_end`), not logged individually.

## Re-run it yourself

From the repository root:

```sh
node tracer/record.mjs --scenario 01-the-loop
```

This replays offline by default: model replies come from `replay.json`, so the run is deterministic, needs no model call or network, and still exercises the real pi loop and tracer. It rewrites `trace.jsonl`, `trace.html`, and `labs/index.html` from the prompt, fixture directory, tools, and `replay.json` in `labs/scenarios.json`. To record against the model instead — the answer changes between runs — pass `--live`.

`-ne -ns -np` turn off your installed extensions, skills, and prompt templates, so this is vanilla pi plus the tracer. To see an extension's effect, load it between `first.ts` and `last.ts`, as in [`../case-ponytail`](../case-ponytail). The committed trace used `deepseek-flash`, and payload shape depends on the provider. Anthropic's format, for example, puts the system prompt outside `messages`.
