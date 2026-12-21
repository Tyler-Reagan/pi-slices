Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Trace diff — V1

Source spec: `docs/pi-harness-dissection/tasks/03-trace-diff/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/diff.mjs` (new), `tracer/tracer.test.mjs`, `README.md`.
- **Out of the slice (files and areas):** `tracer/format.mjs`, `tracer/record.mjs`, `tracer/core.ts`, `tracer/first.ts`, `tracer/last.ts`, `render/`, `catalog/`, `snapshot/`, `labs/` (including traces, pages, `labs/scenarios.json`, `labs/index.html`), `docs/pi-harness-dissection/breakdown.md`. No new dependencies, no file writes.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Implement effective-view normalization and comparison core
- [ ] Task 2: Add CLI resolution, report formatting, and error handling
- [ ] Checkpoint: After Tasks 1-2
- [ ] Task 3: Document trace-diff usage in README

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Input resolution | Each positional arg is a scenario id when found in the manifest (default `labs/scenarios.json`, override `--manifest`), else a trace path; manifest resolves scenario traces via `resolveScenario` | Ids only / paths only | User asked for both scenario pairs and arbitrary trace paths | User (spec) |
| 2 | Default manifest missing | Treat as empty manifest so direct trace paths still work outside the repo; explicit `--manifest` unreadable/invalid is exit 2 | Exit 2 on any missing manifest | Spec only requires explicit manifest errors | Standing default |
| 3 | Effective view | Group parsed records by `pair`; choose the `last` record when present else the `first`; order by earliest record `seq`; exclude the synthetic `loadout` record; loadout compares header `loadout` | Compare raw records | Shows final state after extensions, same view as renderer | Standing default |
| 4 | Volatility filter | Ignore header `run`, `startedAt`, `cwd`, `argv`; record `t`; and object keys named `timestamp` recursively; compare everything else as-is | Normalize ids/content too | Matches user-settled scope; keeps real differences visible | User (spec) |
| 5 | Report sections | Fixed order: metadata, loadout, provider requests, loop, events; each section prints `(no differences)` when equal; overall `traces match` only when nothing differs | Only print differing sections | Deterministic readable report | Standing default |
| 6 | Provider request events | Use effective `before_provider_request` records, aligned by turn index; diff `data` (the captured request payload) by JSON paths | Diff full recorded event data | Payload diff is what the model sees | Standing default |
| 7 | Loop fields | Per effective `turn_end` record, compare `message.stopReason`, `message.usage` numeric/cost fields, and `continue`/`outcome`; align by `turnIndex` | Whole turn_end data | Captures stop reason, tokens/cost, loop continuation without tool-content noise | Standing default |

## Unknowns
- **Found:**
  - `tracer/format.mjs:142-169` — `parseTrace(text)` returns `{ meta, records }`; records `{ phase, seq, pair, t, event, data }`; header may carry `loadout`, and parseTrace prepends a synthetic `loadout` record at `seq: -1` when present (`:165-166`).
  - `tracer/record.mjs:54-78` — `resolveScenario(manifest, id, manifestDir)` returns `{ trace, html, ... }` with absolute paths; exported at `:54`; default manifest at `tracer/record.mjs:13`.
  - `tracer/tracer.test.mjs:1-3` — tests use `node:test`, `node:assert/strict`, and `node --test render/render.test.mjs tracer/tracer.test.mjs`; CLI spawn tests live around `tracer/tracer.test.mjs:329` and use `spawnSync(process.execPath, [root(...), ...])`.
  - Committed traces `labs/01-the-loop/trace.jsonl` and `labs/case-ponytail/trace.jsonl`: 55 parsed records each (28 effective incl. loadout); effective provider event name is `before_provider_request` (not `provider_request`); `turn_end.data` has `turnIndex`, `message.stopReason`, `message.usage`, `continue`, `outcome`; both headers lack `piVersion`; ponytail loadout has 7 commands vs 0; payloads differ in `messages` both turns while `tools` matches; turn stop/usage totals vanilla `toolUse/976`, `stop/1166` vs ponytail `toolUse/1636`, `stop/1830`.
  - `render/trace-to-html.mjs:35` has local unexported `diffPaths`; do not import or modify it.
  - `tracer/record.mjs:153` — main guard pattern uses `realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)`.
- **Still to verify:** none. Value summary formatting is implementation detail; truncate to one line and cap around 80 chars.

## Dependency Graph & Risks
- Task 1 (comparison core) -> Task 2 (CLI wrapper + tests) -> Task 3 (docs).
- Risk (medium): pair grouping/order can drop or duplicate events; verify against committed traces that effective event sequence has 27 names and matches between them, and that synthetic loadout never appears as an event.
- Risk (medium): `before_provider_request` data shape may be wrapped (e.g. `{ payload }`); inspect committed trace during implementation and diff `record.data` as captured, with paths rooted at `data` so report paths match payload keys.
- Risk (low): turning missing `piVersion` into `undefined` could print `undefined`; render explicitly `absent` in metadata and suppress the warning unless both are non-empty strings and differ.

## Tasks

