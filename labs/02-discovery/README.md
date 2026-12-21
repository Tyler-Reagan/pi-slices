# Lab 2: Discovery — AGENTS.md, skills, prompt templates

One prompt (`/brief`) that shows what pi discovers before a prompt runs. Source: pi 1.10.0, snapshot in [`snapshot/pi-1.10.0`](../../snapshot/pi-1.10.0).

## Setup

The fixture directory holds three project resources:

| Resource | File | What pi does with it |
| --- | --- | --- |
| Context file | `fixture/AGENTS.md` (codeword `kestrel`) | Loads it into the system prompt as a context file |
| Skill | `fixture/.agents/skills/demo/SKILL.md` (name `demo`) | Advertises it in the system prompt and registers a `/skill:demo` command |
| Prompt template | `fixture/.pi/prompts/brief.md` | Registers a `/brief` command; pi expands `/brief` to the template body before the model sees it |

The prompt is the template invocation `/brief`, which expands to:

> Answer in one short sentence, with no tool calls: what is the project codeword, which skill is available, and which command was expanded?

The model answers without calling tools. Because discovery is on, the run records from the fixture with `-ne -a --no-session` (no `-ns -np -nc`), so project resources load; `-a` trusts the fixture's `.pi` and `.agents` files.

## Predict

Before opening the trace, write down:

1. Does the `input` event show `/brief` or the expanded text? What does `before_agent_start` show?
2. Which field of `before_agent_start.systemPromptOptions` lists the discovered `AGENTS.md` and skills?
3. What event tells you pi asked extensions for extra resources, and what is its `reason`?
4. Which loadout commands are not built-in, and what are their `source` values?

## Check

Open [`trace.html`](trace.html) (rendered from [`trace.jsonl`](trace.jsonl)).

<details><summary>Answer key</summary>

1. **`input` is raw `/brief`; `before_agent_start.prompt` is the expanded template.** The `input` hook receives the raw text first; pi expands the template after that (`agent-session.ts:2305`). The trace shows both, so the expansion is visible rather than assumed.
2. **`before_agent_start.systemPromptOptions.contextFiles`** holds `fixture/AGENTS.md` (with its content), and **`systemPromptOptions.skills`** holds the `demo` skill. The assembled `systemPrompt` contains both the codeword `kestrel` and the skill name `demo`.
3. **`resources_discover`** (rendered in the *Session starts* card) fires with `reason: "startup"` and the fixture `cwd`. Pi emits it from `runner.ts:1505`; the tracer subscribing is what makes pi run discovery at all.
4. **`brief` (source `prompt`) and `skill:demo` (source `skill`)** are the two project commands. They appear in the loadout alongside any global skills and templates on the recording machine.

</details>

## What the trace cannot show

The `resources_discover` handler results are not in the event: pi returns the discovered `skillPaths`/`promptPaths`/`themePaths` from each handler, but the tracer only records the event's `cwd` and `reason`. The resources themselves are visible through `systemPromptOptions` and the loadout, not through the hook. See [`../01-the-loop/GAPS.md`](../01-the-loop/GAPS.md) for the general limits.

## Host-global resources

This lab turns discovery **on** (drops `-ns -np -nc` and adds `-a`), so pi also loads the recording machine's global skills and prompt templates — for example `~/.pi/agent` and `~/.agents` skills. The committed trace therefore lists many commands beyond the fixture's `brief` and `skill:demo`, and the answer-key assertions only check that the fixture entries are present, never that the list is exactly those. The system prompt also includes host `AGENTS.md`/skill text where the machine has it. Re-recording on a different machine may produce a longer or shorter loadout; the harness facts asserted in [`../answer-keys.test.mjs`](../answer-keys.test.mjs) do not depend on the host set.

## Re-run it yourself

From the repository root:

```sh
node tracer/record.mjs --scenario 02-discovery
```

This replays offline by default: model replies come from `replay.json`, so the run is deterministic and needs no model call or network, while still discovering project resources. It rewrites `trace.jsonl`, `trace.html`, and `labs/index.html` using the prompt, fixture directory, tools, `record.discovery: true`, and `replay.json` in `labs/scenarios.json`. To record against the model instead, pass `--live`; the answer then varies between runs and is not asserted. The trace facts (raw `/brief`, expanded prompt, context files, skills, `resources_discover`, loadout commands) are asserted either way.
