Consumer: the builder. Delete when this slice ships and is logged, or the idea closes.

# Plan: Extension-authoring exercise — V1

Source spec: `docs/pi-harness-dissection/tasks/11-extension-authoring/spec.md`

## Slice boundary
- **In the slice (files and areas):** new `labs/04-extension-authoring/{extension.ts,README.md,trace.jsonl,trace.html,replay.json}`, `labs/scenarios.json`, `labs/index.html`, `labs/answer-keys.test.mjs`, `README.md`, `labs/01-the-loop/GAPS.md`, task docs.
- **Out of the slice:** recorder/replay/renderer production changes unless a blocking bug appears; existing lab traces/fixtures/READMEs; packaging/config; new labs.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Write `labs/04-extension-authoring/extension.ts` (tool + command + tool_result hook)
- [ ] Task 2: Add manifest entry and live-record the lab through default deepseek
- [ ] Task 3: Generate replay fixture, verify offline replay/diff, add answer-key tests and lab README
- [ ] Task 4: Update root README, GAPS, explorer; run tests; commit
- [ ] Checkpoint: After Task 4

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Extension code shape | Single file `labs/04-extension-authoring/extension.ts` exporting default `(pi: ExtensionAPI)`; `defineTool` `count_words` with Type.Object text param, return text `The text has N words.` and details `{ count }`; command `count` notify; `tool_result` hook appends `{ type: "text", text: "[tagged by authoring lab]" }` for count_words | multiple files | Readable in one screen; exercises all core APIs | Spec choice 2 |
| 2 | Imports | Match examples: `import { Type } from "@earendil-works/pi-ai"; import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";` | typebox direct | Known working extension import style | Spec codebase facts |
| 3 | Hook behavior | `pi.on("tool_result", async (event) => { if (event.toolName !== "count_words") return; return { content: [...event.content, { type: "text", text: "[tagged by authoring lab]" }] }; })`; if event.content includes non-text blocks spread is still safe | replace content only | Shows additive hook patch; first/last pair differs | Spec choice 2 |
| 4 | Manifest entry | `04-extension-authoring`: name `Authoring: a tiny extension`; description mentions tiny tool/command/hook extension; `extensions: ["04-extension-authoring/extension.ts"]`; trace `04-extension-authoring/trace.jsonl`; record `{ cwd: "01-the-loop/fixture", tools: "bash", prompt: "Call the count_words tool (not bash) to count the words in this sentence: pi extensions are small programs. Then report the count.", extensions: ["04-extension-authoring/extension.ts"], replay: "04-extension-authoring/replay.json" }` | new fixture | Keeps setup minimal and isolates extension behavior; prompt explicit | Spec choices 1,3,5 |
| 5 | Live recording | First verify extension loads with pi; run `node tracer/record.mjs --scenario 04-extension-authoring --live`; inspect trace for count_words call, tagged result, stop reasons; if model doesn't call count_words, retry once with clearer prompt; if still no call, report blocker before faking | fake trace | Real harness facts; default model no auth work | Spec choice 4 |
| 6 | Replay verification | `node tracer/extract-replay.mjs labs/04-extension-authoring/trace.jsonl`; save committed trace/html/index; run scenario replay offline; `diff.mjs <replayed trace> <saved trace>` reports match; restore committed files byte-identical with git checkout | manual fixture | Uses slice 09 machinery; verifies deterministic offline | Spec success criterion 3 |
| 7 | Answer-key assertions | New test `test("04-extension-authoring matches the authoring answer key", ...)`: parse trace; meta loadout tools include bash builtin + count_words source `extension`; commands include count source `extension`; requests length 2 (or actual turns); payload tools names include bash/count_words; count_words schema description non-empty; canonical assistant message_end has toolCall name count_words with input.text and stopReason toolUse; tool_result pairs: first and last content differ and last includes tag; effective toolResult message content includes tag; second request wire tool message/result includes tag; final assistant stopReason stop; no provider/model assertions beyond actually recorded maybe deepseek; presence-based, no prose. Adjust paths to actual trace shape and document. | exact equality | Verifies extension mechanisms; resilient | Spec choice 7 |
| 8 | README structure | Sections: What this lab is, The extension (~code walkthrough: tool, command, hook), What the trace shows (loadout attribution, wire schema/call, first/last tool_result hook diff, tagged transcript + second request, system prompt), Exercises (a) change execute/tag, replay and diff; note replay emits recorded payload/assistant message; (b) change tool description or add before_agent_start systemPrompt line and run `--live` to see wire change; (c) add/rename command and inspect loadout; restore command `git checkout -- labs/04-extension-authoring/trace.jsonl labs/04-extension-authoring/trace.html labs/index.html` (and extension edits); replay command; live command; cost note | tutorial-heavy | Learner-first; honest replay limits | Spec choices 6,8 |
| 9 | Docs | Root README lists lab 04 + authoring exercise; `labs/01-the-loop/GAPS.md` notes replay limitation for prompt/schema edits (recorded payload/assistant messages; `--live` needed) and updates event counts/coverage only if changed (recount lab 04 events if needed); keep existing answer keys intact. | README only | Honest coverage and navigation | Spec choice 8 |
| 10 | Explorer | Record/render regenerates `labs/index.html` with 5 tabs (or 4 if provider slice not yet merged; coordinate after slice 10); no renderer code change unless live trace exposes a bug; run existing explorer/renderer tests. | manual HTML | Reuse generator | Spec codebase facts |

