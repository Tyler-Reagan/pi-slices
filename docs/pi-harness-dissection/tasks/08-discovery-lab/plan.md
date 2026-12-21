Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Discovery-enabled scenario — V1

Source spec: `docs/pi-harness-dissection/tasks/08-discovery-lab/spec.md`

## Slice boundary
- **In the slice (files and areas):** `catalog/events.json`, `render/sites/pi-1.10.0.json`, `render/trace-to-html.mjs`, `render/render.test.mjs`, `tracer/record.mjs`, `tracer/tracer.test.mjs`, `labs/scenarios.json`, `labs/02-discovery/**`, `labs/index.html`, `labs/answer-keys.test.mjs`, `README.md`.
- **Out of the slice (files and areas):** existing lab fixtures/traces (except regeneration of explorer `labs/index.html`), replay/offline mode, provider-variety trace, extension-authoring exercise, docs task files outside this plan.

## Route
Tasks in order; mark done with ✓ and current with ←.

- [ ] Task 1: Add `resources_discover` event descriptor, site citation, stage mapping, and renderer test
- [ ] Task 2: Add `discovery` option to scenario resolution and `buildCommand` (default `-nc`)
- [ ] Task 3: Add record/tracer tests for discovery args, validation, and default isolation
- [ ] Checkpoint: After Task 3
- [ ] Task 4: Add `02-discovery` fixture/manifest/lab README and record the trace
- [ ] Task 5: Add discovery answer-key tests and README documentation
- [ ] Checkpoint: After Task 5

## Decisions
| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
| --- | --- | --- | --- | --- | --- |
| 1 | Event descriptor shape | `"resources_discover": { "group": "session", "summary": ["reason"] }` | include cwd in summary | Reason is the user-facing distinction; cwd shown in raw event/details | Spec settled choice 5 |
| 2 | Rendering stage | `eventStage` returns `"session"` for `resources_discover`; update `STAGE_META.session.concept` to mention discovery and `systems`/`resources_discover` | new stage | Event fires right after session_start and before input; session card owns loadout/discovery | Spec settled choice 5 |
| 3 | Scenario field | `record.discovery` optional boolean default `false` | top-level `discovery` | Keeps recording behavior in `record` block like `cwd/tools/prompt/extensions` | Spec settled choice 1 |
| 4 | Default isolation flags | Default args start `-ne -ns -np -nc --no-session`; discovery args start `-ne -a --no-session` (then tools/tracers/prompt) | Always no `-nc`; discovery only drops `-nc` | Context files load regardless of trust, so default needs `-nc`; discovery needs built-in skills/templates enabled and trust for project-local resources | Spec settled choice 2 |
| 5 | Fixture prompt | `labs/02-discovery/fixture/AGENTS.md` codeword `kestrel`; `.agents/skills/demo/SKILL.md` name `demo`; `.pi/prompts/brief.md` asks for one-sentence answer naming codeword, skill, and command; scenario prompt `/brief` | direct prompt without template | Shows prompt-template expansion in `input` vs `before_agent_start.prompt`; raw input `/brief` proves expansion | Spec settled choice 3 |
| 6 | Trace assertions | Assert `input` raw `/brief`; `before_agent_start.prompt` expanded template text; `systemPromptOptions.contextFiles` includes fixture `AGENTS.md`; `systemPromptOptions.skills` includes `demo`; system prompt includes `kestrel` and `demo`; `resources_discover` exists with `reason: "startup"` and fixture cwd; meta loadout commands include `brief` (source prompt) and `skill:demo` (source skill); answers do not require exact model prose | model reply text assertion | Host globals may add resources; presence checks stay portable and deterministic | Spec success criterion 4 |

## Unknowns
- **Found:**
  - `catalog/events.json` keys/order: loadout then session_start, input, before_agent_start...; adding `resources_discover` after `session_start` keeps timeline readable.
  - `render/sites/pi-1.10.0.json` has one entry per event; `render/trace-to-html.mjs:97-110` `eventStage`; `STAGE_META.session` at `:60-63`.
  - `render/render.test.mjs` imports descriptors/sites and covers catalog gaps; no test enumerates exact event count.
  - `tracer/record.mjs:119-135` `resolveScenario` returns object spread into per-scenario opts; `buildCommand` reads `{outPath,prompt,extensions,extra,tools,pi,dir}` and can add `discovery=false`.
  - `tracer/tracer.test.mjs:83-95` asserts exact default `buildCommand` args (currently `-ne -ns -np --no-session`), so update it and add discovery case.
  - `tracer/core.ts` auto-subscribes `EVENTS`; no core change needed.
