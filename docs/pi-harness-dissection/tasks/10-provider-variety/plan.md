Consumer: the builder. Delete when this slice ships and is logged, or the idea closes.

# Plan: Provider variety — Anthropic wire format — V1

Source spec: `docs/pi-harness-dissection/tasks/10-provider-variety/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/record.mjs`, `tracer/tracer.test.mjs`, `render/trace-to-html.mjs`, `render/render.test.mjs`, `labs/scenarios.json`, new `labs/03-anthropic-wire/{README.md,trace.jsonl,trace.html,replay.json}`, `labs/index.html`, `labs/answer-keys.test.mjs`, `README.md`, `labs/01-the-loop/GAPS.md`, task docs.
- **Out of the slice:** existing lab traces/fixtures/HTML (except explorer `labs/index.html` regeneration), replay extension changes beyond mismatch/model handling, Responses/Google wire formats, extension-authoring lab, auth changes.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Add `record.model` support (resolve, validate, live `--model`, replay consistency) in `tracer/record.mjs`
- [ ] Task 2: Add renderer Anthropic-payload support and synthetic renderer tests
- [ ] Task 3: Add record/renderer unit tests for model handling and Anthropic notes
- [ ] Checkpoint: After Task 3
- [ ] Task 4: Add `03-anthropic-wire` manifest entry and live-record the lab through `opencode-go/claude-haiku-5-5`
- [ ] Task 5: Generate replay fixture, verify offline replay/diff, add answer-key tests and lab README
- [ ] Task 6: Update README, GAPS, explorer; commit
- [ ] Checkpoint: After Task 6

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Manifest model field | Optional `record.model` non-empty string; reject non-string/empty naming `record.model`; `resolveScenario` returns `model: rec.model` | top-level `model` | Fits existing record block (`cwd/tools/prompt/discovery/extensions/replay`) | Spec choice 3 |
| 2 | Live `--model` arg | `buildCommand({..., model})`: if not replay and model present, push `["--model", model]` after tools or before tracer `-e` (keep exact order documented in tests; suggest after `--tools`/`-a` flags, before `-e first.ts`) | `--provider` split | Pi accepts `--model provider/id`; minimal args | Spec choice 3 |
| 3 | Replay + record.model | `resolveReplayFixture` already returns `provider/model`; when replay active and `record.model` present, compare `record.model === "${fixture.provider}/${fixture.model}"`, error before spawn if mismatch; replay adds `--model` from fixture as slice 09 defines | ignore record.model | Fail loudly on fixture/model drift; one source of truth offline | Spec choice 3 |
| 4 | Record CLI positional form | `--model` CLI flag optional for positional/`--new-lab`? Keep minimal: scenario `record.model` only for this slice; `-- --model x` via extra already possible? `extra` replaces prompt so not usable; add optional CLI `--model <value>` for positional/new-lab only if trivial and tested; not required by success criteria | no CLI flag | Scope is scenario manifest; avoid extra surface | Spec choice 3 minimal |
| 5 | Renderer wire helpers | Add `wireSystem(payload)`: return payload.system when present; `wireMessages(payload)`: if system present return `[{role:"system", content: payload.system, _topLevel:true}, ...payload.messages]` else payload.messages. Use wireMessages for chips/count/preview/new-offset; `payloadDetails` renders top-level system row labelled `system (top-level field)` before messages, and excludes payload.system from Request settings only if showing separately (or keep settings raw without system? show separately, rest settings as before minus messages/tools/system). Tool schema name already `t.function?.name ?? t.name`. | duplicate logic per function | Single place to handle both formats; existing OpenAI outputs unchanged because wireSystem(openai payload)=undefined | Spec choice 4 |
| 6 | Anthropic conversion notes | In `conversionView`: note condition checks `cws` system or payload.system; if payload.system note `the system message became the top-level <code>system</code> field.`; scan wire messages and for content arrays: assistant block `type === "tool_use"` note `the assistant's <code>toolCall</code> content became a <code>tool_use</code> content block (<code>name</code>).`; user content block `type === "tool_result"` note `pi's <code>toolResult</code> message became a <code>tool_result</code> content block in a <code>user</code> message (tool_use_id=...).`; `type === "thinking"` note `thinking stayed a thinking content block.`; skip OpenAI-only notes (`role === "tool"`, `tool_calls`, `reasoning_content`) when payload.system exists/Anthropic shape. Keep OpenAI notes for OpenAI payloads. | notes only when payload.system | Accurate contrast; no false claims | Spec choice 5 |
| 7 | Payload previews | `payloadPreview` for virtual top-level system returns char count like current system role; for Anthropic content arrays use existing `textOf` or summarize blocks: `tool_use <name>`, `tool_result`, thinking length; ensure no crash on array content. Existing previews for OpenAI unchanged. | raw JSON string | Chips readable and accurate | Spec choice 4 |
| 8 | Lab 03 manifest | Add entry: id `03-anthropic-wire`, name `Provider variety · Anthropic wire format`, description noting same loop via opencode-go/claude-haiku-5-5, trace `03-anthropic-wire/trace.jsonl`, record `{ cwd: "01-the-loop/fixture", tools: "bash", prompt: <lab 01 prompt>, extensions: [], model: "opencode-go/claude-haiku-5-5", replay: "03-anthropic-wire/replay.json" }` | new fixture dir | Same prompt/fixture isolates provider wire format | Spec choice 2 |
| 9 | Live record procedure | Before committing, probe model availability with a small `pi --model opencode-go/claude-haiku-5-5 -p "Reply with OK"` or go straight to `node tracer/record.mjs --scenario 03-anthropic-wire --live`; ensure trace has 2 model requests, first assistant tool call to bash, tool result, second final reply; if model id/auth fails, try another `opencode-go` `anthropic-messages` model from `~/.pi/agent/models-store.json`, update manifest/README/assertions, report; if no provider works, stop with blocker | fake provider | Real recorded wire format required | Spec risk medium |
| 10 | Replay fixture | Run `node tracer/extract-replay.mjs labs/03-anthropic-wire/trace.jsonl` to create replay.json; run `node tracer/record.mjs --scenario 03-anthropic-wire` (offline) into worktree, diff with saved committed trace (`node tracer/diff.mjs`), restore committed trace/html/index with git checkout if replay overwrote them, or verify via temp copies; ensure replay fixture remains | hand-written | Reuses slice 09 machinery, ensures offline reproducibility | Spec success criteria 3 |
| 11 | Answer-key assertions | In `labs/answer-keys.test.mjs` add test for lab 03: parse trace; assert header loadout tools bash; `before_provider_request` payloads: `payload.system` defined (string or array), `payload.messages` has no role system; first payload tools schema uses `input_schema` (or raw shape verify against trace); first request wire assistant has content block `tool_use` with name `bash` and input.command present (after tool call); second request wire messages include a user message with `tool_result` block whose `tool_use_id` matches tool_use id; canonical message_end assistant content includes toolCall with name bash, stopReason toolUse; toolResult message role; final assistant stopReason stop; same 2 requests/turns; do not assert model prose. If actual trace has different block field names (e.g., tool_call_id), follow recorded trace and note. | exact equality | Presence-based and portable; verifies wire shape | Spec choice 6 |
| 12 | Renderer test | In `render/render.test.mjs` create a minimal synthetic trace with Anthropic-shaped before_provider_request (top-level system string, messages user/assistant tool_use/user tool_result, tools input_schema) and render page; assert top-level system label/note, tool_use and tool_result notes present, no `role tool`/`reasoning_content`/`tool_calls[]` notes; assert OpenAI conversion test still passes; optionally render committed lab 03 page via explorer test (already anchor-checked) and check no unmapped/gap count/errors. | only committed trace | Fast regression without live/record dependency | Spec success criterion 4 |
| 13 | Docs | README: list lab 03, document `record.model`, note live refresh `--live`; lab 03 README: compare to lab 01, wire shape explainer, answer key, replay re-run, live refresh, diff command; GAPS section 5 update; keep answer keys citations intact; update explorer via record/render. | only lab README | Learner path and honesty | Spec choice 7 |

