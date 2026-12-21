Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Lab scaffolding `--new-lab` — V1

Source spec: `docs/pi-harness-dissection/tasks/07-lab-scaffolding/spec.md`

## Slice boundary
- **In the slice (files and areas):** `tracer/record.mjs`, `tracer/tracer.test.mjs`, `README.md`.
- **Out of the slice (files and areas):** traces, committed rendered pages (`labs/index.html`, `labs/*/trace.html`), `labs/scenarios.json`, renderer, catalog, task docs.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Extend `parseArgs` and usage for `--new-lab`, `--prompt`, `--fixture`
- [ ] Task 2: Implement scaffold creation, recording, manifest/explorer writing, and cleanup
- [ ] Task 3: Add scaffold tests (parse + integration)
- [ ] Checkpoint: After Task 3
- [ ] Task 4: Document `--new-lab` in README
- [ ] Checkpoint: After Task 4

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Manifest path handling | `--new-lab` defaults manifest to `labs/scenarios.json`; lab dir is `<manifestDir>/<id>`; fixture default `<id>/fixture` | Always `labs/` | Keeps temp-manifest tests isolated and works with alternate lab roots | Standing default |
| 2 | Reuse vs create fixture | Existing `--fixture` dir reused; omitted creates `<id>/fixture` | Copy fixture files | No copying complexity; labs can share fixtures like case-ponytail | Standing default |
| 3 | Manifest entry fields | `{ id, name: id, description: prompt, trace: "<id>/trace.jsonl", record: { cwd, tools, prompt, extensions } }` | Add new fields/flags | Matches existing schema/explorer expectations | Standing default |
| 4 | Path portability | Helper stores path relative to manifest dir if inside, `~/...` under home, else absolute; ext validated exists then resolved for pi | Store raw flags | Manifest is stable across cwd and machine where possible | Standing default |
| 5 | Failure handling | Refactor `recordRun`/`renderPage` to signal failure to caller (return boolean/throw) while main keeps same exit codes; scaffold restores old manifest and removes only dirs it created | Leave partial writes | Safe failure; no lingering manifest/trace | Standing default |
| 6 | Record timing | Scaffold records, renders page, writes manifest, renders explorer | Two-step scaffold then manual record | One command fulfills the goal | Standing default |

## Unknowns
- **Found:**
  - `tracer/record.mjs:19-49` parseArgs flags/validation, `:77-86` buildCommand, `:100-113` recordRun (calls `process.exit` on pi error/status), `:115-119` renderPage, `:121-157` main.
  - `tracer/tracer.test.mjs` has temp-manifest + fake pi pattern at `:133-171` and `:330-389`; test command imports `parseArgs`, `buildCommand`, `resolveScenario` from `./record.mjs`.
  - `labs/scenarios.json` entry shape confirmed; explorer path `join(dirname(manifestPath), "index.html")`; record trace→html naming in `resolveScenario`.
- **Still to verify:** existing tests' exact expectations for parseArgs errors and help output; keep them passing; inspect how `parseArgs` `--prompt` interacts with positional prompt (reject `--prompt` without `--new-lab` or allow? Spec: `--prompt` required with `--new-lab`; reject otherwise as unexpected).

## Dependency Graph & Risks
- Task 1 -> Task 2 -> Task 3 -> Task 4.
- Risk (medium): `recordRun` refactor must not change existing CLI behavior/messages or exit codes; existing tests at `:330-389` cover failures (bad scenario, failing pi, silent pi version).
- Risk (medium): rollback must remove only scaffold-created paths, never pre-existing `--fixture` dir; track whether lab dir existed (validated absent) and whether fixture was created.
- Risk (low): path normalization on macOS `/var` vs `/private/var`; use resolved paths consistently and compare with `relative` carefully.
- Risk (low): manifest write ordering/explorer failure; keep old manifest string in memory and restore on error.
- Risk (low): spawned fake pi may write files anywhere; tests should pass `--manifest` temp path and `--fixture` temp fixture.

## Tasks

### Task 1: Extend `parseArgs` and usage for `--new-lab`, `--prompt`, `--fixture`
- **Scope:** S (1 file)
- **Depends on:** None
- **Read first:** `tracer/record.mjs:1-60`, `tracer/tracer.test.mjs:70-175`.
- **Files:** `tracer/record.mjs`
- **Acceptance criteria:**
  - [ ] `--new-lab <id>`, `--prompt <text>`, `--fixture <dir>` parsed; missing values throw `<flag> needs a value`.
  - [ ] `--new-lab` requires `--prompt`; rejects `--scenario`, positional args, `--html`; rejects invalid id (`^[a-z0-9]+(?:-[a-z0-9]+)*$`).
  - [ ] `--manifest` defaults to `DEFAULT_MANIFEST` for `--new-lab`; `--prompt`/`--fixture` without `--new-lab` error.
  - [ ] USAGE text updated with scaffold line; existing modes unchanged.