## Unknowns
- **Found:**
  - Extension API examples and hook docs confirm tool registration, command registration, `tool_result` patch return shape, and first/last tracer ordering (`first.ts`, extensions, `last.ts`).
  - `tool_result` catalog compare fields `["content", "isError"]`; renderer shows layer diffs; loadout tools/commands capture source/path; case-ponytail tests show expected `source: "extension"`.
  - Replay fixture limitation: recorded `before_provider_request` payload and assistant message are re-emitted; live tool execution still runs. Authoring README must direct prompt/schema edits to `--live`.
  - Slice 09 replay and slice 10 provider lab are in flight/unmerged at plan time; build after they merge; integrate `--live` and manifest replay fields.
- **Still to verify during build:**
  - Import resolution for `extension.ts` in `labs/` under pi loader; if fail, report/adjust imports to working style.
  - Whether `--tools bash` includes extension tool in active tools/provider schema; inspect live trace; adjust manifest prompt/tools if needed.
  - Deepseek model reliably calls `count_words` with prompt; may call bash; retry once if needed.
  - Actual `tool_result` event payload shape and whether first/last pair present for extension tool; verify hook output carried into canonical toolResult and request #2.
  - Actual turn count/prose; assertions presence-based.
  - Explorer tab count/test anchor expectations after 5 labs.

## Dependency Graph & Risks
- Depends on slices 09 (replay) and 10 (provider lab) merged to main; write docs only until then.
- Task 1 -> Task 2 -> Task 3 -> Task 4. Task 3 answer-key tests and README require actual trace.
- Risk (medium): model uses bash instead of count_words; explicit prompt + one retry; blocker if still no tool call.
- Risk (medium): extension import resolution fails; inspect pi module resolution; use working style; blocker if no resolution.
- Risk (medium): `tool_result` hook return shape or tool active state differs; inspect docs/trace, minimal adjust without losing hook demo.
- Risk (low): replay verification mixes; only verify baseline replay on committed extension; document edits need live.
- Risk (low): model prose varies; tests presence-based; no exact prose assertions.
- Risk (low): extra live call cost; one short recording, 2 requests; README notes optional live exercises cost.

## Tasks

### Task 1: Write `labs/04-extension-authoring/extension.ts`
- **Scope:** S (new file)
- **Depends on:** none
- **Read first:** `/Users/tylerreagan/.pi-bolt/pi-bolt-darwin-arm64/examples/extensions/hello.ts`, `docs/extensions.md` tool_result + commands sections, `labs/case-ponytail/README.md` style.
- **Files:** `labs/04-extension-authoring/extension.ts`
- **Acceptance criteria:**
  - [ ] Default export `(pi: ExtensionAPI)` registers `count_words` tool (`defineTool`, Type.Object `{ text: Type.String(...) }`, label "Count words", description clear, execute counts words robustly for empty/whitespace text, returns text `The text has N words.` + details `{ count }`), command `count` (description "Count words in the command arguments", handler notifies `${count} word(s)`), and `tool_result` hook appending tag `[tagged by authoring lab]` to `count_words` results only.
  - [ ] Code ~40-60 lines, commented where needed for learners, no unrelated imports/deps.
  - [ ] Loads in pi: optional smoke test `node tracer/record.mjs` with `--new-lab`? Better verify via Task 2 live run; if syntax/import error, fix before recording.