## Unknowns
- **Found:**
  - `~/.pi/agent/auth.json` has `opencode-go` provider entry; `models-store.json` opencode-go models include `claude-haiku-5-5` with `api: anthropic-messages`.
  - Renderer `payloadPreview`/`payloadDetails`/`conversionView`/`requestVisual` code locations as in spec codebase facts; existing conversion view rows use `payload.messages`.
  - `labs/01-the-loop/fixture` exists and contains two files (per lab 01 trace); same prompt accepted by lab 01.
- **Still to verify during build:**
  - Actual `opencode-go/claude-haiku-5-5` call succeeds non-interactively and model calls bash; trace may have different usage/response fields or system prompt; inspect and adjust assertions/README only to recorded facts.
  - Anthropic payload exact field names (`system`, `messages[].content[].type`, `tool_result.tool_use_id`, `tool_use.input`, `tools[].input_schema`); verify in first committed trace before writing notes/tests.
  - Whether pi requires `--provider opencode-go` alongside `--model opencode-go/claude-haiku-5-5`; try `--model` first; add `--provider` to buildCommand if needed (then update tests/docs and note relation to replay args from slice 09).
  - Renderer explorer test anchor expectations when new lab has tool calls; ensure session/tools stages exist.
  - Slice 09 replay implementation interface (file/flag names) after cherry-pick; integrate without duplicating validation logic.

