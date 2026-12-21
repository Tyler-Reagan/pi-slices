Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Scenario-driven recording — V1

Source spec: `docs/pi-harness-dissection/tasks/02-scenario-recording/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/record.mjs`, `labs/scenarios.json`, `tracer/tracer.test.mjs`, `README.md`, `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`.
- **Out of the slice (files and areas):** `render/` (including `trace-to-html.mjs`, `sites/`, `render.test.mjs`), `tracer/format.mjs`, `tracer/core.ts`, `tracer/first.ts`, `tracer/last.ts`, `catalog/events.json`, `snapshot/`, committed traces/pages (`labs/*/trace.jsonl`, `labs/*/trace.html`, `labs/index.html`), `docs/pi-harness-dissection/breakdown.md`. No new dependencies or build tooling.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Add scenario metadata and resolution to the recorder ←
- [ ] Task 2: Record, render, and rebuild the explorer from a scenario
- [ ] Checkpoint: After Tasks 1-2
- [ ] Task 3: Update re-record instructions in READMEs

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Recording metadata location | Nested `record` object on each `labs/scenarios.json` entry | Per-lab `record.json` | One manifest is the single source; renderer ignores extra fields | User (spec) |
| 2 | Command behavior | `--scenario <id\|all>` records trace(s), renders each `trace.html`, rebuilds `<manifestDir>/index.html` | Record + html only | Makes re-recording a lab or everything one command | User (spec) |
| 3 | Extension path handling | `record.extensions` entries resolve manifest-relative or `~`-expanded; CLI `--ext` appends after them | CLI-only extensions | Keeps machine-specific ponytail path out of docs without breaking `$HOME` installs | User (spec) |
| 4 | Manifest lookup | Default repo `labs/scenarios.json`; `--manifest <path>` overrides; using `--manifest` without `--scenario` is exit-2 usage error | Fixed path only | Lets tests use temp manifests without touching committed labs | Standing default |
| 5 | `cwd`/`trace`/`html` paths | `cwd` relative to manifest dir (default manifest dir); `trace` relative to manifest dir; `html` = trace path with `.jsonl` replaced by `.html` | Relative to current directory | Same resolution rule as renderer explorer CLI | Standing default |
| 6 | CLI flags in scenario mode | `--pi`, `--` and `--tools` remain usable; explicit `--tools` overrides `record.tools`; `--ext` appends; `--html` and positionals rejected | Reject all flags with `--scenario` | Allows fake-pi tests and one-off overrides without hiding defaults | Standing default (spec: `--pi`/`--tools`/`--ext`/`--` remain usable) |
| 7 | Failure behavior | Validate all selected scenarios before spawning or writing; unknown id / missing `record.prompt` => exit 2; any spawn/render failure => exit nonzero, stop, do not rebuild explorer | Best-effort continue | No partial records or half-updated explorer on bad input | Standing default |

## Unknowns
- **Found:**
  - `tracer/record.mjs:13-34` — `parseArgs` flags `--ext`, `--html`, `--tools`, `--pi`, `--`; requires positional `outPath` and prompt (unless `--` args given); `--tools` currently defaults to `"bash"` in the options object.
  - `tracer/record.mjs:38-46` — `buildCommand({ outPath, prompt, extensions, extra, tools, pi, dir })` builds the sandwich args, resolves each extension with `resolve(ext)` against the parent cwd, and returns `env: { PI_TRACE: resolve(outPath) }`.
  - `tracer/record.mjs:61-89` — `main` can `mkdirSync` trace dir, probes `piVersionOf`, warns on cited-version mismatch, spawns with `{ stdio: "inherit", env: { ...process.env, ...command.env } }` (`:79`, no `cwd` option), prints `trace: ...`, and renders `--html` when given (`:83-86`).
  - `tracer/record.mjs:58` — `SITES_PATH = join(tracerDir, "../render/sites/pi-1.10.0.json")` already resolves repo files relative to `tracerDir`, the pattern for the default manifest path.
  - `render/trace-to-html.mjs:761-782` — `load(p)` parses trace; `--explorer <manifest> <out>` reads manifest, resolves `s.trace` against `dirname(resolve(manifestPath))`, spreads manifest fields, ignores unknown fields, writes `outPath`, warns on gaps.
  - `labs/scenarios.json:1-15` — two entries with `id`, `name`, `description`, `trace`; `case-ponytail` has display-only `"extensions": ["ponytail"]` (`:12`).
  - `README.md:41-61` — manual record commands from `labs/01-the-loop/fixture` plus positional example; ponytail path hardcoded under `$HOME` at `:53`.
  - `labs/01-the-loop/README.md:45-58` and `labs/case-ponytail/README.md:12-24` — manual `cd` / `rm -f` / `PI_TRACE=... pi ...` / render commands.
  - `tracer/tracer.test.mjs:82-118, 269` — existing `parseArgs`/`buildCommand` tests and fake-pi spawn tests (fake script must exit 0 on `--version`).
  - Existing fake-pi test pattern writes a temp script and runs `record.mjs` with `spawnSync(process.execPath, [...])`; `tracer/record.mjs` is main-guarded via `isMain()` (`:91`).
