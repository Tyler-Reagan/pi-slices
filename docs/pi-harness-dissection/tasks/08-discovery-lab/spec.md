Consumer: /plan or a builder. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Discovery-enabled scenario — V1

## Objective
Show in a real trace how pi discovers resources before a prompt runs. A learner sees `AGENTS.md` context loaded, a project skill advertised, a prompt template expanded, and the `resources_discover` hook offered to extensions. Default labs stay isolated from host/user resources; discovery is explicit and opt-in.

## One-slice boundary
- **In scope:**
  - Capture `resources_discover` as a pi event (`catalog/events.json`, `render/sites/pi-1.10.0.json`) and place it in the session stage of the rendered page (`render/trace-to-html.mjs`).
  - Make default recordings pass `-nc` (no context files) alongside `-ne -ns -np`; add optional scenario field `record.discovery: true` that omits `-ns -np -nc` and adds `-a` so project resources load. Reject non-boolean `record.discovery`.
  - Add committed lab `labs/02-discovery/` with a fixture (`AGENTS.md`, `.agents/skills/demo/SKILL.md`, `.pi/prompts/brief.md`), recorded `trace.jsonl`/`trace.html`, a lab README, and manifest entry. Prompt is `/brief`; template asks the model to answer from the loaded resources in one sentence without tools.
  - Update `labs/scenarios.json`, `labs/index.html`, and `labs/answer-keys.test.mjs` with discovery assertions. Document `record.discovery` and the lab in `README.md`.
- **Out of scope:** deterministic replay/offline recording; provider-variety trace; extension-authoring exercise; changing existing lab traces; changing pin/citation rules; adding UI beyond the existing session stage.

## Codebase facts
- `tracer/record.mjs:77-86` `buildCommand` currently sends `["-ne","-ns","-np","--no-session", ...(tools ? ["--tools",tools] : []), "-e", first.ts, ...extensions, "-e", last.ts, ...(extra.length ? extra : ["-p", prompt])]`; no `-nc` today.
- `tracer/record.mjs:54-78` `resolveScenario` validates `record` block and resolves `prompt`, `cwd`, `tools`, `extensions`, `trace`/`html`; no discovery field.
- `tracer/record.mjs:100-113` `recordRun` passes `{...opts,...}` to `buildCommand` and spawns pi with cwd; `main` spreads `opts` plus scenario `tools` at `:129-135`.
- `tracer/core.ts:13` `EVENTS` is every key in `catalog/events.json` except `origin: "tracer"`, so adding `resources_discover` makes the tracer subscribe and record it. `:57-60` writes the header loadout on `session_start`; `pi.getCommands()` returns extension commands, prompt templates (`source:"prompt"`), and skill commands (`source:"skill"`) per `snapshot/pi-1.10.0/agent-session.ts:3606-3627`.
- `snapshot/pi-1.10.0/runner.ts:1492-1527` `emitResourcesDiscover` calls `resources_discover` handlers only when present and passes `{type, cwd, reason}` via `:1508`; `snapshot/pi-1.10.0/agent-session.ts:3528-3544` skips discovery if no handler. Because the tracer subscribes, the event will now fire in every recorded run.
- `before_agent_start` data already includes `systemPromptOptions.contextFiles`, `systemPromptOptions.skills`, `systemPromptOptions.sections`, and `prompt` (expanded), per `snapshot/pi-1.10.0/agent-session.ts:2066-2105`; `input` receives raw text before prompt-template expansion (`docs/prompt-templates.md` "Pi expands the template before the resulting text enters the agent. Extensions receive the raw input first through the input event").
- `render/trace-to-html.mjs:60-95` `STAGE_META` and `:97-110` `eventStage`; unknown events fall to `other`. `render/sites/pi-1.10.0.json` maps each event to source citation; `render/render.test.mjs:59-95` verifies unknown-event gaps, view errors, layer pairing and version warnings. `catalog/events.json` has 19 keys including `loadout`; pi emits 18 captured plus uncaptured listed in `labs/01-the-loop/GAPS.md`.
- Lab fixtures are isolated in repo with no root `AGENTS.md`, `.pi`, or `.agents`; global user resources may still load when discovery is on, so assertions use presence, not exact equality.
- Pi CLI flags confirmed: `--no-context-files/-nc`, `--no-skills/-ns`, `--no-prompt-templates/-np`, `--approve/-a`, `--agent-dir`, `--tools`.

## Settled choices
| # | Question | Choice | Why |
| --- | --- | --- | --- |
| 1 | How is discovery turned on? | Scenario `record.discovery: true` | Per-lab reproducibility with explicit intent; default stays isolated |
| 2 | What flags change? | Default adds `-nc` to existing `-ne -ns -np`; discovery omits `-ns -np -nc` and adds `-a`, keeps `-ne --no-session` and tracer sandwich | No extensions besides tracers; project resources trusted; no session files |
| 3 | What resources does fixture provide? | `AGENTS.md` (codeword `kestrel`), `.agents/skills/demo/SKILL.md`, `.pi/prompts/brief.md`, prompt `/brief` | Covers the three discovery channels in one prompt |
| 4 | What does the lab prove? | Trace shows raw `input` `/brief`, expanded prompt in `before_agent_start`, `contextFiles` containing fixture `AGENTS.md`, `skills` containing `demo`, system prompt containing codeword, `resources_discover` event, loadout commands with `brief`/`skill:demo` | Concrete evidence a novice can point to |
| 5 | Where does `resources_discover` render? | Session stage, site citation `runner.ts:1505`; session concept mentions discovery | It fires after `session_start`, before input |

## Success criteria
1. `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
2. Default `buildCommand` includes `-nc`; scenario `record.discovery: true` produces args omitting `-ns`, `-np`, `-nc`, including `-a`, and keeping `-ne`, `--no-session`, tracer sandwich, tools and prompt handling. Non-boolean `record.discovery` errors in `resolveScenario`.
3. `labs/02-discovery` is listed in `labs/scenarios.json` with `record.discovery: true`, trace present, explorer `labs/index.html` includes the new tab, and the rendered page shows the session-stage discovery event plus expanded system prompt/skills/context files.
4. Answer-key tests assert all facts in settled choice 4 against the committed trace; no test depends on exact model prose beyond presence of `kestrel`/`demo` in system prompt/options.
5. README documents `record.discovery` and lab 02; no committed old lab trace changes; GAPS references remain valid or updated if needed.

## Risks
- **Medium — live model call:** Recording `02-discovery` needs a pi run; model prose varies but answer-key asserts harness facts only. A stubborn model could call tools; prompt forbids tools and trace remains valid.
- **Medium — host resources:** Global skills/AGENTS may appear; assertions check required entries rather than only entries. Note in lab README.
- **Low — trust:** `-a` trusts project-local `.pi/prompts` and `.agents/skills`; only fixture resources are in scope.
- **Low — existing traces:** Adding `-nc` affects future default recordings, not committed old traces; tests must keep old traces passing.

## Open questions
- None blocking; worker confirms whether `/brief` expands in `-p` mode and whether loadout commands list `brief`/`skill:demo`; adjustments to prompt wording or answer-key assertions are allowed without changing scope.
