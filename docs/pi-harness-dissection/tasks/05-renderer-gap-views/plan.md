Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Renderer gap views — loop decisions and context→payload conversion — V1

Source spec: `docs/pi-harness-dissection/tasks/05-renderer-gap-views/spec.md`

## Slice boundary
- **In the slice (files and areas):** `render/trace-to-html.mjs`, `render/render.test.mjs`, `labs/01-the-loop/trace.html`, `labs/case-ponytail/trace.html`, `labs/index.html`, `labs/01-the-loop/GAPS.md`.
- **Out of the slice (files and areas):** `labs/*/trace.jsonl`, `labs/scenarios.json`, `tracer/`, `catalog/`, `render/sites/`, lab READMEs, `docs/pi-harness-dissection/breakdown.md`, dependencies.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Enrich loop narration in `loopVisual`
- [ ] Task 2: Add the conversion view to each request card
- [ ] Task 3: Add renderer tests
- [ ] Checkpoint: After Task 3
- [ ] Task 4: Update GAPS wording
- [ ] Task 5: Re-render committed pages and verify

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Loop decision source | Derive from effective `turn_end` data (`toolResults`, `continue`, `message.stopReason`) and label `derived` | Add a new tracer event | No tracer/format change in this slice; still names what is observed vs inferred | Standing default |
| 2 | Loop tool names | Prefer assistant `message.content` blocks (`type: "toolCall"`, `.name`), fallback `toolResults[].toolName` | Count only | Shows which tool caused the next turn | Standing default |
| 3 | Context/wire lookup | Generalize `cwsFor` into `priorEvent(events, name, e.seq)` using effective pairs | Keep `cwsFor` only | Needed for both nearest `context` and `context_with_system` before each request | Standing default |
| 4 | Conversion view container | `<details class="section conversion">` inside `.request-block`, collapsed by default, summary names context→wire | Always-open block above payload | Keeps request cards compact while making conversion discoverable | Standing default |
| 5 | Annotation style | Small labeled notes per wire message: system added after context, `toolResult → tool`, `toolCall → tool_calls[]`, `thinking → reasoning_content` | Generic JSON diff | Teaches the harness conversions directly | Standing default |
| 6 | Missing context events | Render explicit "not captured" note, never throw | Omit view | Degrades safely on partial traces | Standing default |

## Unknowns
- **Found:**
  - `render/trace-to-html.mjs:367-378` current loop decision text uses `toolResults.length`, `continue`, `outcome`; `e.data.message?.stopReason` is available on `turn_end` (committed traces have `toolUse` then `stop`).
  - `render/trace-to-html.mjs:236-242` `cwsFor` returns effective `pairOf(best)?.data ?? best.data`; same pattern needed for `context`.
  - `render/trace-to-html.mjs:275-292` `requestVisual` computes `payload`, `cws`, `msgs`, `newFrom`; `roleChips` at `:108` renders message chips; `payloadDetails` at `:244` already renders messages/tools/settings.
  - `render/trace-to-html.mjs:731-790` exports `render`, `renderExplorer` and CLI for single/explorer pages.
  - `labs/01-the-loop/trace.jsonl` request 2 wire messages include `role: "tool"` and assistant `tool_calls`; `context` has `toolResult`; system appears only in `context_with_system`/payload.
- **Still to verify:** exact `turn_end.data.message.content` toolCall shape in committed traces while implementing fallback; exact current `GAPS.md` wording around lines 28-44 before editing.

## Dependency Graph & Risks
- Task 1 and Task 2 both edit `render/trace-to-html.mjs` near request/loop visuals; coordinate one shared helper area.
- Task 3 tests -> Task 5 page regeneration -> Task 4 GAPS wording (or GAPS before re-render; independent).
- Risk (medium): rendering conversion view for every request must stay O(messages) and escape every label; reuse `roleChips` so escaping is consistent.
- Risk (low): changing HTML shifts structure; existing tests use regex assertions on labels/badges; ensure existing `ext-layer` count tests remain unchanged.
- Risk (low): regenerated `labs/index.html` embeds both scenario HTML plus explorer JS; re-render with CLI, never hand-edit.

## Tasks

### Task 1: Enrich loop narration in `loopVisual`
- **Scope:** S (1 file)
- **Depends on:** None
- **Read first:** `render/trace-to-html.mjs:355-425`, `labs/01-the-loop/trace.jsonl` (turn_end records).
- **Files:** `render/trace-to-html.mjs`
- **Acceptance criteria:**
  - [ ] Each `turn_end` decision includes `stopReason=<value>` (`data.message?.stopReason ?? "?"`) and `outcome=<value>`.
  - [ ] With tool results, names are shown (deduped, in order) from `message.content` toolCall blocks fallback `toolResults[].toolName`.
  - [ ] `hasMoreToolCalls` wording is marked `derived`; extension `continue` note shown when `continue` is true; no-tool loop-end wording remains.
  - [ ] Empty/missing fields render without throwing.
