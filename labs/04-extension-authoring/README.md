# Lab 4: Authoring a tiny extension

A small, readable extension that registers a tool, registers a command, and changes a tool result. The trace shows each piece: what pi loads, what reaches the model, and which record changed between the tracer's `first` and `last` phases.

Source: pi 1.10.0, snapshot in [`snapshot/pi-1.10.0`](../../snapshot/pi-1.10.0).

## Setup

The lab reuses [`../01-the-loop/fixture`](../01-the-loop/fixture) (two files, `a.txt` and `b.txt`). The prompt is:

> Call the count_words tool (not bash) to count the words in this sentence: pi extensions are small programs. Then report the count.

The scenario enables `tools: "bash,count_words"`. An allowlist replaces the default tools, so the extension's tool must be listed by name or it is registered but stays inactive.

## The extension

Read [`extension.ts`](extension.ts) — about 40 lines, three APIs:

- **Tool.** `count_words` is built with `defineTool`, takes `{ text: string }` via `Type.Object`, and returns a text result plus `details: { count }`.
- **Command.** `pi.registerCommand("count", ...)` registers `/count`, which counts the command arguments and calls `ctx.ui.notify`.
- **Hook.** `pi.on("tool_result", ...)` runs after tool execution. For `count_words` only, it returns a new `content` array with a second text block, `[tagged by authoring lab]`. Returning a partial patch keeps the other fields (`details`, `isError`) intact.

## Predict

Before opening the trace, write down:

1. What does pi list in the loadout: tools, active tools, commands, and each item's `source`?
2. Where does `count_words` appear in the provider request? What does its schema look like?
3. Which event has a `first`/`last` pair that differs, and what differs?
4. Does the tagged result reach the model's second request?

## Check

Open [`trace.html`](trace.html) (rendered from [`trace.jsonl`](trace.jsonl)).

<details><summary>Answer key</summary>

1. **Loadout:** tools are `bash` (`source: "builtin"`) and `count_words` (path points at `extension.ts`, `source: "cli"` because this extension is loaded with `-e`; pi reports extension tools by how the extension was loaded). `activeTools` is `["bash", "count_words"]`. Commands contain `count` (`source: "extension"`, path `extension.ts`).
2. **Wire request:** both provider requests carry `bash` and `count_words` tool schemas; `count_words` has description `Count the words in a short piece of text.`, required `["text"]`, and a string `text` parameter. The first assistant response is a canonical `toolCall` named `count_words` with `arguments.text` matching the sentence (`pi extensions are small programs` in the committed trace; a live run may omit the final period), `stopReason: "toolUse"`; the next stops with `stop`.
3. **`tool_result`** has the first/last pair: first content is `[The text has 5 words.]`; last appends `[tagged by authoring lab]`. `details.count` is `5` in both. The trace page shows this layer diff directly.
4. **Yes.** The canonical context `toolResult` message carries both text blocks, and the second provider request's `role: "tool"` message contains `The text has 5 words.\n[tagged by authoring lab]` with the matching `tool_call_id`.

</details>

## Exercises

Restore everything with:

```sh
git checkout -- labs/04-extension-authoring/extension.ts labs/04-extension-authoring/trace.jsonl labs/04-extension-authoring/trace.html labs/04-extension-authoring/replay.json labs/index.html
```

Start each exercise from a clean copy of the committed trace. Save it first so you can diff:

```sh
git show HEAD:labs/04-extension-authoring/trace.jsonl > /tmp/lab04-before.jsonl
```

### (a) Change the tool output or hook tag — replay is enough

Edit the text in `execute` (for example `Count: ${count}.`) or the tag string, then run:

```sh
node tracer/record.mjs --scenario 04-extension-authoring
node tracer/diff.mjs /tmp/lab04-before.jsonl labs/04-extension-authoring/trace.jsonl
```

The tool executes live even during replay, so `tool_result`, canonical context, and the recorded tag change. But the provider requests do **not**: replay re-emits the recorded `before_provider_request` payloads verbatim (and the recorded assistant messages), so the wire payload still carries the original tool description and tagged result. This is the replay limitation — the recorder does not recompute provider payloads.

### (b) Change the tool description or prompt — use `--live`

Edit the tool description, or add a prompt hook:

```ts
pi.on("before_agent_start", async (event) => ({
  systemPrompt: `${event.systemPrompt}\n\nAuthoring lab is active.`,
}));
```

Then record live (uses the default model, two short requests, small cost):

```sh
node tracer/record.mjs --scenario 04-extension-authoring --live
node tracer/diff.mjs /tmp/lab04-before.jsonl labs/04-extension-authoring/trace.jsonl
```

Now the provider request changes: the system prompt and/or tool schema diff shows up on the wire. If you want offline replay to match your edited extension afterwards, regenerate the fixture:

```sh
node tracer/extract-replay.mjs labs/04-extension-authoring/trace.jsonl
```

### (c) Add or rename a command — replay is enough

Rename `"count"` to `"wordcount"` (or register another command), then run replay. The `loadout` section of the diff shows the command change and the trace page lists it under commands. Provider requests do not change, because commands are not sent to the model.

## Re-run it yourself

From the repository root:

```sh
node tracer/record.mjs --scenario 04-extension-authoring
```

This replays offline from [`replay.json`](replay.json) — deterministic, no network or authentication needed — and rewrites `trace.jsonl`, `trace.html`, and `labs/index.html`. Pass `--live` to record against the default model instead; a live rerun is a fresh sample, so wording or tool choice may differ and the replay fixture and answer key may need updating. The committed trace was recorded live once with the default `deepseek/deepseek-flash` (2 requests, small cost).