- **Still to verify:** none. If an extension path does not exist at record time, the existing pi spawn error path applies (no new preflight check in this slice).

## Dependency Graph & Risks
- Task 1 (manifest metadata + `parseArgs`/`resolveScenario` + tests) → Task 2 (main scenario pipeline + e2e tests) → Task 3 (docs).
- Risk (medium): `buildCommand` resolves extensions relative to parent cwd; scenario mode must pass already-absolute resolved paths so the fixture `cwd` does not change extension resolution. Mitigation: resolve all paths in `resolveScenario` before calling `buildCommand`.
- Risk (medium): `spawn` currently has no `cwd`; adding `cwd` in scenario mode must not change positional mode behavior. Mitigation: pass `cwd` only when set by a scenario; keep positional spawn unchanged.
- Risk (low): `--tools` default `"bash"` in `parseArgs` makes it impossible to tell default from explicit override. Mitigation: only set `opts.tools` when the flag appears, and let `buildCommand`/scenario resolution fall back to `"bash"`/`record.tools`; existing `buildCommand` tests keep passing because its default stays `"bash"`.
- Risk (low): explorer output could accidentally change. Mitigation: renderer ignores `record`; acceptance check compares against committed `labs/index.html` byte-for-byte.

## Tasks

### Task 1: Add scenario metadata and resolution to the recorder
- **Scope:** M (3 files)
- **Depends on:** None
- **Read first:** `docs/pi-harness-dissection/tasks/02-scenario-recording/spec.md` (criteria 1-3, 6), `labs/scenarios.json`, `tracer/record.mjs` (`parseArgs` at `:13-34`, `buildCommand` at `:38-46`, `main` at `:61-89`), `tracer/tracer.test.mjs:82-118`.
- **Files:** `labs/scenarios.json`, `tracer/record.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] `labs/scenarios.json` keeps existing fields untouched and adds `record` to both entries: `01-the-loop` has `cwd: "01-the-loop/fixture"`, `tools: "bash"`, `prompt: "List the files in this directory using bash, then tell me how many there are."`, `extensions: []`; `case-ponytail` has the same `cwd`/`prompt`/`tools` and `extensions: ["~/.pi/agent/npm/node_modules/@dietrichgebert/ponytail/pi-extension/index.js"]`.
  - [ ] `parseArgs` accepts `--scenario <id|all>` and `--manifest <path>` (default resolved from `tracerDir` to `../labs/scenarios.json`); missing option value throws; with `--scenario`, positional args and `--html` throw; `--manifest` without `--scenario` throws; `--tools` is only recorded when explicitly passed (default still applied by `buildCommand` as `"bash"`); existing positional parsing and tests unchanged.
  - [ ] Exported `resolveScenario(manifest, id, manifestDir)` returns `{ id, prompt, cwd, tools, extensions, trace, html, raw }` with absolute `cwd`, `trace`, `html` (trace path with `.jsonl` swapped to `.html`), and `extensions` (each manifest-relative or `~`-expanded to absolute); `cwd` defaults to `manifestDir`; `tools` defaults to `"bash"`; `extensions` defaults to `[]`; unknown id or missing/blank `record.prompt` throws an Error naming the scenario/field.
  - [ ] Usage text in `tracer/record.mjs` documents `--scenario <id|all>` and `--manifest <path>`.
  - [ ] Tests in `tracer/tracer.test.mjs` cover manifest parsing of the committed `labs/scenarios.json` (both entries resolve with expected absolute fixture/trace/html/extension paths), `~` expansion, defaults, positional/`--html`/`--manifest` rejection, unknown id, and missing prompt.
- **Verify:** `node --test tracer/tracer.test.mjs` -> all tests pass, including new scenario parsing/resolution tests.

### Task 2: Record, render, and rebuild the explorer from a scenario
- **Scope:** S (2 files)
- **Depends on:** Task 1
- **Read first:** `tracer/record.mjs` (`main` at `:61-89`, spawn at `:79`, rendering at `:83-86`), `render/trace-to-html.mjs:761-782` (explorer CLI and path resolution), `tracer/tracer.test.mjs:106-118, 269` (fake-pi patterns).
- **Files:** `tracer/record.mjs`, `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] In scenario mode `main` reads the manifest once, validates every selected scenario (all entries for `all`, or matching id) before any spawn or write, then for each scenario in order: creates the trace parent dir, builds the command with the scenario `prompt`/`tools` (unless explicit `--tools`), resolved scenario extensions followed by CLI `--ext`, absolute trace path, and the configured `--pi`; spawns with `cwd` set to the resolved fixture `cwd`; keeps the existing `pi --version` probe and mismatch warning; writes the trace; renders `<trace>.html` via `renderScript <trace> <html>`; after all succeed runs `renderScript --explorer <manifest> <manifestDir>/index.html`.
  - [ ] `--scenario all` processes every manifest entry in order. Unknown id, invalid metadata, or missing `--scenario` value exits 2 with an error naming the issue before spawning pi or writing files. A nonzero spawn/render exit stops immediately, exits nonzero, and does not run the explorer rebuild.
  - [ ] Positional mode (no `--scenario`) is behaviorally unchanged, including `--html`, `--pi`, `--ext`, `--tools`, and extra args after `--`.
  - [ ] Fake-pi e2e tests in `tracer/tracer.test.mjs` using a temp fixture dir + temp manifest prove: child cwd is the fixture dir (e.g. fake pi copies a committed trace and/or asserts `$PWD`), prompt and extension order appear in the child argv, trace + `trace.html` + `<manifestDir>/index.html` are created, `--scenario all` records both entries, explicit `--tools` overrides `record.tools`, `--ext` appends after manifest extensions, unknown id exits 2 without creating files, and a failing fake pi exits nonzero without writing `index.html`.
