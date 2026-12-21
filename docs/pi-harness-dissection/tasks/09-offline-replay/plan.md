Consumer: the builder. Delete when this slice ships and is logged, or the idea closes.

# Plan: Deterministic offline replay — V1

Source spec: `docs/pi-harness-dissection/tasks/09-offline-replay/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/replay.ts` (new), `tracer/extract-replay.mjs` (new), `tracer/record.mjs`, `tracer/tracer.test.mjs`, `labs/01-the-loop/replay.json` (new), `labs/case-ponytail/replay.json` (new), `labs/02-discovery/replay.json` (new), `labs/scenarios.json`, `README.md`, lab READMEs' re-run sections, task docs.
- **Out of the slice:** changing `tracer/format.mjs` trace format, changing `tracer/core.ts`/`first.ts`/`last.ts`, changing existing committed `trace.jsonl`/`trace.html`/`labs/index.html` bytes, adding replay to `--new-lab`, provider-variety lab, extension-authoring exercise, deleting/altering answer-key tests.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Implement `tracer/extract-replay.mjs` and generate `replay.json` for all three labs
- [ ] Task 2: Implement `tracer/replay.ts` replay provider extension
- [ ] Task 3: Extend `tracer/record.mjs` CLI/manifest resolution and `buildCommand` for replay/offline
- [ ] Checkpoint: After Task 3
- [ ] Task 4: Add extractor/record tests in `tracer/tracer.test.mjs`
- [ ] Task 5: Verify offline replay of all three scenarios with real pi and restore committed traces
- [ ] Task 6: Document replay/offline/live/extract in README and lab READMEs
- [ ] Checkpoint: After Task 6

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Fixture JSON | `{ provider, model, api, turns: [{ request, response }] }` written pretty (JSON.stringify indent 2) | wrap in trace format | Sidecar readable, independent of trace v1; extractor regenerates | Spec choice 2 |
| 2 | Extractor selection | Read with `parseTrace`; use records from `phase === "first"` (verify committed traces have complete first-phase sequences); walk records in `seq` order; each `before_provider_request` starts a turn, its `data.payload` is `request`; the next `message_end` with `data.message?.role === "assistant"` supplies `response`; fail on request without following assistant reply, zero turns, or turns with differing provider/model/api | pair by pair id across phases | Committed traces log both first/last phases; picking first phase gives exactly 2/2/1 turns and avoids duplicate pairing | Spec choice 3/6 |
| 3 | Extractor CLI | `node tracer/extract-replay.mjs <trace.jsonl> [--out <path>]`; default `<trace dir>/replay.json`; prints written path; errors exit 1 with message on stderr, no partial file write | stdout JSON only | Matches record.mjs conventions; file is committed artifact | Spec choice 3 |
| 4 | Replay provider registration | In `replay.ts` factory: read `process.env.PI_REPLAY` (throw with clear message if missing/unreadable/bad JSON); validate header `provider/model/api` non-empty strings and `turns` non-empty array; call `pi.registerProvider(fixture.provider, { apiKey: "offline", api: fixture.api, streamSimple })` omitting `models`/`baseUrl` so built-in model catalog is kept | custom provider id | Preserves `provider:"deepseek"`, `model:"deepseek-flash"`, `api:"openai-completions"` in emitted messages and trace | Spec choice 1/6 |
| 5 | Replay stream semantics | Maintain a turn cursor; on each `streamSimple(model, context, options)`: verify `model.provider===fixture.provider`, `model.id===fixture.model`, `model.api===fixture.api`, and a turn remains (else throw/push error stream with clear message and end); call `await options?.onPayload?.(turn.request, model)` first (so `before_provider_request` fires with recorded payload; ignore replacement), call `await options?.onResponse?.({ status: 200, headers: {} }, model)` (if supported); build output assistant message from recorded `response` (do not mutate fixture); create stream via `createAssistantMessageEventStream` (or local compatible stream if virtual import unavailable); push `{type:"start", partial: output}`; for each recorded content block emit matching `*_start`, one `*_delta` with the full text/thinking, and `*_end` (toolCall: emit `toolcall_start`, `toolcall_delta` with JSON.stringify(arguments), `toolcall_end` with block.toolCall? follow exact event shape from custom-provider docs/example; ensure arguments parsed), then push `{type:"done", reason: output.stopReason ?? "stop", message: output}` and end stream. For stopReason `error`/`aborted`, preserve error message shape per contract | replay raw chunk events | Full-block events keep stream contract simple; answer keys/diff don't assert chunk counts | Spec choice 5/7 |
| 6 | Manifest field | Optional `record.replay` string path, resolved relative manifest dir like `record.cwd`; validate type string non-empty; each committed scenario's record block gets `"replay": "<lab>/replay.json"` | fixture discovered by convention | Explicit, testable, works with `--scenario all` | Spec choice 4 |
| 7 | Record CLI flags | `--live` boolean: disable replay even if manifest/flag says replay; `--replay <path>` string: explicit fixture path (resolved absolute or relative to cwd? resolve relative current cwd like `--ext`, document it); conflict if `--live` and `--replay` both given; reject with `--new-lab`; allow positional form with `--replay` (then adds replay args/env and model from fixture) | `--no-replay`; env-only | Clear refresh path and override; matches existing CLI style | Spec choice 4 |
| 8 | Replay fixture resolution in record.mjs | New helper e.g. `readReplayFixture(path)` validates exists, parses JSON, requires non-empty string `provider/model/api` and non-empty `turns` array; returns `{ path, provider, model, api }`; errors before spawn with message naming fixture; `resolveScenario` returns `replay` path if valid string (does not read contents) | validate in extension only | Fail fast in CLI with better path; extension still validates metadata at run | Spec choice 6 |
| 9 | Replay command shape | `buildCommand({ ..., replay })`: live args unchanged when no replay. When replay present: after `-e first.ts`, push `-e <dir>/replay.ts` (before scenario extensions? choose immediately after first.ts), then scenario extensions, then `-e last.ts`; push `--offline`, `--model <provider>/<model>`; `extra` still replaces `-p prompt` when provided; env gets `PI_TRACE` and `PI_REPLAY: resolve(replay.path)`. Keep discovery/default flags `-ne -a --no-session` or `-ne -ns -np -nc --no-session` unchanged | `--provider` + `--model` | Single unambiguous model arg per pi CLI docs; keep tracer geometry visible | Spec choice 5 |
| 10 | `--scenario all` replay | Resolves each scenario's replay; if a scenario lacks replay (e.g. new lab) runs live as before unless `--replay` given, where custom path applies to each (must match each model? error if mismatch at runtime; document `--replay` is for single lab) | require every scenario replay | Minimal; committed three all have replay | Spec choice 4 |
| 11 | Docs spots | Root `README.md` recorder usage + offline replay section; update re-run paragraphs in `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`, `labs/02-discovery/README.md` to say replay is default, `--live` re-records with model, `--replay` custom fixture; note fidelity limits (recorded payload/message, no wire conversion) and `extract-replay.mjs` | only root README | Learner follows lab README re-run command | Spec success criterion 6 |