## Dependency Graph & Risks
- Task 1 -> Task 3 -> Task 4 -> Task 5 -> Task 6; Task 2 -> Task 3 -> Task 4/Task 5. Depends on slice 09 (replay) merged to main before build.
- Risk (medium): `opencode-go` model probe fails or costs; keep one live recording only, no retries with huge prompts; if fail, report blocker and try alternative authenticated anthropic-messages model.
- Risk (medium): rendering assumptions about message counts/new markers; use synthetic 2-request Anthropic trace test and verify committed page HTML.
- Risk (medium): Anthropic response may include only text if model ignores tool prompt; adjust prompt minimally? Keep same prompt for comparability first; if model still doesn't call tool, consider rerunning once; if still no tool, record and adjust spec/answer key to actual trace with note, but target is tool loop.
- Risk (low): `record.model` accidentally passes `--model` for existing labs; test live args for labs 01/02 unchanged.
- Risk (low): replay mismatch validation depends on slice 09 `resolveReplayFixture` shape; read record.mjs after merge before editing.

## Tasks

### Task 1: Add `record.model` support in `tracer/record.mjs`
- **Scope:** S (1 file)
- **Depends on:** slice 09 merged
- **Read first:** `tracer/record.mjs` after slice 09 (`resolveScenario`, `buildCommand`, replay fixture helper).
- **Files:** `tracer/record.mjs`
- **Acceptance criteria:**
  - [ ] `resolveScenario` reads optional `record.model`; if present must be non-empty string, else throw naming `record.model`; returns `model: rec.model` (undefined when absent).
  - [ ] `buildCommand` when not replay and `model` non-empty adds `--model <model>` to args (documented order); when replay, args unchanged from slice 09 fixture model behavior; if replay + model provided and `model !== `${fixture.provider}/${fixture.model}`` throw clear mismatch error before spawn.
  - [ ] `recordRun`/`main` pass `model` through; existing scenarios without `record.model` produce byte-identical live args.
- **Verify:** unit tests in Task 3.

### Task 2: Renderer Anthropic-payload support
- **Scope:** M (1 file)
- **Depends on:** None (but inspect after Task 4 actual payload for exact fields)
- **Read first:** `render/trace-to-html.mjs` lines around `payloadDetails`, `payloadPreview`, `conversionView`, `requestVisual`; `render/render.test.mjs` existing payload tests.
- **Files:** `render/trace-to-html.mjs`
- **Acceptance criteria:**
  - [ ] Helpers display top-level `system` as a wire system message (row labelled top-level, chip/count include it) without breaking OpenAI payload display where system stays inside `messages`.
  - [ ] `payloadDetails` does not lose top-level system; shows tool schemas via `function.name ?? name`; request settings exclude only displayed top-level system/messages/tools as intended.
  - [ ] `conversionView` branches: Anthropic payload adds accurate notes for top-level `system`, `tool_use`, `tool_result`, thinking blocks; no OpenAI-only notes; OpenAI payload behavior/output unchanged (existing tests pass).
  - [ ] `payloadPreview` handles array content blocks and top-level system safely.
- **Verify:** `node --test render/render.test.mjs` after Task 3.

