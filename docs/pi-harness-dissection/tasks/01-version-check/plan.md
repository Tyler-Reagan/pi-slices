Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Trace pi version and warn on citation mismatch — V1

Source spec: `docs/pi-harness-dissection/tasks/01-version-check/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/format.mjs`, `tracer/core.ts`, `tracer/record.mjs`, `render/trace-to-html.mjs`, `tracer/tracer.test.mjs`, `render/render.test.mjs`. No new source modules required.
- **Out of the slice (files and areas):** `labs/` (including committed `trace.jsonl`, `trace.html`, `scenarios.json`, `index.html`), `catalog/events.json`, `render/sites/pi-1.10.0.json`, `snapshot/`, `tracer/first.ts`, `tracer/last.ts`, `README.md`, `docs/pi-harness-dissection/breakdown.md`. No new dependencies or build tooling.

## Route
- [ ] Task 1: Record pi version in the trace header ←
- [ ] Task 2: Warn at record time when pi and cited versions differ
- [ ] Checkpoint: After Tasks 1-2
- [ ] Task 3: Show a version-mismatch banner in rendered pages

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Slice scope | Version in header + mismatch warning only; scenario recording and trace-diff deferred | Bundle all three | Spec approved as V1 | User (spec) |
| 2 | Header field | Top-level `piVersion?: string` on the header record; `v` stays `1` | Bump `v` to 2 | Additive optional field; old traces parse unchanged | User (spec) |
| 3 | Version source | `record.mjs` runs `spawnSync(pi, ["--version"])` and passes the trimmed stdout in `PI_TRACE_PI_VERSION` | Tracer spawns `pi --version`; read installed package.json | Works for every recorded lab and keeps the tracer dependency-free | User (spec) |
| 4 | Missing/failed version | Omit `piVersion` from header; recording still exits 0 | Write `null`/`unknown`; fail | Tracer can run outside `record.mjs`; never block a lab run | Standing default |
| 5 | Record-time mismatch warning | `record.mjs` prints one warning line to stderr when captured version !== cited `SITES.pi`, still records/renders and exits 0 | Fail hard; no warning | Reader/author sees drift immediately without losing the run | Standing default |
| 6 | Renderer warning | Visible banner in the scenario header (in both single-trace and explorer pages) when `meta.piVersion` exists and !== `SITES.pi`; no banner when equal or absent | Fail render; footnote only | Teaching page must stay viewable; absent version is unknown, not a mismatch | User (spec) |
| 7 | Where the renderer reads cited version | Existing `SITES.pi` from `render/trace-to-html.mjs:16` | New constant | Already the single source the copy uses | Standing default |

## Unknowns
- **Found:**
  - `tracer/format.mjs:107` writes the header without a pi version; `parseTrace` returns it as `meta` (`tracer/format.mjs:140-166`).
  - `tracer/format.mjs:145` checks only `header.v !== FORMAT_VERSION`.
  - `tracer/core.ts:41-57` calls `createTraceWriter` and `state.writer.header(loadout)` on `session_start` in the `first` phase; `state` is shared across `first.ts`/`last.ts` via `globalThis`.
  - `tracer/record.mjs:38-46` returns `{ cmd: pi, args, env: { PI_TRACE } }`; `:61` spawns with `{ ...process.env, ...command.env }`.
  - `render/trace-to-html.mjs:16` loads `SITES` from `./sites/pi-1.10.0.json`; `SITES.pi` is used in copy at `:222`, `:578`, `:587`, `:714`.
  - `render/trace-to-html.mjs:728-731` `render(records, meta = {})` already forwards `meta` to `scenarioBody` (`:115`), which reads scenario fields like `name`/`description`; it does not read header fields.
  - `render/trace-to-html.mjs:758` `load(p)` returns only `parseTrace(...).records`, discarding `meta`; CLI explorer path `:766-767` and single path `:769-770` never pass trace `meta`.
  - `render/render.test.mjs:9` imports `SITES`; lab tests call `load()` returning records only; explorer test spreads manifest entries and `records`.
  - `snapshot/pi-1.10.0/*.ts` exposes no version symbol to extensions.
- **Still to verify:** none blocking. If `pi --version` is unsupported on some pi build, the default is to omit `piVersion` and continue (Decision 4).

## Dependency Graph & Risks
- Task 1 (schema + producer: writer header field, tracer env, record.mjs capture, parseTrace passthrough) → Task 2 (record-time stderr warning in `record.mjs`) → Task 3 (renderer reads header meta in both entry points and displays banner).
- Risk (low): `render(records, meta)` currently uses `meta` for scenario fields (`name`, `description`); adding `piVersion` must not clobber them in the explorer path. Mitigation: merge trace header meta with manifest entry fields and keep manifest fields taking precedence for display.
- Risk (low): existing tests call `render(load(...))` where `load` returns records only; updating test helpers is in scope for Task 3.

## Tasks