## Unknowns
- **Found:**
  - `tracer/format.mjs` exports `parseTrace(text)`; committed trace records have `event`, `data`, `phase`, `seq`, `pair`, `t`.
  - Committed first-phase sequences: `01-the-loop` 2 requests / 2 assistant message_ends; `case-ponytail` 2/2; `02-discovery` 1/1. `message_end` also fires for system/user/toolResult roles; filter role assistant.
  - `tracer/record.mjs` currently returns `{cmd,args,env}` from `buildCommand`; `recordRun` passes env to spawn; `main` exit handling via `exitOnFailure`; `scaffoldLab` rejects unrelated flags per `parseArgs` rules.
  - Pi loader supports virtual modules `@earendil-works/pi-ai` for `-e` extensions (`loader.js:62-73`), including `createAssistantMessageEventStream`; `docs/custom-provider.md:178-204` describes stream contract and hooks.
- **Still to verify during build:**
  - Exact `onPayload` return expectation (whether returning payload or undefined is fine) and `onResponse` response argument shape; inspect installed `sdk.js:260-280` and `extensions/runner.js:1084-1101` while implementing.
  - Exact `AssistantMessageEvent` shapes for `toolcall_start/delta/end` (use `partial`/`contentIndex`/`delta`/`toolCall` fields from installed types d.ts or compat docs) so real pi accepts the stream; test via real offline run in Task 5.
  - Whether `pi --model deepseek/deepseek-flash --offline` with the overridden provider needs `--provider deepseek`; try `--model provider/id` first per docs, fall back to adding `--provider` if resolver complains and note in plan.
  - Whether virtual import works from `tracer/replay.ts` under compiled pi-bolt binary; if not, build stream object locally (no import) matching `custom-provider.md` contract.