- **Verify:** inspect file; live record in Task 2.

### Task 2: Add manifest entry and live-record
- **Scope:** M (manifest + new lab files + index)
- **Depends on:** Task 1, slices 09/10 merged
- **Read first:** `labs/scenarios.json`, `tracer/record.mjs` current `--live`/replay behavior after slice 09.
- **Files:** `labs/scenarios.json` (add entry), new `labs/04-extension-authoring/trace.jsonl`, `trace.html`, `labs/index.html`
- **Acceptance criteria:**
  - [ ] Manifest entry per decision 4 with `record.replay: "04-extension-authoring/replay.json"` and extension path; `record.extensions` resolves to existing file.
  - [ ] `node tracer/record.mjs --scenario 04-extension-authoring --live` succeeds with default deepseek; trace facts: loadout tools include `count_words` source extension + bash; commands include `count` source extension; provider request tool schema includes count_words; canonical assistant message calls count_words with text input, stopReason toolUse; `tool_result` first/last pair present with tag only in last; effective toolResult message includes tag; second request wire tool result includes tag; final assistant stopReason stop; at least 2 requests/turns. If model calls bash instead, retry once with prompt "Call the count_words tool (not bash)..." and regenerate; if no count_words call after retry, report blocker.
  - [ ] Render explorer includes lab 04 tab; existing lab traces/html untouched; `node --test render/render.test.mjs` passes (if renderer bug, fix minimally in slice).
- **Verify:** node parse trace one-liner; inspect html/index; `git diff --stat`.

### Task 3: Replay fixture, answer-key tests, README
- **Scope:** M (new replay.json, tests, README)
- **Depends on:** Task 2
- **Read first:** `tracer/extract-replay.mjs`, `labs/answer-keys.test.mjs`, `labs/02-discovery/README.md`, `labs/01-the-loop/GAPS.md`.
- **Files:** `labs/04-extension-authoring/replay.json`, `labs/answer-keys.test.mjs`, `labs/04-extension-authoring/README.md`
- **Acceptance criteria:**
  - [ ] `node tracer/extract-replay.mjs labs/04-extension-authoring/trace.jsonl` creates replay.json; inspect turns count; save committed trace/html/index; `node tracer/record.mjs --scenario 04-extension-authoring` replays offline; `node tracer/diff.mjs <replayed trace> <saved committed trace>` reports match; restore committed trace/html/index byte-identical (`git checkout --`).
  - [ ] Answer-key test for lab 04 per decision 7; adjust paths/fields to actual recorded trace; no exact prose assertions; existing tests pass.
  - [ ] README per decision 8: code walkthrough, what trace shows, exercises (replay vs live limitation explicit), replay command, live command, restore command, answer key; mention dev docs? no.
  - [ ] Full test command passes.
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`; replay diff match; restore check.

### Task 4: Update README, GAPS, explorer; commit
- **Scope:** S–M (docs + commit)
- **Depends on:** Task 3
- **Files:** `README.md`, `labs/01-the-loop/GAPS.md`, ensure `labs/index.html` current, task docs
- **Acceptance criteria:**
  - [ ] Root README lists lab 04 and authoring exercise, notes replay vs live for extension edits; README lab count/table current.
  - [ ] GAPS replay limitation note added (recorded payload/assistant messages; prompt/schema edits need `--live`); event count/coverage updated only if actual lab 04 fires previously uncounted events (recount if changed; do not alter answer-key claims).
  - [ ] Full test command passes; `git status --short` clean after commit; commit message `Add extension-authoring lab with tiny tool/hook extension` (or similar); report sha, files, tests, trace facts, live model/calls, replay diff result, residual risks.
- **Verify:** full test command; `git status --short`; `git show --stat`.

### Checkpoint: After Task 4
- [ ] Full test command passes.
- [ ] Commit created and reported; existing lab traces untouched; lab 04 trace/html/replay/README/index committed.
