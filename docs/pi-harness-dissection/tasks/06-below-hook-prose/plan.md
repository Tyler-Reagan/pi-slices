Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Below-hook lab prose and GAPS refresh — V1

Source spec: `docs/pi-harness-dissection/tasks/06-below-hook-prose/spec.md`

## Slice boundary
- **In the slice (files and areas):** `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`, `labs/01-the-loop/GAPS.md`.
- **Out of the slice (files and areas):** all code, tests, traces, rendered HTML, manifests, catalog, root README, other task docs.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Add "What the trace cannot show" to lab 1 README
- [ ] Task 2: Add boundary note to case ponytail README
- [ ] Task 3: Rewrite GAPS to current truth
- [ ] Checkpoint: After Task 3

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Blind-spot placement | New `## What the trace cannot show` section in lab 1 README; concise paragraph + `GAPS.md` pointer in ponytail README | One shared doc only | Learners read each lab page standalone; lab 1 is canonical | Standing default |
| 2 | GAPS structure | Rewrite as current status + remaining gaps; delete stale old sections/fix list | Patch individual lines | Old doc has contradictions throughout (11/41, page hides items, suggested fixes done) | Standing default |
| 3 | Count facts | Use current catalog: 18 pi events captured (+ `loadout`), 23 of pi's 41 extension events not captured; list fired-but-uncaptured events from old GAPS table excluding now-captured ones | Carry old counts | Must be truthful against current tracer/traces | Standing default |
| 4 | Tone | Short declarative lab voice; no filler, no future promises | Marketing prose | Matches existing labs | Standing default |

## Unknowns
- **Found:**
  - `tracer/core.ts:13,70-85` hooks every pi event listed in `catalog/events.json`; current catalog has 18 pi events plus tracer `loadout`; committed lab 1 first-phase records include all 18 (`session_start`, `input`, `before_agent_start`, `agent_start`, `turn_start`×2, `message_end`×5, `context`×2, `context_with_system`×2, `before_provider_request`×2, `tool_execution_start`, `tool_call`, `tool_result`, `tool_execution_end`, `turn_end`×2, `agent_end`, `agent_before_settle`, `agent_settled`, `session_shutdown`).
  - Old GAPS fired-but-uncaptured rows: `resources_discover` 1, `message_start` 5, `message_update` 79, `provider_stream_event` 79, `before_provider_headers` 2, `after_provider_response` 2, `tool_execution_update` 2 (tool_execution_start/_end are now captured; `tool_execution_update` is not in catalog).
  - `labs/01-the-loop/README.md` current sections and citations listed in spec; `labs/case-ponytail/README.md` observe-only handlers paragraph at end.
  - Current tests: `render/render.test.mjs` covers conversion + loop narration; `labs/answer-keys.test.mjs` asserts lab answer keys.
- **Still to verify:** exact wording of `labs/01-the-loop/GAPS.md` all sections before rewriting; confirm relative links (`../case-ponytail`, `../index.html`, `trace.html`, `../case-ponytail/trace.html`) after edits.

## Dependency Graph & Risks
- All three docs independent; do lab 1 README -> ponytail README -> GAPS.
- Risk (low): claiming loop narration shows actual decision; keep distinction: page narrates derived decision, event does not log it.
- Risk (low): GAPS count drift; only state counts verified from current catalog/old comparison table.
- Risk (low): over-editing answer key; preserve answer key facts and citations verbatim.

## Tasks

### Task 1: Add "What the trace cannot show" to lab 1 README
- **Scope:** S (1 file)
- **Depends on:** None
- **Read first:** `labs/01-the-loop/README.md`, `labs/01-the-loop/GAPS.md` (for consistency).
- **Files:** `labs/01-the-loop/README.md`
- **Acceptance criteria:**
  - [ ] New section between `Check` answer-key details and `## Re-run it yourself` titled `## What the trace cannot show`.
  - [ ] Covers: derived loop decisions not logged as events; below-hook/transport-layer effects invisible and absence of extension layer ≠ no extension action (first/last only hook-visible mutations on captured events); `--no-session` means no session file/session entries; provider payload shape varies (chat-completions here, e.g. system outside `messages` elsewhere); streaming updates counted not logged row by row.
  - [ ] Setup/Predict/Check/answer key/Re-run content and citations preserved.
- **Verify:** Read the section; links intact.

### Task 2: Add boundary note to case ponytail README
- **Scope:** S (1 file)
- **Depends on:** Task 1 (for pointer)
- **Read first:** `labs/case-ponytail/README.md`.
- **Files:** `labs/case-ponytail/README.md`
- **Acceptance criteria:**
  - [ ] Adds concise paragraph/section: observe-only handlers and below-hook effects are invisible; absence of an extension layer means no hook-visible mutation on captured events, not that ponytail did nothing; points to `../01-the-loop/GAPS.md`.
  - [ ] Existing trace facts, handler list, and re-run command preserved.
- **Verify:** Read final file; relative link target exists.

### Task 3: Rewrite GAPS to current truth
- **Scope:** M (1 file)
- **Depends on:** Tasks 1-2 (terminology consistency)
- **Read first:** `labs/01-the-loop/GAPS.md`, `catalog/events.json`, `tracer/core.ts:1-90`, `render/trace-to-html.mjs` relevant views, `labs/answer-keys.test.mjs`, `render/render.test.mjs`.
- **Files:** `labs/01-the-loop/GAPS.md`
- **Acceptance criteria:**
  - [ ] Status/overview accurately states: 18 captured pi events + `loadout`; first/last extension layers; page shows stopReason/tokens/cost/system sections/tool schemas/request settings/context vs payload role comparison/conversion view/derived loop narration; answer-key tests assert lab facts.
  - [ ] Removes stale section claiming page hides things now shown and stale suggested-fix list; no "11 of 41" or "three suggested fixes are done" wording.
  - [ ] Remaining gaps clearly listed: derived loop decisions not logged; 23 of 41 events uncaptured (fired-but-uncaptured list: `resources_discover`, `message_start`, `message_update`, `provider_stream_event`, `before_provider_headers`, `after_provider_response`, `tool_execution_update`; streaming counted not row-logged; never-fired events remain out of scope); below-hook effects/transport-layer changes; session file not written with `--no-session` and session entry fields not captured; provider formats beyond chat-completions untested; line citations not drift-tested.
  - [ ] No contradiction with renderer/tests/lab prose; tone concise.
- **Verify:** `git diff -- labs/01-the-loop/GAPS.md`; read final document.

### Checkpoint: After Task 3
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
- [ ] `git diff --stat` contains only the three markdown files and task docs.
- [ ] `grep -n "11 of 41\|three suggested fixes\|page hides\|Suggested next fixes" labs/01-the-loop/GAPS.md` returns nothing.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` -> exit 0.
2. `grep -n "What the trace cannot show" labs/01-the-loop/README.md labs/case-ponytail/README.md` -> expected section/paragraph present.
3. `grep -n "07-\|scaffold\|replay" labs/01-the-loop/GAPS.md` -> no future promises presented as current behavior (unless explicitly out of scope wording).
4. `git status --short` -> only the three markdown files plus task docs (and any untracked worker artifacts none).