## Dependency Graph & Risks
- Task 1 -> Task 5; Task 2 -> Task 3 -> Task 4 -> Task 5; Task 5 -> Task 6.
- Risk (medium): replay stream event generation is easy to get subtly wrong; Task 5 must run real pi offline and inspect trace/diff for all three labs, not just unit tests.
- Risk (medium): extractor duplicate phase handling — assert exact turn counts 2/2/1 and equality against trace payloads/messages in tests.
- Risk (medium): re-running record in Task 5 overwrites committed trace/html/index; worker must save originals or `git checkout -- labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html labs/case-ponytail/trace.jsonl labs/case-ponytail/trace.html labs/02-discovery/trace.jsonl labs/02-discovery/trace.html labs/index.html` before finishing, and keep `replay.json` files + unrelated changes.
- Risk (low): model resolver needs `--provider`; adjust `buildCommand`/tests together and document exact args.
- Risk (low): replay turn cursor shared per extension instance; one pi process per recording, no concurrency assumed (document).

## Tasks

### Task 1: Implement `tracer/extract-replay.mjs` and generate fixtures
- **Scope:** M (new script + 3 fixtures)
- **Depends on:** None
- **Read first:** `tracer/format.mjs` (`parseTrace`), `labs/01-the-loop/trace.jsonl` structure via node one-liner, existing CLI scripts for error/usage style (`tracer/diff.mjs`, `tracer/record.mjs`).
- **Files:** `tracer/extract-replay.mjs`, `labs/01-the-loop/replay.json`, `labs/case-ponytail/replay.json`, `labs/02-discovery/replay.json`
- **Acceptance criteria:**
  - [ ] CLI parses `<trace.jsonl> [--out <path>]`, `--help`; default output `<trace dir>/replay.json`; writes only on success; clear error to stderr and exit 1 for missing file, parse failure, no model turns, request without assistant response, or inconsistent provider/model/api.
  - [ ] Uses `parseTrace`; selects first-phase records in seq order; pairs each `before_provider_request` payload with next assistant `message_end`; deep-clones values so fixture has resolved objects (no `$ref`).
  - [ ] Fixtures committed for all three labs via `node tracer/extract-replay.mjs labs/<lab>/trace.jsonl`; turn counts 2, 2, 1; spot-check provider/model/api and first/second turn request/response.
- **Verify:** run extractor on all three traces; node one-liner checks turn counts and that each turn request equals trace payload and response equals trace assistant message.