- **Still to verify during build:** whether `pi -p "/brief"` expands the template in non-interactive mode; whether `getCommands()` loadout in the trace lists `brief` and `skill:demo`; whether `-a` is sufficient without a trust prompt. If any differ, adjust fixture or assertions within spec scope and record findings in lab README.

## Dependency Graph & Risks
- Task 1 -> Task 3; Task 2 -> Task 3 -> Task 4 -> Task 5.
- Risk (medium): Adding `resources_discover` changes `EVENTS` for all runs; existing committed traces lack the event and renderer must still handle traces without it. No existing trace files change.
- Risk (medium): recording live lab requires model/network; run once with `node tracer/record.mjs --scenario 02-discovery --manifest labs/scenarios.json`; if template did not expand, fix fixture and re-record before committing trace.
- Risk (medium): host global skills/context may appear in trace; keep assertions presence-based and note in lab README.
- Risk (low): `tracer` subscribing enables `resources_discover` behavior in every future run; event has no handler results, just cwd/reason; acceptable observation effect.
- Risk (low): `-a` trusts fixture `.pi/prompts` and `.agents/skills`; fixture only contains this lab's files.

## Tasks

### Task 1: Add `resources_discover` event descriptor, site citation, stage mapping, and renderer test
- **Scope:** S (4 files)
- **Depends on:** None
- **Read first:** `catalog/events.json:1-22`, `render/sites/pi-1.10.0.json:1-40`, `render/trace-to-html.mjs:58-112`, `render/render.test.mjs:1-60`.
- **Files:** `catalog/events.json`, `render/sites/pi-1.10.0.json`, `render/trace-to-html.mjs`, `render/render.test.mjs`
- **Acceptance criteria:**
  - [ ] `catalog/events.json` adds `"resources_discover": { "group": "session", "summary": ["reason"] }` after `session_start`.
  - [ ] `render/sites/pi-1.10.0.json` maps `resources_discover` to `{ "file": "runner.ts", "line": 1505, "why": "Pi asks extensions for extra skills, prompt templates, and themes at startup" }`.
  - [ ] `eventStage` returns `"session"` for `resources_discover`; `STAGE_META.session.concept` mentions pi discovering AGENTS.md, skills, prompt templates and asking extensions through `resources_discover`.
  - [ ] New renderer test in `render/render.test.mjs` checks a `resources_discover` record renders inside the session card, includes raw event detail, and has no unmapped/gap counts. Unknown-event test still passes.
- **Verify:** `node --test render/render.test.mjs` passes.

### Task 2: Add `discovery` option to scenario resolution and `buildCommand` (default `-nc`)
- **Scope:** S (1 file)
- **Depends on:** None
- **Read first:** `tracer/record.mjs:54-135`, `tracer/tracer.test.mjs:78-100`.
- **Files:** `tracer/record.mjs`
- **Acceptance criteria:**
  - [ ] `resolveScenario` validates optional `record.discovery` is a boolean when present; returns `discovery: rec.discovery === true`; error message names `record.discovery` for non-boolean.
  - [ ] `buildCommand({...,discovery = false})`: when false args start `["-ne","-ns","-np","-nc","--no-session"]`; when true args start `["-ne","-a","--no-session"]` (no `-ns`, `-np`, `-nc`). Tools, tracer sandwich, extra/prompt order unchanged.
  - [ ] Scenario run passes `discovery: sc.discovery` through `recordRun` to `buildCommand`; CLI flags unaffected.
- **Verify:** `node --test tracer/tracer.test.mjs` passes (after Task 3 updates exact arg assertions).

### Task 3: Add record/tracer tests for discovery args, validation, and default isolation
- **Scope:** S (1 file)
- **Depends on:** Tasks 1, 2
- **Read first:** `tracer/tracer.test.mjs:78-110`, `:330-420`.
- **Files:** `tracer/tracer.test.mjs`
- **Acceptance criteria:**
  - [ ] Existing `buildCommand` test updated to expect `-nc` in default args.
  - [ ] Discovery `buildCommand` test expects `-ne -a --no-session`, no `-ns`, `-np`, `-nc`, and still has tools + first/ext/last/prompt.
  - [ ] `resolveScenario` test: omitted discovery returns false, true returns true, non-boolean (`"yes"`, `1`, `null`) throws naming `record.discovery`.
  - [ ] Existing tests all pass.
- **Verify:** `node --test tracer/tracer.test.mjs` passes.

### Checkpoint: After Task 3
- [ ] `node --test render/render.test.mjs tracer/tracer.test.mjs` passes (or full suite if answer-key present).
- [ ] `git diff --stat` limited to expected files.