- **Verify:** `node --test tracer/tracer.test.mjs` existing tests pass.

### Task 2: Implement scaffold creation, recording, manifest/explorer writing, and cleanup
- **Scope:** M (1 file)
- **Depends on:** Task 1
- **Read first:** full `tracer/record.mjs`, `tracer/format.mjs` header writer basics, `render/trace-to-html.mjs` CLI (`--explorer`).
- **Files:** `tracer/record.mjs`
- **Acceptance criteria:**
  - [ ] `scaffoldLab(opts)` (exported if useful for tests) validates manifest (JSON array), id uniqueness, lab dir absent, fixture exists/dir if given, each ext exists; errors exit 2 in main with no writes.
  - [ ] Creates lab dir and default fixture only if `--fixture` omitted; resolves record.cwd portable path; normalizes extensions portable and passes resolved paths to `recordRun`.
  - [ ] `recordRun`/`renderPage` signal failure without exiting when called by scaffold; main keeps existing exit behavior/messages. Scaffold on any failure restores manifest (if written) and removes only scaffold-created lab dir/fixture; pre-existing fixture untouched.
  - [ ] Success writes trace/html, appends manifest entry `{id, name:id, description:prompt, trace:"<id>/trace.jsonl", record:{cwd, tools, prompt, extensions}}` with 2-space JSON + newline, rebuilds explorer at `<manifestDir>/index.html`.
  - [ ] No committed manifest/trace/page touched in normal test runs (tests use temp dirs).
- **Verify:** `node tracer/record.mjs --help` shows scaffold usage; existing scenario record tests still pass.

### Task 3: Add scaffold tests (parse + integration)
- **Scope:** M (1 file)
- **Depends on:** Task 2
- **Read first:** `tracer/tracer.test.mjs:1-420`, especially fake pi helpers at `:310-390`.
- **Files:** `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] Parse tests: valid `--new-lab` flags/defaults; missing prompt; bad id; conflicts with `--scenario`, positional, `--html`; `--prompt`/`--fixture` without `--new-lab` rejected.
  - [ ] Integration test (temp manifest + fake pi copying committed trace): creates lab dir + default fixture, records (fake receives prompt/tools/ext sandwich), creates trace/html/explorer, appends manifest entry with expected fields and cwd `new-lab/fixture`; existing entries preserved; and `node --test` passes.
  - [ ] Integration test with existing `--fixture` and repeated `--ext`: no new fixture dir; manifest cwd/ext portable; ext paths passed to pi resolved.
  - [ ] Validation failure tests: duplicate id, existing lab dir, missing fixture, missing ext, bad name -> exit 2, manifest bytes unchanged, no lab dir created.
  - [ ] Failing fake pi test -> nonzero exit, manifest unchanged, scaffold-created lab dir removed (and pre-existing fixture preserved when used).
- **Verify:** `node --test tracer/tracer.test.mjs` passes.

### Checkpoint: After Task 3
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs` passes (and later with `labs/answer-keys.test.mjs` if present on branch; current main already has it).
- [ ] `git status --short` shows no changes in `labs/` except task docs.

### Task 4: Document `--new-lab` in README
- **Scope:** S (1 file)
- **Depends on:** Task 3
- **Read first:** `README.md` record/scenario sections.
- **Files:** `README.md`
- **Acceptance criteria:**
  - [ ] README has a short "New lab" subsection or paragraph showing `node tracer/record.mjs --new-lab my-lab --prompt "..." [--ext path]... [--fixture dir]`, default fixture behaviour, manifest/explorer update, and validation/failure cleanup in one sentence.
  - [ ] Existing test command and docs unchanged except added scaffold text.
- **Verify:** `grep -n "new-lab" README.md`; read section.

### Checkpoint: After Task 4
- [ ] Full test command passes.
- [ ] `git diff --stat` only `tracer/record.mjs`, `tracer/tracer.test.mjs`, `README.md`, task docs.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` -> exit 0.
2. `node tracer/record.mjs --help` includes `--new-lab`.
3. `grep -n "new-lab" README.md` -> documented.
4. `git diff --stat labs/` -> empty; `git status --short` -> allowed files + docs.