### Task 2: Implement `tracer/replay.ts`
- **Scope:** M (1 new file)
- **Depends on:** Task 1
- **Read first:** `/Users/tylerreagan/.pi-bolt/pi-bolt-darwin-arm64/docs/custom-provider.md:1-220`, `examples/extensions/custom-provider-anthropic/index.ts:440-560`, installed `dist/core/extensions/runner.js:1084-1101`, `dist/core/sdk.js:260-280`, `dist/providers/compat` event-stream helper, installed `@earendil-works/pi-ai` types for stream events/AssistantMessage.
- **Files:** `tracer/replay.ts`
- **Acceptance criteria:**
  - [ ] Reads `process.env.PI_REPLAY`, validates fixture shape (`provider/model/api` strings, non-empty `turns` array with `request` object and `response` message object); clear throw/error if missing or malformed.
  - [ ] Registers provider override for `fixture.provider` with `apiKey: "offline"`, `api: fixture.api`, `streamSimple`; no `models`/`baseUrl` so built-in catalog stays.
  - [ ] `streamSimple` validates model provider/id/api match fixture; uses next turn cursor and fails loudly on extra call; calls `onPayload(turn.request, model)` and `onResponse({status:200,headers:{}}, model)` (if available) so tracer records `before_provider_request`; emits `start`, full-block content events (`text_*`, `thinking_*`, `toolcall_*`) matching recorded assistant message, then one `done` event with recorded message (preserving content/usage/cost/stopReason/provider/model/api/durationMs); closes stream. Error/aborted stopReason path follows contract.
  - [ ] No network calls; works with virtual import `@earendil-works/pi-ai` (or local compatible stream implementation documented if import fails).
- **Verify:** node syntax/type load via `node --check` not applicable to TS with type imports; rely on real pi run in Task 5 and a small direct import test if practical without pi.

### Task 3: Extend `tracer/record.mjs` for replay/live/offline
- **Scope:** M (1 file)
- **Depends on:** Tasks 1, 2
- **Read first:** `tracer/record.mjs` parseArgs/resolveScenario/buildCommand/recordRun/main/scaffoldLab; `render/trace-to-html.mjs` usage of buildCommand? (record only).
- **Files:** `tracer/record.mjs`
- **Acceptance criteria:**
  - [ ] `parseArgs`: `--live` boolean, `--replay <path>` string; `--live` + `--replay` error; both rejected with `--new-lab` (or if allowed, consistent; choose reject and test); `--replay` allowed with `--scenario` and positional; USAGE updated.
  - [ ] `resolveScenario`: validates optional `record.replay` non-empty string, resolves relative manifest dir, returns `replay` path; scenario opt passed through main to `recordRun`/`buildCommand`.
  - [ ] `buildCommand`: no replay -> exact current live args/env unchanged; replay -> same as live plus `-e <dir>/replay.ts` after `first.ts`, `--offline`, `--model <provider>/<model>`, and env `PI_REPLAY: resolve(fixturePath)`. `extra`/prompt handling, tools, discovery/default flags preserved.
  - [ ] Replay fixture loaded/validated before spawn (`readReplayFixture`): missing/unreadable/bad JSON/missing provider|model|api/turns -> clear error and exit 1; `--scenario` uses manifest replay unless `--live`, or `--replay` override; `--scenario all` uses each lab's replay. `--new-lab` remains live and rejects replay/live.
- **Verify:** `node tracer/record.mjs --help`; unit tests in Task 4.

### Checkpoint: After Task 3
- [ ] `node --test tracer/tracer.test.mjs` (expect existing tests pass before Task 4 updates? Update tests in Task 4 immediately after; run full suite after).
- [ ] `git diff --stat` limited to expected files.