### Task 1: Record pi version in the trace header
- **Scope:** M (4 files)
- **Depends on:** None
- **Read first:** `tracer/format.mjs` (header write at `:104-108`, parseTrace at `:140-166`), `tracer/core.ts` (writer state and `header(loadout)` call), `tracer/record.mjs` (`buildCommand` at `:38-46`, spawn at `:60-62`), `tracer/tracer.test.mjs`.
- **Files:** `tracer/format.mjs`, `tracer/core.ts`, `tracer/record.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] `createTraceWriter` accepts an optional `piVersion` option and writes `piVersion` on the header line only when present; `parseTrace` exposes it on `meta`; `FORMAT_VERSION` stays `1`.
  - [ ] `tracer/core.ts` reads `process.env.PI_TRACE_PI_VERSION` (trimmed, non-empty) and passes it to the writer; when unset the header omits `piVersion`.
  - [ ] `tracer/record.mjs` runs the configured `pi` binary (`--pi`) with `["--version"]` before the recording spawn, trims the first line, and passes it in `PI_TRACE_PI_VERSION` to the child; if that command fails or prints nothing, recording still proceeds with the variable unset.
  - [ ] New/updated tests in `tracer/tracer.test.mjs` cover: header includes `piVersion` when the env var is set, omits it when unset, old traces without it parse, and a fake `pi` script's `--version` flows into the trace header and exit status stays 0.
- **Verify:** `node --test tracer/tracer.test.mjs` -> all tests pass, including new header/version tests.

### Task 2: Warn at record time when pi and cited versions differ
- **Scope:** S (2 files)
- **Depends on:** Task 1
- **Read first:** `tracer/record.mjs` (recording flow at `:53-72`), `render/sites/pi-1.10.0.json` (field `pi`), `tracer/tracer.test.mjs` (fake-pi spawn test at the end).
- **Files:** `tracer/record.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] When the captured `pi --version` differs from the cited version in `render/sites/pi-1.10.0.json`, `record.mjs` prints one warning line on stderr naming both versions; recording and optional `--html` rendering still run and exit 0.
  - [ ] When versions match or the version could not be captured, no warning is printed.
  - [ ] A test with a fake `pi` script whose `--version` prints a different version asserts the warning appears on stderr and exit status is 0.
- **Verify:** `node --test tracer/tracer.test.mjs` -> all tests pass, including the mismatch-warning test.

### Checkpoint: After Tasks 1-2
- [ ] `node --test tracer/tracer.test.mjs` passes.
- [ ] A trace recorded via `tracer/record.mjs` from a fake `pi` contains `"piVersion"` in its header; a trace recorded with an unversioned manual run parses unchanged.

### Task 3: Show a version-mismatch banner in rendered pages
- **Scope:** S (2 files)
- **Depends on:** Task 1
- **Read first:** `render/trace-to-html.mjs` (`render` at `:728-731`, `renderExplorer` at `:734-755`, `scenarioBody` at `:115`, scenario header at `:585-592`, CLI entry at `:757-780`), `render/render.test.mjs` (helper `load` at `:10`, lab and explorer tests).
- **Files:** `render/trace-to-html.mjs`, `render/render.test.mjs`
- **Acceptance criteria:**
  - [ ] Both renderer entry points pass trace header meta into the scenario: the single-trace CLI uses `parseTrace().meta` as `meta`, and the explorer merges each trace's header meta into its scenario entry without overriding existing manifest display fields (`name`, `description`, `id`, `trace`, `extensions`).
  - [ ] When `meta.piVersion` is present and differs from `SITES.pi`, the rendered scenario header shows a visible banner naming the recorded version, the cited version, and the fact that source citations may not match the run. It appears in both single-trace and explorer output; rendering succeeds.
  - [ ] When `meta.piVersion` equals `SITES.pi` or is absent (existing committed labs), no banner appears; committed labs still render with zero gaps.
  - [ ] Tests in `render/render.test.mjs` cover mismatch (banner present in both `render` and `renderExplorer`), equal version (no banner), absent version (no banner), and existing lab/explorer tests still pass.
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs` -> all tests pass.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs` -> exit 0, all tests pass.
2. `node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html` then `git diff --stat labs/index.html` -> no diff (committed traces lack `piVersion`, so no banner and page output is unchanged).
3. `node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl /tmp/01.html` -> exit 0, prints `wrote /tmp/01.html (...)` with no gaps, and `/tmp/01.html` contains no version mismatch banner.
4. In a temporary directory, run `node tracer/record.mjs /tmp/v/trace.jsonl "hi" --pi <fake-pi>` where the fake pi prints `9.9.9` on `--version` and otherwise copies `labs/01-the-loop/trace.jsonl` to `$PI_TRACE`: exit 0 and stderr contains one mismatch warning naming `9.9.9` and `1.10.0`.
5. Revert any generated file under `labs/`; `git status --short` shows changes only in the in-slice files and `docs/pi-harness-dissection/tasks/01-version-check/`.
