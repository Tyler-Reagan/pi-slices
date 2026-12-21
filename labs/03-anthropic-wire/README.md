# Lab 3: Anthropic wire format

The same prompt and fixture as Lab 1, sent through `opencode-go/claude-haiku-5-5` (Anthropic messages API). Pi's internal context is the same; the provider payload is not. Source: pi 1.10.0, snapshot in [`snapshot/pi-1.10.0`](../../snapshot/pi-1.10.0).

## Setup

In `fixture/` (two files, `a.txt` and `b.txt`), pi runs with only the `bash` tool, no skills, no other extensions:

> List the files in this directory using bash, then tell me how many there are.

The model calls `bash` once and then answers. The trace was recorded live once, then replayed offline from [`replay.json`](replay.json).

## Predict

Before opening the trace, write down:

1. Where does the system prompt live in the Anthropic payload? Is it a `system` role message?
2. How does the assistant's `toolCall` appear on the wire? How does the `toolResult` come back?
3. Does pi's canonical `context` change shape, or only the wire payload?
4. What happens in `labs/03-anthropic-wire/trace.html` compared with `labs/01-the-loop/trace.html`?

## Check

Open [`trace.html`](trace.html) (rendered from [`trace.jsonl`](trace.jsonl)).

<details><summary>Answer key</summary>

1. **Top-level `payload.system`** — an explicit array of text blocks equal to `before_agent_start.systemPrompt`. `payload.messages` carries only the conversation turns; provider-specific empty `system` entries (`output_config`) are metadata, not system prompt content.
2. **`tool_use` / `tool_result` blocks.** The canonical assistant `toolCall` becomes `{type: "tool_use", id, name: "bash", input}` in an assistant message. The canonical `toolResult` becomes `{type: "tool_result", tool_use_id, content, is_error}` inside a user message, with `tool_use_id` matching the tool call id. Tools are sent as `{name, description, input_schema}`, not `function` schemas.
3. **No.** Pi's canonical context stays the same: `user`, then `user`, `assistant` (`toolCall`), `toolResult`. Only the provider adapter converts the payload. Stop reasons are `toolUse` then `stop`, and the recorded response metadata is provider `opencode-go`, model `claude-haiku-5-5`, api `anthropic-messages`.
4. **Only the wire format differs.** Run `node tracer/diff.mjs 01-the-loop 03-anthropic-wire` from the repository root. The loadout is the same bash-only tool; the provider requests differ in system placement, tool schema shape, and tool call/result encoding.

</details>

## What the trace cannot show

- **Transport and adapter internals.** The payload is captured at `before_provider_request`; anything the adapter does after that hook (HTTP headers, streaming frames) is invisible. Fields such as `betas`, `thinking`, `output_config`, `cache_control`, and the empty `system` entries in `messages` are provider-specific artifacts visible in the recorded payload.
- **Loop decisions.** As in Lab 1, loop narration is derived from `turn_end` data and cites pi source.
- **Recomputed conversion.** Offline replay re-emits the recorded payload verbatim; it does not recompute the Anthropic conversion from canonical messages. Changing the prompt or tools requires a `--live` recording.

## Re-run it yourself

From the repository root:

```sh
node tracer/record.mjs --scenario 03-anthropic-wire
```

This replays offline by default from `replay.json` — deterministic, no network or authentication needed — and rewrites `trace.jsonl`, `trace.html`, and `labs/index.html`. To record against the model instead, pass `--live`; `record.model` in `labs/scenarios.json` supplies `--model opencode-go/claude-haiku-5-5`, and the reply may differ between runs. Compare the result with:

```sh
node tracer/diff.mjs 01-the-loop 03-anthropic-wire
```
