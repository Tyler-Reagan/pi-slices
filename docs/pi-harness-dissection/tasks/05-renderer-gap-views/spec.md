Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Renderer gap views — loop decisions and context→payload conversion — V1

Seeds: [seed.md](../../seed.md)

## Objective
Close two visible teaching gaps in `render/trace-to-html.mjs`: make each `turn_end` loop decision legible (stop reason, tool names, derived `hasMoreToolCalls`, extension continue, outcome, and the fact that the decision is derived) and add a per-request conversion view that shows how pi's `context` / `context_with_system` become the wire `payload.messages` (system injection, `toolResult`→`tool`, `toolCall`→`tool_calls[]`, `thinking`→`reasoning_content`). Regenerate committed pages and tests so the field guide's existing traces show the behavior.

## Tech Stack
Node ESM, `render/trace-to-html.mjs` (plain template strings + CSS), `node:test`.

## Commands
- Test: `node --test render/render.test.mjs tracer/tracer.test.mjs`
- Render page: `node render/trace-to-html.mjs labs/<lab>/trace.jsonl labs/<lab>/trace.html`
- Render explorer: `node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html`

## Project Structure
- `render/trace-to-html.mjs` — existing `loopVisual`, `requestVisual`, helpers `roleChips`, `cwsFor`, `esc`, `textOf`, `payloadPreview`.
- `render/render.test.mjs` — renderer tests.
- Committed pages: `labs/01-the-loop/trace.html`, `labs/case-ponytail/trace.html`, `labs/index.html`.
- `labs/01-the-loop/GAPS.md` — renderer-gap wording only.

## Code Style
Keep the existing single-file renderer style: small arrow helpers near their use, template strings, `esc()` everywhere, no dependencies, no new modules. Derived facts are labeled as derived in the visible text.

## Testing Strategy
- Synthetic record tests for loop narration and conversion view (including missing context events and extension mutation layers).
- Committed HTML assertions on both lab pages.
- Existing tests remain green; existing `render`/`renderExplorer` gaps remain zero.
- Re-render all committed pages after the renderer change.

## Boundaries
- **Always:** escape all data, degrade gracefully (no throw) on missing/unknown fields, work with both committed traces, keep page output deterministic, re-render all three committed HTML files.
- **Ask first:** changing trace format, tracer behavior, manifest shape, event names, or adding a dependency.
- **Never:** edit `labs/*/trace.jsonl`, `labs/scenarios.json`, `tracer/`, `catalog/`, lab prose READMEs, or task tracker files.

## Success Criteria
1. **Loop narration:** each `turn_end` decision shows `stopReason=<value>` from `data.message?.stopReason` (or `?` when absent), the tool names when tool results exist (from `data.message.content` blocks with `type === "toolCall"` / `.name`, fallback `toolResults[].toolName`), whether pi continues with an explicit `derived` marker on `hasMoreToolCalls`, an extension-continue note when `continue` is true, `outcome=<value>`, and the existing full-history-resend / loop-end wording. No-tool and tool-result cases remain distinct.
2. **Conversion view:** every `.request-block` contains `<details class="section conversion">` with a readable summary; inside it shows the role sequences for `context`, `context_with_system` (nearest effective prior events before that request), and the effective wire `payload.messages`; when `context` lacks a system message but `context_with_system` or the payload includes one, a visible note says the system message was added after `context`; when wire messages include `role: "tool"`, notes identify `toolResult → tool` mapping (by `toolCallId` when available); when an assistant wire message has `tool_calls`, notes identify `toolCall → tool_calls[]` (with function names); when `reasoning_content` appears, note `thinking → reasoning_content`. Missing `context` / `context_with_system` events render an explicit "not captured" note instead of throwing.
3. **Tests:** `render/render.test.mjs` covers synthetic loop cases (tool result + tool name + derived marker, extension continue with zero tools, no-tool end, missing stopReason), synthetic conversion cases (system added, toolResult→tool, toolCall→tool_calls, missing context event degrades), and committed pages (both labs include conversion view and loop `stopReason=toolUse` / `stopReason=stop`; request 2 conversion mentions tool). Tests pass with the command above.
4. **Committed pages:** `labs/01-the-loop/trace.html`, `labs/case-ponytail/trace.html`, and `labs/index.html` are regenerated from the updated renderer with the commands above; their diffs are renderer-output changes only.
5. **GAPS:** `labs/01-the-loop/GAPS.md` no longer claims loop decisions or context→payload conversion are invisible; it still states the loop decision is derived (not logged) and that below-hook effects/session file/provider-format specifics remain out of view. No other GAPS content changes.
6. **Hygiene:** `git diff --stat labs/*/trace.jsonl labs/scenarios.json tracer catalog` is empty; `node --test render/render.test.mjs tracer/tracer.test.mjs` passes; no dependencies added.

## Out of Scope (Deferred)
- Logging real loop-decision events or session-file format.
- Provider payload adapters for Anthropic/Responses/Google payload shapes.
- Below-hook side effects lab/prose rewrite.
- Scaffolding, discovery, replay, provider-variety traces.

## Unknowns & Decisions
- **Verified facts (`file:line`):**
  - `render/trace-to-html.mjs:367-378` `loopVisual` only renders toolResults count/continue/outcome.
  - `render/trace-to-html.mjs:236-242` `cwsFor` finds nearest prior `context_with_system` only; `requestVisual` `render/trace-to-html.mjs:275-292` renders request chips/payload and leaves conversion implicit.
  - `render/trace-to-html.mjs:108-112` `roleChips`, `:42` `textOf`, `:268` `payloadPreview`, `:138` `pairOf`.
  - `render/render.test.mjs:40-49,145-157` existing committed-trace and explorer tests; no loop/conversion narration assertions yet.
  - Committed trace facts: lab 1 turn_end stopReasons `toolUse` then `stop`; tool name `bash`; provider request roles `[system,user]` then `[system,user,assistant,tool]`; context roles `[user]` then `[user,assistant,toolResult]`; system prompt source `before_agent_start.systemPrompt`; request 2 includes assistant tool call + tool result.
  - Existing `GAPS.md:28-44` describes context/system and below-hook gaps; top lines claim three earlier fixes.
- **User-settled choices:** none beyond the ordered program authorization (m00332); defaults below stand.
- **Standing defaults:**
  - Derive loop continuation from `toolResults.length > 0` / `continue` and label it explicitly `derived`; do not change tracer or catalog events.
  - Keep conversion view inside each request card as a nested `<details class="section conversion">` (collapsed by default, like other details).
  - Reuse existing helpers; add only small local helpers (`priorEvent`, `conversionView`, `wireRoleNote`).
  - Conversion annotations only fire on observed patterns; unknown shapes still render role chips without error.

## Open Questions
None.
