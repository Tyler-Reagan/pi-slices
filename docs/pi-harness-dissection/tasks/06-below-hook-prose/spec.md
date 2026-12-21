Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Below-hook lab prose and GAPS refresh — V1

Seeds: [seed.md](../../seed.md)

## Objective
Make the lab prose honest about the tracer's boundary: add a short "What the trace cannot show" section to both lab READMEs (derived loop decisions, below-hook effects, session file, provider format, observe-only handlers) and rewrite `labs/01-the-loop/GAPS.md` so it reflects what the refreshed tracer, renderer, and answer-key tests now show and what genuinely remains invisible. No code changes.

## Tech Stack
Markdown only.

## Commands
- Verify links/commands referenced in prose exist: `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` (must stay passing).
- No prose linter configured; keep existing tone/structure.

## Project Structure
- `labs/01-the-loop/README.md`
- `labs/case-ponytail/README.md`
- `labs/01-the-loop/GAPS.md`

## Code Style
Existing lab voice: short declarative sentences, concrete counts, file:line citations only where they already exist and are accurate; no AI-slop filler; headings match existing `##` style.

## Testing Strategy
- No code tests; validate factual claims against committed traces and current source/catalog (`tracer/core.ts` EVENTS, `catalog/events.json`, `render/trace-to-html.mjs`, `render/render.test.mjs`, `labs/answer-keys.test.mjs`).
- Re-read final docs for contradictions: no claim that something hidden is shown, or shown is hidden.

## Boundaries
- **Always:** preserve lab setup, predict questions, answer key facts, and re-run commands; keep citations accurate for pi 1.10.0; describe current behavior truthfully; keep edits focused.
- **Ask first:** rewriting the lab exercise/prompt, changing answer-key claims, renaming headings/sections other than adding the new section, or changing any code/trace/page/dependency.
- **Never:** edit code, trace JSONL, HTML pages, manifest, tracer, renderer, tests, or README run commands beyond factual statement fixes; no speculative future promises presented as current behavior.

## Success Criteria
1. **Lab 1 README:** keeps setup/predict/check/answer key/re-run intact (answer key facts unchanged); adds a new `## What the trace cannot show` section before `## Re-run it yourself` covering:
   - loop decisions (`hasMoreToolCalls`, follow-ups, `finishTurn`) are not logged as events; the page's narration is derived from `turn_end` data and the answer key cites pi source;
   - below-hook effects that bypass pi's hook layer or transport-layer compression are invisible; first/last layers only show hook-visible mutations on captured events, so absence of an extension layer does not prove an extension did nothing;
   - `--no-session` writes no session file, so session entries/tree are not captured (they appear only inside fields the tracer does not record);
   - provider payload shape varies; this lab shows chat-completions and other providers differ (e.g. system outside `messages`).
   - says streaming updates are counted, not logged individually.
2. **Case ponytail README:** existing accurate facts preserved; adds one concise paragraph or section noting the same boundary for this case: observe-only handlers and below-hook effects are invisible; absence of an extension layer means no hook-visible mutation on captured events, not that ponytail did nothing; points to lab 1's `GAPS.md` for the full list. Re-run command unchanged.
3. **GAPS rewrite:** status reflects current reality: tracer records 18 events plus `loadout`, first/last layers exist, page now shows `stopReason`/tokens/cost/system sections/tool schemas/request settings/role comparison/conversion view/derived loop narration, and `labs/answer-keys.test.mjs` asserts the answer keys. Remove stale claims that fixed things are hidden (old section 2 "Captured, but the page hides it" and suggested-fixes list must not remain as current gaps). Keep honest remaining gaps:
   - not captured/logged: derived loop decisions, 23 other extension events (name the ones that actually fired in the recorded comparison run vs those that never fired; update counts from the current catalog/run facts: 18 captured event types; fired-but-uncaptured are `resources_discover`, `message_start`, `message_update`, `provider_stream_event`, `before_provider_headers`, `after_provider_response`, `tool_execution_update`, with streaming updates counted not row-logged), below-hook effects, session file due `--no-session`, provider formats beyond chat-completions;
   - note line citations are not drift-tested and session entries fields are not captured;
   - no stale "11 of 41" or "three suggested fixes are done" wording.
4. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes unchanged; `git diff --stat` contains only the three markdown files and task docs.
5. Prose has no contradictions with current renderer/tests; no broken relative links introduced (verify targets exist).

## Out of Scope (Deferred)
- Actual instrumentation for below-hook effects or session files.
- Provider adapters/discovery/scaffolding/replay slices.
- Root README or breakdown updates.

## Unknowns & Decisions
- **Verified facts (`file:line`):**
  - `labs/01-the-loop/README.md` sections: Setup, Predict, Check with `<details>` answer key, Re-run it yourself. Answer key: 2 requests; request roles `system,user` then `system,user,assistant,tool`; system/tools unchanged; loop citations `agent-loop.ts:251,457,459,464,284,281,192,271,311,329`; hook list.
  - `labs/case-ponytail/README.md`: same prompt/fixture; ponytail adds `ponytail` system section 1997→4881 chars, 7 commands, no tools, no changes at input/context/before_provider_request/tool_call/tool_result; observe-only handlers listed (`pi-extension/index.js:193-233`); re-run command.
  - `labs/01-the-loop/GAPS.md` is stale: top says three fixes done but old section 1 table claims 11/41 with some now-captured events listed as uncaptured; section 2 still claims page hides system sections/stopReason/tokens/tool schemas/settings/conversion; section 3 and suggested-fixes list outdated.
  - `tracer/core.ts:13,70-85` subscribes to all `EVENTS` from `catalog/events.json` (18 pi events); committed lab 1 has all 18 plus `loadout`, `agent_settled`, `session_start`, `session_shutdown`, etc.
  - `catalog/events.json` has 19 keys including tracer `loadout`; pi events = 18. Of 41 events pi 1.10.0 declares, 23 are not captured; fired-but-uncaptured listed in old GAPS: `resources_discover`, `message_start`, `message_update`, `provider_stream_event`, `before_provider_headers`, `after_provider_response`, `tool_execution_update` (plus `tool_execution_update` count 2).
  - `render/render.test.mjs` now has conversion/loop tests (05 slice); `labs/answer-keys.test.mjs` asserts committed answer-key facts.
- **User-settled choices:** none beyond ordered program authorization (m00332); defaults stand.
- **Standing defaults:**
  - Three files only: lab 1 README, case ponytail README, lab 1 GAPS.
  - Keep prose concise, concrete, and consistent with the field-guide voice; do not add future promises.
  - Cite existing `agent-loop.ts` lines only where already present/verified; new claims cite trace fields/source modules generally rather than inventing line numbers.

## Open Questions
None.