- **Verify:** `node --test render/render.test.mjs tracer/tracer.test.mjs` -> all tests pass.

### Checkpoint: After Tasks 1-2
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs` passes.
- [ ] `node -e 'import("./tracer/record.mjs").then(m=>console.log(m.resolveScenario(require("./labs/scenarios.json"), "case-ponytail", process.cwd()+"/labs")))'` prints absolute paths under this repo and an extension path expanded from `~`.
- [ ] `node render/trace-to-html.mjs --explorer labs/scenarios.json /tmp/pi-slices-index.html && cmp labs/index.html /tmp/pi-slices-index.html` -> exit 0, no output (explorer unchanged by the new `record` fields).

### Task 3: Update re-record instructions in READMEs
- **Scope:** M (3 files)
- **Depends on:** Task 2
- **Read first:** `README.md:38-61`, `labs/01-the-loop/README.md:45-58`, `labs/case-ponytail/README.md:12-24`, `tracer/record.mjs` usage text after Task 2.
- **Files:** `README.md`, `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`
- **Acceptance criteria:**
  - [ ] Root `README.md` re-record section shows `node tracer/record.mjs --scenario all` (and one-id example, e.g. `--scenario 01-the-loop`), explains that it updates the trace, its `trace.html`, and `labs/index.html`, and keeps the positional example for custom runs.
  - [ ] `labs/01-the-loop/README.md` and `labs/case-ponytail/README.md` "Re-run it yourself" sections use `node tracer/record.mjs --scenario 01-the-loop` / `--scenario case-ponytail` from the repo root instead of manual `cd`/`rm -f`/`PI_TRACE`/`-e` blocks.
  - [ ] No README hardcodes `$HOME/.pi/...ponytail...`; the ponytail path lives only in `labs/scenarios.json` (using `~`).
  - [ ] Rebuild and structural note: README still states pi/auth requirement for recording; existing explorer rebuild commands remain valid.
- **Verify:** `grep -n "record.mjs --scenario" README.md labs/01-the-loop/README.md labs/case-ponytail/README.md` -> matches in all three files, and `grep -rn "\\$HOME/.pi/agent/npm" README.md labs/*/README.md` -> no matches.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs` -> exit 0, all tests pass (new scenario tests included).
2. `node render/trace-to-html.mjs --explorer labs/scenarios.json /tmp/pi-slices-index.html && cmp labs/index.html /tmp/pi-slices-index.html` -> exit 0; rendered explorer is byte-identical to the committed `labs/index.html`.
3. `node -e 'import("./tracer/record.mjs").then(m=>{const mf=require("./labs/scenarios.json");const r=m.resolveScenario(mf,"case-ponytail",process.cwd()+"/labs");if(!r.cwd.endsWith("labs/01-the-loop/fixture")||!r.html.endsWith("case-ponytail/trace.html")||!r.extensions[0].startsWith("/"))process.exit(1);console.log("ok")})'` -> prints `ok` (fixture cwd, html sibling, `~`-expanded absolute extension path).
4. `node tracer/record.mjs --scenario does-not-exist; echo $?` -> stderr names `does-not-exist`, exit status 2, and no files under `labs/` created or modified.
5. `git status --short` -> only changes in `tracer/record.mjs`, `labs/scenarios.json`, `tracer/tracer.test.mjs`, `README.md`, `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`, plus the task docs `docs/pi-harness-dissection/tasks/`; committed traces/HTML/index files untouched.