### Task 3: Add unit tests for `record.model` and Anthropic rendering
- **Scope:** M (2 files)
- **Depends on:** Tasks 1, 2
- **Read first:** `tracer/tracer.test.mjs` scenario/buildCommand/replay tests; `render/render.test.mjs` payload/conversion/explorer tests.
- **Files:** `tracer/tracer.test.mjs`, `render/render.test.mjs`
- **Acceptance criteria:**
  - [ ] tracer tests: `resolveScenario` model absent/valid/invalid; `buildCommand` live with model adds `--model` in expected position; live without model unchanged; replay + matching model works; replay + mismatched model errors naming both; scenario run passes model into buildCommand; invalid model error before spawn.
  - [ ] renderer test: synthetic Anthropic trace (at least 2 requests with top-level system, tool_use/tool_result blocks, input_schema tool) renders top-level system row, notes `top-level system`, `tool_use`, `tool_result`, no `role tool`/`reasoning_content`/`tool_calls[]`; counts/chips include system; existing OpenAI tests still pass.
  - [ ] all existing tests pass.
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`.

### Checkpoint: After Task 3
- [ ] Full test command passes.
- [ ] `git status --short` only expected files; no lab traces modified yet.

### Task 4: Add lab 03 manifest and live-record
- **Scope:** M (manifest + new lab files + trace/html/index + replay fixture)
- **Depends on:** Task 3
- **Read first:** `labs/scenarios.json`, `labs/01-the-loop/README.md`, `tracer/record.mjs`, current `labs/index.html` anchor conventions, `render/trace-to-html.mjs` explorer generation.
- **Files:** `labs/scenarios.json` (add entry), new `labs/03-anthropic-wire/trace.jsonl`, `trace.html`, `replay.json`, `labs/index.html`
- **Acceptance criteria:**
  - [ ] Manifest entry with id `03-anthropic-wire`, same prompt/fixture/tools as lab 01, `record.model: "opencode-go/claude-haiku-5-5"`, `record.replay: "03-anthropic-wire/replay.json"`, trace/html paths.
  - [ ] Probe/record live: `node tracer/record.mjs --scenario 03-anthropic-wire --live` (after temporary replay absent or with `--live`) succeeds using authenticated `opencode-go`; trace has provider/model/api `opencode-go`/`claude-haiku-5-5`/`anthropic-messages`, at least one `before_provider_request` payload with top-level `system` and `tool_use`/`tool_result` shapes, canonical assistant toolCall bash and final stop. If model doesn't call tool, retry once; if unavailable, report blocker before committing fake data.
  - [ ] Generate `replay.json` with `node tracer/extract-replay.mjs labs/03-anthropic-wire/trace.jsonl`; inspect turns count.
  - [ ] Render explorer includes lab 03 tab with anchors; existing lab traces unchanged (`git diff --stat labs/01-the-loop labs/case-ponytail labs/02-discovery` empty).
- **Verify:** parse trace facts with node one-liner; `git diff --stat` check.

### Task 5: Verify replay/diff and add lab 03 answer-key tests + README
- **Scope:** M (answer-key tests + lab README)
- **Depends on:** Task 4
- **Read first:** `labs/answer-keys.test.mjs`, `labs/02-discovery/README.md` format.
- **Files:** `labs/answer-keys.test.mjs`, `labs/03-anthropic-wire/README.md`
- **Acceptance criteria:**
  - [ ] Save committed lab 03 trace/html/index; run `node tracer/record.mjs --scenario 03-anthropic-wire` offline (should use replay); `node tracer/diff.mjs <replayed trace> <saved committed trace>` reports match; restore committed files byte-identical with `git checkout --` (keep replay.json, README, etc.).
  - [ ] Answer-key tests for lab 03 assert settled choice 6 facts against committed trace (provider/model/api, top-level system/no system role in payload.messages, tools use input_schema/name, wire assistant tool_use bash with input command, wire user tool_result with matching tool_use_id, canonical assistant toolCall/toolResult, stop reasons `toolUse` then `stop`, 2 requests/turns; presence-based no prose assertions). Adjust to actual recorded shape and document.
  - [ ] Lab README: setup (same fixture/prompt as lab 01, model/provider), what to look for (top-level system, input_schema, tool_use/tool_result, canonical context unchanged), compare with lab 01 (`node tracer/diff.mjs labs/01-the-loop/trace.jsonl labs/03-anthropic-wire/trace.jsonl`), answer key, replay command, live refresh `node tracer/record.mjs --scenario 03-anthropic-wire --live`, note replay fixtures preserve recorded payload and don't recompute conversion.
  - [ ] Full test command passes.
- **Verify:** test command; offline replay diff check; restore trace/html/index.

### Task 6: Update README, GAPS, explorer; commit
- **Scope:** S–M (docs + commit)
- **Depends on:** Task 5
- **Files:** `README.md`, `labs/01-the-loop/GAPS.md`, ensure `labs/index.html` current
- **Acceptance criteria:**
  - [ ] Root README lists lab 03, documents `record.model` (live `--model`; replay uses fixture model and mismatch errors), mentions `opencode-go/claude-haiku-5-5` as Anthropic wire example; recorder usage matches actual flags.
  - [ ] `labs/01-the-loop/GAPS.md` section 5 updated honestly: chat-completions and Anthropic-messages recorded; Responses/Google etc. untested; replay still does not recompute conversion; counts/other sections untouched.
  - [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes; `git status --short` clean; commit slice files with message `Add provider-variety lab with Anthropic wire format` (or similar); report sha, changed files, tests, live record model used, diff result, residual risks.
- **Verify:** full test command; `git status --short`; `git show --stat`.

### Checkpoint: After Task 6
- [ ] Full test command passes.
- [ ] Committed only slice files; existing lab traces untouched; replay.json for lab 03 present; lab 03 trace/html/index current.
- [ ] Commit created and reported.