- **Verify:** `node --test render/render.test.mjs` still passes existing tests.

### Task 2: Add the conversion view to each request card
- **Scope:** M (1 file)
- **Depends on:** Task 1 (shared renderer file)
- **Read first:** `render/trace-to-html.mjs:100-155,236-315`.
- **Files:** `render/trace-to-html.mjs`
- **Acceptance criteria:**
  - [ ] Add local `priorEvent(events, name, seq)` returning effective data from the nearest earlier event of that name; replace `cwsFor` use.
  - [ ] `conversionView(e, payload)` returns HTML showing `context`, `context_with_system`, and wire payload role chips (reuse `roleChips`) with explicit "not captured" notes when a context event is absent.
  - [ ] Notes: system message added after `context` when effective `context` lacks a system message but `context_with_system` or payload has one; wire `tool` messages annotate `toolResult → tool` (with toolCallId when available); assistant wire `tool_calls` annotate `toolCall → tool_calls[]` with function names; `reasoning_content` annotates `thinking → reasoning_content`.
  - [ ] Rendered inside each `.request-block` as `<details class="section conversion"><summary>…context → wire payload…</summary>…</details>`; all content escaped.
  - [ ] Unknown/missing shapes never throw.
- **Verify:** `node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl /tmp/check.html` succeeds and `/tmp/check.html` contains `class="section conversion"`.

### Task 3: Add renderer tests
- **Scope:** S (1 file)
- **Depends on:** Tasks 1-2
- **Read first:** `render/render.test.mjs` full file.
- **Files:** `render/render.test.mjs`
- **Acceptance criteria:**
  - [ ] Synthetic loop tests cover: tool result shows tool name + `stopReason=toolUse` + `derived`; extension continue with zero tools; no-tool end; missing stopReason shows `?`.
  - [ ] Synthetic conversion tests cover: system added note between context and payload; `toolResult → tool`; `toolCall → tool_calls`; `thinking → reasoning_content`; missing context events render "not captured" and no throw.
  - [ ] Committed page tests assert both labs render conversion view, lab 1 page matches `stopReason=toolUse` and `stopReason=stop`, and tool conversion note appears on request 2.
  - [ ] All existing tests still pass.
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs` -> all pass.

### Checkpoint: After Task 3
- [ ] Run full test command; confirm zero gaps for committed traces and no test count regression.

### Task 4: Update GAPS wording
- **Scope:** S (1 file)
- **Depends on:** None (but do after renderer changes)
- **Read first:** `labs/01-the-loop/GAPS.md` full file.
- **Files:** `labs/01-the-loop/GAPS.md`
- **Acceptance criteria:**
  - [ ] Renderer-gap section states loop decision narration is now shown but derived/not logged, and context→payload conversion is now shown at each request; does not claim they are invisible.
  - [ ] Retains that below-hook effects, session-file format, and provider payload specifics remain out of view.
  - [ ] No other prose/content churn.
- **Verify:** `git diff -- labs/01-the-loop/GAPS.md` small and focused.

### Task 5: Re-render committed pages and verify
- **Scope:** S (3 generated files)
- **Depends on:** Tasks 1-4
- **Read first:** `render/trace-to-html.mjs:770-790` CLI usage.
- **Files:** `labs/01-the-loop/trace.html`, `labs/case-ponytail/trace.html`, `labs/index.html`
- **Acceptance criteria:**
  - [ ] Run `node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html`.
  - [ ] Run `node render/trace-to-html.mjs labs/case-ponytail/trace.jsonl labs/case-ponytail/trace.html`.
  - [ ] Run `node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html`.
  - [ ] Only generated page diffs; no trace/manifest/tracer/catalog changes.
- **Verify:** `git diff --stat` shows only allowed files; `node --test render/render.test.mjs tracer/tracer.test.mjs` passes.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs` -> exit 0, all tests pass.
2. `grep -c 'class="section conversion"' labs/01-the-loop/trace.html labs/case-ponytail/trace.html` -> at least 2 per lab (one per request).
3. `grep -o 'stopReason=toolUse\|stopReason=stop\|derived\|hasMoreToolCalls' labs/01-the-loop/trace.html` -> loop narration appears.
4. `git diff --stat labs/*/trace.jsonl labs/scenarios.json tracer catalog` -> empty.
5. `git status --short` -> only allowed files plus task docs.