### Task 4: Add extractor and record/replay tests
- **Scope:** M (1 file)
- **Depends on:** Tasks 1, 2, 3
- **Read first:** `tracer/tracer.test.mjs` existing fake-pi tests and buildCommand/resolveScenario tests; `labs/answer-keys.test.mjs` conventions.
- **Files:** `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] Extractor test: run extractor on a temp trace built with `createTraceWriter`/parse or committed trace copied to temp; assert fixture turn pairing/order/equality; assert error cases (no turns, missing assistant reply, mismatched metadata) exit 1 and write no file.
  - [ ] `resolveScenario` test: `record.replay` string resolves relative manifest dir; non-string/empty throws naming `record.replay`.
  - [ ] `parseArgs` tests: `--scenario ... --live`, `--replay path`, `--live --replay` conflict, `--replay` with `--new-lab` rejection, missing value.
  - [ ] `buildCommand` tests: live args unchanged (existing tests); replay args include replay extension after first.ts, `--offline`, `--model provider/model`, env PI_REPLAY + PI_TRACE; discovery replay args still include `-ne -a --no-session`.
  - [ ] Fake-pi CLI integration test: `record.mjs --scenario 01-the-loop --manifest <temp manifest with replay fixture>` passes replay args/env to fake pi; `--live` does not; invalid fixture errors before spawn (fake pi not called).
  - [ ] Existing tests pass.
- **Verify:** `node --test tracer/tracer.test.mjs`.

### Task 5: Verify real offline replay for all three scenarios
- **Scope:** M (verification + fixes if needed)
- **Depends on:** Task 4
- **Read first:** committed replay.json, `tracer/diff.mjs` CLI.
- **Files:** no committed trace changes (temporary verification only; restore with `git checkout --`); fixes to replay.ts/record.mjs/extract script as needed.
- **Acceptance criteria:**
  - [ ] Save copies of committed `labs/*/trace.jsonl`, `trace.html`, `labs/index.html` (or use git restore).
  - [ ] Run `node tracer/record.mjs --scenario 01-the-loop`, `--scenario case-ponytail`, `--scenario 02-discovery` offline (no model network/auth); each exits 0 and produces trace with 2/2/1 turns.
  - [ ] `node tracer/diff.mjs labs/01-the-loop/trace.jsonl <saved-original>` reports `traces match` (exit 0); same for case-ponytail and 02-discovery. If diff reports only ignorable stream/chunk differences, document exact differences and confirm answer-key tests pass against replayed trace; otherwise fix replay.
  - [ ] Restore committed trace/html/index bytes with `git checkout -- labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html labs/case-ponytail/trace.jsonl labs/case-ponytail/trace.html labs/02-discovery/trace.jsonl labs/02-discovery/trace.html labs/index.html`; `git status --short` shows only intended slice files (new replay.json + code/docs).
- **Verify:** commands above; `git status --short` clean of trace/html/index changes.

### Task 6: Document replay/offline/live/extract
- **Scope:** S–M (docs)
- **Depends on:** Task 5
- **Read first:** `README.md` recorder/scenario sections, `labs/01-the-loop/README.md` `## Re-run it yourself`, `labs/case-ponytail/README.md`, `labs/02-discovery/README.md` re-run section.
- **Files:** `README.md`, `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`, `labs/02-discovery/README.md`
- **Acceptance criteria:**
  - [ ] Root README documents `node tracer/record.mjs --scenario <id>` default replay, `--live` for fresh model recording, `--replay <path>`, `record.replay` manifest field, `node tracer/extract-replay.mjs <trace.jsonl> [--out path]`, and fidelity limits (recorded payload re-emitted via onPayload, recorded assistant messages, no wire conversion/chunk timing; offline but still needs pi binary).
  - [ ] Lab READMEs re-run sections say the command replays offline; note `--live` re-records with the model and changes prose; update 02 wording about model answer varying between live runs vs replay determinism; keep existing trace facts/answer keys intact.
  - [ ] `labs/01-the-loop/GAPS.md` provider/format note consistent (replay doesn't add provider formats); add one line if helpful.
- **Verify:** `grep -n "replay\|--live\|offline" README.md labs/*/README.md`.

### Checkpoint: After Task 6
- [ ] Full test command `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
- [ ] `git status --short` / `git diff --stat` only slice files; committed traces/html/index unchanged; replay.json files present.
- [ ] Commit slice files with message `Add deterministic offline replay` (or similar); report tests, commit sha, verification results, and residual risks.
