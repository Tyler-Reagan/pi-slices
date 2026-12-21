Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Answer-key regression tests — V1

Source spec: `docs/pi-harness-dissection/tasks/04-answer-key-tests/spec.md`

## Slice boundary
- **In the slice (files and areas):** `labs/answer-keys.test.mjs` (new), `README.md`.
- **Out of the slice (files and areas):** everything else — `labs/*/trace.jsonl`, `labs/*/trace.html`, `labs/index.html`, `labs/scenarios.json`, `labs/*/README.md`, `labs/01-the-loop/GAPS.md`, `tracer/`, `render/`, `catalog/`, `docs/pi-harness-dissection/breakdown.md`. No dependencies.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Add committed-trace answer-key tests
- [ ] Checkpoint: After Task 1
- [ ] Task 2: Add the new test file to the README test command

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Test location | New `labs/answer-keys.test.mjs` | Append to `tracer/tracer.test.mjs` | Lab facts belong with labs; keeps format/record tests focused | Standing default (spec) |
| 2 | Effective record selection | Post-extension facts use the `last` record per pair (fallback `first`); pre-extension uses `first` | Use parseTrace expanded duplicates indiscriminately | `last` shows final hook-visible state, `first` shows pre-extension state | Standing default |
| 3 | Assertion style | Assert semantic facts, role lists, stop reasons, command sets, and equality/inequality relations; no timestamps, IDs, token values, or whole-trace snapshots | Snapshot exact data | Avoids noise from re-records while catching answer-key drift | Standing default |
| 4 | Failure messages | Prefix each assertion with the lab id and fact, e.g. `01-the-loop: expected 2 provider requests` | Bare asserts | Makes drift readable | Standing default |

## Unknowns
- **Found:**
  - `tracer/format.mjs:142-169` — `parseTrace(text)` returns `{ meta, records }`; each record has `phase`, `seq`, `pair`, `t`, `event`, `data`; header `loadout` is also prepended as a synthetic `loadout` record.
  - `labs/01-the-loop/trace.jsonl` — 2 effective `before_provider_request`, roles `["system","user"]` then `["system","user","assistant","tool"]`, `context` sees `["user"]` then `["user","assistant","toolResult"]`, `context_with_system` has system first; turn 0 `stopReason: "toolUse"` with 1 tool result, turn 1 `stopReason: "stop"` with 0; `agent_before_settle` outcome `completed`; loadout `tools` only `bash`, no commands.
  - `labs/case-ponytail/trace.jsonl` — last `before_agent_start.systemPrompt` has sections `preamble,tools,rules,docs,model,cwd` unchanged from first plus `ponytail`; loadout adds 7 commands and keeps tools/activeTools `bash`; effective `input`, `context`, `before_provider_request` equal `first`; provider system message equals last `before_agent_start.systemPrompt`.
  - `labs/case-ponytail/README.md:6-8` lists the 7 command names; `labs/01-the-loop/README.md:26-39` lists lab 1's answer key; `labs/01-the-loop/GAPS.md:28-44` describes context/system visibility.
  - `README.md` Test command currently: `node --test render/render.test.mjs tracer/tracer.test.mjs`.
- **Still to verify:** inspect actual `turn_end`/`agent_before_settle`/`before_agent_start` shapes in the two committed traces while writing assertions; use exact field paths from decoded records, not guesses.

## Dependency Graph & Risks
- Task 1 (new test file) -> Task 2 (README test command).
- Risk (medium): `parseTrace` expands `same: true` records into copied data; use raw `phase` to distinguish first vs last, and compare `first`/`last` data by pair explicitly.
- Risk (low): `before_agent_start` records repeat for first/last tracer layer; choose `first` and `last` phases deliberately.
- Risk (low): command names in loadout may be nested objects; inspect actual shape and assert stable names, not ordering-dependent raw objects.

## Tasks

### Task 1: Add committed-trace answer-key tests
- **Scope:** S (1 file)
- **Depends on:** None
- **Read first:** `docs/pi-harness-dissection/tasks/04-answer-key-tests/spec.md`, `labs/01-the-loop/README.md:1-70`, `labs/case-ponytail/README.md:1-30`, `labs/01-the-loop/GAPS.md:1-52`, `tracer/format.mjs:142-169`, `render/render.test.mjs:1-60`.
- **Files:** `labs/answer-keys.test.mjs`
- **Acceptance criteria:**
  - [ ] Reads both committed traces via `parseTrace(readFileSync(..., "utf8"))`; no spawn/network/imports beyond node builtins, format, node:test/assert.
  - [ ] Lab 1 test asserts: 2 provider requests and 2 turns; request roles `["system","user"]` then `["system","user","assistant","tool"]`; request 2 system message and tools match request 1 (`bash` only); request 2 has assistant tool call and matching tool result by call id; `context` role lists exclude system and `context_with_system` includes system first; `before_agent_start.systemPrompt` equals provider system message; turn 0 has 1 tool result and `stopReason === "toolUse"`, turn 1 has 0 and `stopReason === "stop"`, `agent_before_settle` outcome `completed`; loadout has only builtin `bash` tool and no extension commands.
  - [ ] Ponytail test asserts: same prompt and 2-turn stop reasons as lab 1; last `before_agent_start.systemPrompt` has a `ponytail` section and the other six pi sections match `first`; loadout adds exactly the 7 ponytail commands and preserves only `bash` tools/activeTools; effective `input`, `context`, `before_provider_request` equal `first` for their pairs; provider system message equals last `before_agent_start.systemPrompt` and tools remain `bash`.
  - [ ] Assertion helpers/messages name the lab and fact; no exact prose, token counts, timestamps, IDs, or whole-trace snapshot equality.
- **Verify:** `node --test labs/answer-keys.test.mjs` -> all tests pass.

### Checkpoint: After Task 1
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
- [ ] `grep -nE "spawn|fetch|http|pi" labs/answer-keys.test.mjs` shows no spawn/network usage (only comments or lab names if present).

### Task 2: Add the new test file to the README test command
- **Scope:** S (1 file)
- **Depends on:** Task 1
- **Read first:** `README.md` Test section.
- **Files:** `README.md`
- **Acceptance criteria:**
  - [ ] README test command is `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`.
  - [ ] No other README section changes in this slice.
- **Verify:** `grep -n "labs/answer-keys.test.mjs" README.md` -> one match in the Test command.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` -> exit 0, all tests pass.
2. `node --test labs/answer-keys.test.mjs` -> exit 0, fast (<2s), no network.
3. `git diff --stat labs/01-the-loop labs/case-ponytail labs/scenarios.json labs/index.html tracer render` -> empty.
4. `git status --short` -> only `labs/answer-keys.test.mjs`, `README.md`, and task docs.