### Task 4: Add `02-discovery` fixture/manifest/lab README and record the trace
- **Scope:** M (new fixture files + manifest + lab README + trace/html + explorer)
- **Depends on:** Task 3
- **Read first:** `labs/scenarios.json`, `labs/case-ponytail/README.md`, `labs/01-the-loop/README.md:1-80`, `tracer/record.mjs`.
- **Files:** `labs/02-discovery/fixture/AGENTS.md`, `labs/02-discovery/fixture/.agents/skills/demo/SKILL.md`, `labs/02-discovery/fixture/.pi/prompts/brief.md`, `labs/scenarios.json`, `labs/02-discovery/README.md`, plus recorded `labs/02-discovery/trace.jsonl`, `labs/02-discovery/trace.html`, `labs/index.html`
- **Acceptance criteria:**
  - [ ] Fixture `AGENTS.md` contains codeword `kestrel`; skill frontmatter has `name: demo` and a real description; template `brief.md` has `description` frontmatter and body: `Answer in one short sentence, with no tool calls: what is the project codeword, which skill is available, and which command was expanded?`.
  - [ ] `labs/scenarios.json` adds entry `{ id: "02-discovery", name: "Discovery: AGENTS.md, skills, prompt templates", description: "...", trace: "02-discovery/trace.jsonl", record: { cwd: "02-discovery/fixture", prompt: "/brief", tools: "bash", discovery: true, extensions: [] } }` (match existing schema).
  - [ ] Record with `node tracer/record.mjs --scenario 02-discovery --manifest labs/scenarios.json`; verify trace has raw input `/brief`, expanded prompt in `before_agent_start.prompt`, `systemPromptOptions.contextFiles` with fixture AGENTS.md, `systemPromptOptions.skills` with `demo`, system prompt containing `kestrel` and `demo`, `resources_discover` reason startup, and loadout commands with `brief` and `skill:demo`. If `/brief` did not expand or commands missing, fix fixture/manifest and re-record.
  - [ ] `labs/02-discovery/README.md` explains setup, what to look for (raw input vs expanded prompt, contextFiles/skills options, resources_discover hook, system prompt sections, loadout commands), answer key, re-run command, and host-global-resources caveat.
  - [ ] Explorer `labs/index.html` includes the new tab (regenerated by record command). Existing lab traces untouched.
- **Verify:** inspect recorded trace via `parseTrace` script; `grep` for `kestrel`, `demo`, `resources_discover`, `/brief`, `brief` and `skill:demo` in trace.jsonl; `node --test render/render.test.mjs tracer/tracer.test.mjs`.

### Task 5: Add discovery answer-key tests and README documentation
- **Scope:** M (2 files)
- **Depends on:** Task 4
- **Read first:** `labs/answer-keys.test.mjs`, `README.md` scenario sections, `labs/02-discovery/README.md`.
- **Files:** `labs/answer-keys.test.mjs`, `README.md`
- **Acceptance criteria:**
  - [ ] `labs/answer-keys.test.mjs` adds a discovery trace test loading `labs/02-discovery/trace.jsonl`: asserts manifest/loadout facts (commands include `brief` prompt and `skill:demo`), `resources_discover` present with reason startup and fixture cwd, first `input` text is `/brief`, first `before_agent_start.prompt` does not equal `/brief` and includes template instruction, `systemPromptOptions.contextFiles` includes a path ending `02-discovery/fixture/AGENTS.md`, `systemPromptOptions.skills` includes a skill named `demo`, and `systemPrompt` contains `kestrel` and `demo`. Uses presence checks so host globals don't break.
  - [ ] Also asserts default lab 1 trace has empty contextFiles/skills (isolation fact) if true in committed trace; otherwise only asserts discovery lab.
  - [ ] Root `README.md` documents scenario `record.discovery` (what `-nc/-ns/-np` isolation means; `discovery: true` drops them and adds `-a`) and lists lab 02.
  - [ ] Full test command `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
- **Verify:** run full test command; `grep -n "discovery" README.md`.

### Checkpoint: After Task 5
- [ ] Full test command passes.
- [ ] `git status --short` / `git diff --stat` only slice files (plus task docs).
- [ ] Committed lab trace and HTML are current; explorer regenerated; no protected old trace changed.

## Acceptance checks
1. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` -> exit 0.
2. `node -e 'import("./tracer/format.mjs").then(({parseTrace})=>{const t=parseTrace(require("fs").readFileSync("labs/02-discovery/trace.jsonl","utf8")); ...})'` confirms `resources_discover`, `kestrel`, `demo`, `/brief`, expanded prompt, commands — or equivalent grep/script in worker output.
3. `grep -n "discovery" README.md labs/02-discovery/README.md labs/scenarios.json` shows docs and manifest.
4. `git diff --stat labs/01-the-loop labs/case-ponytail` empty.