### Task 1: Implement effective-view normalization and comparison core
- **Scope:** S (2 files)
- **Depends on:** None
- **Read first:** `docs/pi-harness-dissection/tasks/03-trace-diff/spec.md` (criteria 2-3, 5), `tracer/format.mjs:142-169`, `tracer/record.mjs:54-78`, `tracer/tracer.test.mjs:1-120`, and inspect effective records of `labs/01-the-loop/trace.jsonl` and `labs/case-ponytail/trace.jsonl`.
- **Files:** `tracer/diff.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] `tracer/diff.mjs` exports pure helpers for tests: an effective-view builder over `parseTrace` output (last per pair else first, ordered by earliest `seq`, excludes loadout), a recursive volatile-key stripper (`timestamp`; header `run`/`startedAt`/`cwd`/`argv`; record `t`), a deterministic JSON-path differ (`added`/`removed`/`changed`, sorted paths, one-line truncated value summaries), and a comparison/report function returning `{ different, lines }`.
  - [ ] Comparison covers fixed sections metadata, loadout (`tools`, `activeTools`, `commands`), provider requests (turn-aligned effective `before_provider_request` payloads, added/removed turns, changed JSON paths), loop (per-turn `message.stopReason`, token/cost usage fields, `continue`/`outcome`), and events (missing/extra event names and first index where effective event-name sequences diverge, excluding `loadout`).
  - [ ] Metadata prints each trace's `piVersion` or `absent`; when both headers carry a non-empty `piVersion` and they differ, report includes a cross-version warning that differences may be version noise; otherwise no warning.
  - [ ] Identical effective traces produce `different: false` and report includes `traces match`.
  - [ ] Unit tests in `tracer/tracer.test.mjs` use synthetic v1 trace text (via `createTraceWriter` or JSONL builders) to cover: volatile fields ignored; payload path added/removed/changed; loadout changes; loop stop reason/token changes; event presence and order changes; added/removed turns; equal match; differing versions warn; absent/one-sided versions show `absent` without warning; committed `01-the-loop` vs `case-ponytail` reports ponytail command, changed system/messages paths, and loop/token differences.
- **Verify:** `node --test tracer/tracer.test.mjs` -> all tests pass, including new comparison tests.

### Task 2: Add CLI resolution, report formatting, and error handling
- **Scope:** S (2 files)
- **Depends on:** Task 1
- **Read first:** `docs/pi-harness-dissection/tasks/03-trace-diff/spec.md` (criteria 1, 4), `tracer/record.mjs` CLI patterns (`parseArgs` near `:16`, `isMain` near `:153`), `tracer/tracer.test.mjs` CLI spawn tests near `:329`.
- **Files:** `tracer/diff.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] CLI usage `node tracer/diff.mjs <a> <b> [--manifest <path>]` and `--help`; bad/missing/extra args exit 2 with stderr and no stdout report.
  - [ ] Default manifest is `labs/scenarios.json` relative to the repo/tracer dir; `--manifest` overrides; each arg resolves as a scenario id via `resolveScenario` when present in manifest, else as a trace path. Explicit unreadable/invalid manifest exits 2; missing default manifest behaves as an empty manifest.
  - [ ] Parse/read both inputs fully before writing any report: missing/unreadable/unparseable trace exits 2 with stderr naming the input and no stdout report.
  - [ ] Exit codes: `0` identical effective traces with `traces match`; `1` any difference with report; `2` errors. CLI writes nothing to disk and does not spawn `pi`.
  - [ ] CLI spawn tests in `tracer/tracer.test.mjs`: committed scenario pair `01-the-loop` vs `case-ponytail` from repo root exits 1 and report names ponytail command and changed system/messages; trace against itself exits 0 with `traces match`; scenario ids resolve from repo root; trace paths work; missing trace, unparseable trace, bad args, and unreadable explicit manifest exit 2 with stderr and empty stdout; `git diff --stat labs/` remains empty (checked manually/acceptance, not in test).
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs` -> all tests pass.

### Checkpoint: After Tasks 1-2
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs` passes.
- [ ] `node tracer/diff.mjs 01-the-loop case-ponytail; echo exit=$?` exits 1 and prints the five sections plus cross-version/absent metadata cleanly.
- [ ] `node tracer/diff.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.jsonl; echo exit=$?` prints `traces match`, exit 0.
- [ ] `git diff --stat labs/` prints nothing.

### Task 3: Document trace-diff usage in README
- **Scope:** S (1 file)
- **Depends on:** Task 2
- **Read first:** `README.md` run section (around `:38-61`), `docs/pi-harness-dissection/tasks/03-trace-diff/spec.md` (criterion 6).
- **Files:** `README.md`
- **Acceptance criteria:**
  - [ ] README shows `node tracer/diff.mjs 01-the-loop case-ponytail` as the extension-vs-vanilla example and notes arguments can be scenario ids or trace paths, plus `--manifest` for another manifest.
  - [ ] README states output is plain text and exit codes are `0` same / `1` different / `2` error.
- **Verify:** `grep -n "tracer/diff.mjs" README.md` -> usage example present.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs` -> exit 0, all tests pass.
2. `node tracer/diff.mjs 01-the-loop case-ponytail` -> exit 1; stdout has metadata, loadout, provider requests, loop, events sections naming ponytail commands and message/system differences; stderr empty.
3. `node tracer/diff.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.jsonl` -> exit 0, stdout includes `traces match`.
4. `node tracer/diff.mjs missing.jsonl labs/01-the-loop/trace.jsonl` -> exit 2, stderr error, stdout empty.
5. `git diff --stat labs/` -> empty; `git status --short` -> only `tracer/diff.mjs`, `tracer/tracer.test.mjs`, `README.md`, and task docs.
