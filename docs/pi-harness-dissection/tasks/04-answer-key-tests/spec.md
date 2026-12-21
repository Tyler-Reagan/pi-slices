Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Answer-key regression tests — V1

Seeds: [seed.md](../../seed.md)

## Objective
Encode the lab answer-key facts that are currently only prose in `labs/01-the-loop/README.md` and `labs/case-ponytail/README.md` as fast, no-pi tests over the committed traces (`labs/01-the-loop/trace.jsonl`, `labs/case-ponytail/trace.jsonl`), so a re-record that changes loop shape, payload roles, system prompt, tools, or extension commands fails immediately instead of silently making the lab wrong.

## Tech Stack
Node ESM + `node:test` + `node:assert/strict`, importing `parseTrace` from `tracer/format.mjs`. No dependencies, no spawn, no network.

## Commands
- Test: `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`
- Existing: `node --test render/render.test.mjs tracer/tracer.test.mjs`

## Project Structure
- New test file: `labs/answer-keys.test.mjs`.
- Docs: `README.md` test command.
- No production code changes; no trace, page, manifest, or tracer changes.

## Code Style
Match `render/render.test.mjs` / `tracer/tracer.test.mjs`: `node:test`, strict asserts, helpers at top, semantic assertions rather than whole-object snapshots.

## Testing Strategy
- Read both committed traces with `parseTrace(readFileSync(..., "utf8"))`.
- Compare effective post-extension data via the `last` record of each pair (fall back to `first`), and pre-extension via `first`.
- Assert semantic answer-key facts only; do not snapshot timestamps, run metadata, IDs, token counts, or exact prose/token/char lengths beyond equality/inequality relations that the answer key states.

## Boundaries
- **Always:** run offline with committed traces; fail with a message naming the lab and the broken fact; keep the suite fast.
- **Ask first:** changing trace format, adding/changing lab traces or pages, adding a production helper module, or asserting line-level pi source citations.
- **Never:** spawn `pi`, call a model/network, add dependencies, or edit `labs/*/trace.jsonl`, `labs/*/trace.html`, `labs/index.html`, `labs/scenarios.json`, `tracer/`, `render/`, or lab prose.

## Success Criteria
1. New `labs/answer-keys.test.mjs` passes with `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` and contains no spawn/network calls.
2. Lab 1 answer key covered for `labs/01-the-loop/trace.jsonl`: exactly 2 `before_provider_request` events and 2 `turn_end` turns; request roles are `["system","user"]` then `["system","user","assistant","tool"]`; request 2's system message and tools match request 1 (`bash` only); request 2 contains the assistant tool call and matching tool result (same call id); `context` sees no system message (`["user"]`, then `["user","assistant","toolResult"]`) while `context_with_system` has system first; `before_agent_start.systemPrompt` equals the provider request system message; turn 0 has 1 tool result with `message.stopReason === "toolUse"`, turn 1 has 0 tool results with `message.stopReason === "stop"`, and `agent_before_settle` outcome is `completed`; loadout has `bash` and no extension commands.
3. Ponytail case covered for `labs/case-ponytail/trace.jsonl`: same prompt/shape and same 2-turn stop reasons as lab 1; last `before_agent_start` system prompt contains a `ponytail` section and preserves all six pi sections from `first` unchanged; loadout adds exactly the 7 ponytail commands (`ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-gain`, `ponytail-debt`, `ponytail-help`, `ponytail-task-to-pr`) while tools/activeTools remain only `bash`; effective `last` equals `first` for `input`, `context`, and `before_provider_request` (the extension adds no hook mutation there); provider payload system message equals the last `before_agent_start` system prompt and tools remain `bash`.
4. Failure messages identify the lab and fact (e.g. `01-the-loop: expected 2 provider requests`).
5. `README.md` test command includes `labs/answer-keys.test.mjs`.
6. No committed trace, page, manifest, tracer, or renderer file changes (`git diff --stat labs/*/trace.jsonl labs/*/trace.html labs/index.html tracer render` empty).

## Out of Scope (Deferred)
- Line-level `agent-loop.ts` citation drift checks.
- Deterministic recording/replay provider (separate slice).
- Exact token/cost values, model output prose, and response IDs.
- Renderer or tracer changes; lab prose edits.

## Unknowns & Decisions
- **Verified facts (`file:line`):**
  - `tracer/format.mjs:142-169` parses v1 traces and expands `same` last-phase records to copied data; raw `first` vs `last` phase records still distinguish pre/post extension state.
  - `labs/01-the-loop/README.md:26-39` holds lab 1's answer key; `labs/case-ponytail/README.md:6-8` states ponytail's system prompt section and 7 commands.
  - `labs/01-the-loop/GAPS.md:28-44` notes `context` never sees the system message and lists loop-decision blind spots.
  - Existing tests in `render/render.test.mjs:40-49,145-157` only check render gaps and explorer structure; `tracer/tracer.test.mjs:106-132` only checks manifest metadata. No answer-key facts are asserted today.
  - Committed trace facts: 01-the-loop has 2 provider requests, 2 turns, roles `["system","user"]` then `["system","user","assistant","tool"]`, turn stop reasons `toolUse` then `stop`, one `bash` tool result in turn 0, `agent_before_settle` outcome `completed`; ponytail adds a `ponytail` section and 7 commands, leaves tools as `bash`, and its effective `input`/`context`/`before_provider_request` equal `first`.
- **User-settled choices:** none beyond the recommended order to proceed; defaults below stand.
- **Standing defaults:**
  - New file `labs/answer-keys.test.mjs`; update the README test command.
  - Assert semantic facts and relationships, not whole-trace snapshots or exact prose/output.
  - Use the `last` record per pair for post-extension facts and `first` for pre-extension facts.
  - No new production helper module; keep helpers local to the test file.

## Open Questions
None.
