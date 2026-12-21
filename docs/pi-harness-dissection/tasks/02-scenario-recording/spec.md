Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Scenario-driven recording — V1

Seeds: [seed.md](../../seed.md)

## Objective

Make re-recording a lab a single command: `node tracer/record.mjs --scenario <id|all>` resolves the prompt, fixture working directory, tools, and extension paths from `labs/scenarios.json`, records each selected trace, renders its `trace.html`, and rebuilds `labs/index.html`. Today re-recording requires two manual `cd`/env/`pi` invocations (`README.md:41-56`, `labs/01-the-loop/README.md:45-58`, `labs/case-ponytail/README.md:12-24`), duplicating prompt text and hardcoding the ponytail extension path (`README.md:53`). The manifest already names each scenario's trace (`labs/scenarios.json:1-15`) and the explorer CLI already resolves manifest-relative paths (`render/trace-to-html.mjs:768-782`), so the manifest is the natural place to carry the missing recording inputs. This builds on the previous slice's exit-0 recording behavior and mismatch warning without changing them.

## Tech Stack

Unchanged: Node ESM (`tracer/record.mjs`, `render/trace-to-html.mjs`, `tracer/format.mjs`), TypeScript pi extensions, `node:test`, no dependencies, no build step.

## Commands

```sh
# tests (new tests live in tracer/tracer.test.mjs)
node --test render/render.test.mjs tracer/tracer.test.mjs

# record one scenario (trace + trace.html + explorer)
node tracer/record.mjs --scenario 01-the-loop

# record every scenario in the manifest, then rebuild the explorer
node tracer/record.mjs --scenario all

# existing positional interface stays unchanged
node tracer/record.mjs out.jsonl "prompt" --ext path/to/ext.js --html out.html

# regenerate explorer from committed traces (unchanged)
node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html
```

## Project Structure

No new directories. Changes stay in `tracer/record.mjs`, `labs/scenarios.json`, the lab/root READMEs (`README.md`, `labs/01-the-loop/README.md`, `labs/case-ponytail/README.md`), and `tracer/tracer.test.mjs`. No renderer code changes expected.

## Code Style

Small pure exported helpers next to the existing ones in `tracer/record.mjs` (`parseArgs` at `:13`, `buildCommand` at `:38`):

```js
export function resolveScenario(manifest, id, manifestDir) {
  // returns { id, prompt, cwd, tools, extensions, trace, html } with absolute paths
}
```

## Testing Strategy

`node:test` + `node:assert/strict` in `tracer/tracer.test.mjs`, extending the existing fake-`pi` spawn test pattern. Unit tests cover argument parsing and `resolveScenario` (path resolution, `~` expansion, defaults, error cases) using a temp manifest; an end-to-end fake-`pi` test runs `--scenario` against a temp manifest and asserts the trace path, child cwd, prompt/extensions/tools args, generated `trace.html`, and rebuilt `index.html`. No live model call, no committed trace rewritten by tests.

## Boundaries

- **Always:** keep the positional `record.mjs <trace> "<prompt>"` CLI and its flags working unchanged; resolve scenario paths relative to the manifest's directory (or `~`-expanded); resolve `cwd`/`trace`/extension paths to absolute values before spawning so the recorded child runs in the fixture directory; validate a scenario's metadata before spawning pi; keep rendering working with no build step; keep the explorer page byte-identical for the existing manifest.
- **Ask first:** changing the trace format or `FORMAT_VERSION`; adding flags beyond `--scenario` / `--manifest` / existing ones; changing the committed lab traces; changing the renderer manifest fields used for display.
- **Never:** add dependencies or a build step; re-record committed traces automatically during tests; write a partial trace or explorer when validation fails; silently ignore an unknown scenario id or a missing `record` block; hardcode a user's home path in docs or manifest.

## Success Criteria

1. `parseArgs` (`tracer/record.mjs:13-34`) accepts `--scenario <id|all>` and `--manifest <path>` (defaulting to repository `labs/scenarios.json`). With `--scenario`, positional trace/prompt arguments and `--html` are rejected with exit 2 and usage text; `--pi`, `--tools`, `--ext`, and `-- <pi args>` remain usable. Without `--scenario`, behavior is unchanged.
2. Each scenario entry in `labs/scenarios.json` carries `"record": { "cwd", "prompt", "tools", "extensions" }`. `prompt` is required and non-empty; `cwd` defaults to the manifest directory; `tools` defaults to `"bash"`; `extensions` defaults to `[]` and entries may be manifest-relative paths or `~`-prefixed. Existing display fields (`id`, `name`, `description`, `trace`) are untouched.
3. `resolveScenario(manifest, id, manifestDir)` returns absolute `cwd`, `trace`, `html` (trace path with `.jsonl` replaced by `.html`), and resolved extensions. Requesting an unknown id, or an entry without a valid `record.prompt`, exits 2 with an error naming the scenario and missing/invalid field, before any pi spawn or file write.
4. `--scenario <id>` records that scenario with the child process running in its resolved `cwd`, `PI_TRACE` at its absolute manifest `trace` path, prompt from `record.prompt`, tools from `record.tools`, and extensions ordered `[...record.extensions, ...CLI --ext]`, then renders `<trace>.html` from that trace and rebuilds the explorer at `<manifestDir>/index.html`. `--scenario all` does this for every manifest entry in order.
5. If recording or rendering fails for a scenario, `record.mjs` exits nonzero and stops immediately without rebuilding the explorer. On success it exits 0 and keeps the existing version mismatch warning behavior.
6. `labs/scenarios.json` entries are updated: `01-the-loop` has `cwd: "01-the-loop/fixture"`, `tools: "bash"`, the lab 1 prompt, and no extensions; `case-ponytail` has the same `cwd`/prompt/tools plus the ponytail extension path using `~` (`~/.pi/agent/npm/node_modules/@dietrichgebert/ponytail/pi-extension/index.js`). Re-rendering the explorer from this manifest produces output byte-identical to the current committed `labs/index.html` (the extra `record` field is ignored by the renderer).
7. Root and both lab READMEs describe re-recording via `node tracer/record.mjs --scenario <id|all>` and drop the manual `cd`/`rm -f`/`PI_TRACE`/`-e` command blocks.
8. The full test command passes with new tests covering criteria 1–5, including `--scenario all`, extension ordering, missing/unknown scenario errors, and the fake-pi end-to-end run. Existing 30 tests continue to pass.

## Out of Scope (Deferred)

- `trace-diff` CLI — separate slice, ordered last so it can consume scenario paths and version metadata.
- Deterministic/replay provider and executable answer-key checks — separate concern; scenario recording still calls a live model.
- Re-recording the committed lab traces (including adding `piVersion`) — not part of this slice; recording them is the user's run.
- New labs, scenarios, or chapters — this slice only automates recording existing entries.
- Custom output paths (`--out`), recording subsets other than one id or `all`, or multiple manifest files beyond the `--manifest` override — not needed for one-command re-recording.
- Changing the renderer's explorer layout or manifest display fields — out of slice.

## Unknowns & Decisions

- **Verified facts (`file:line`):**
  - `labs/scenarios.json:1-15` — entries hold `id`, `name`, `description`, `trace`; `case-ponytail` also has display-only `"extensions": ["ponytail"]` (`:12`); no prompt, cwd, tools, or extension paths.
  - `tracer/record.mjs:13-34` — `parseArgs` has flags `--ext`, `--html`, `--tools`, `--pi`, `--`; requires positional `outPath` and `prompt` unless `--` args are given.
  - `tracer/record.mjs:38-46` — `buildCommand` builds `["-ne","-ns","-np","--no-session","--tools",tools,"-e",first.ts,...extensions,"-e",last.ts]` and env `PI_TRACE`; extensions are resolved with `resolve(ext)` against the parent cwd.
  - `tracer/record.mjs:61-89` — `main` probes `pi --version`, warns on mismatch, spawns without a `cwd` option (`:79`), and renders `--html` if given (`:83-86`).
  - `render/trace-to-html.mjs:761-782` — loader parses trace meta; `--explorer` reads the manifest, resolves `s.trace` relative to the manifest dir, ignores unknown manifest fields, and writes the explorer output path.
  - `README.md:41-56` — two manual record invocations from `labs/01-the-loop/fixture`; `:53` hardcodes the ponytail path under `$HOME`.
  - `labs/01-the-loop/README.md:45-58` and `labs/case-ponytail/README.md:12-24` — duplicate manual `rm -f` + `PI_TRACE=... pi ...` + render commands.
  - `tracer/tracer.test.mjs` — exports `parseArgs`, `buildCommand`; contains fake-pi spawn and tmpdir test patterns; no existing `--scenario` coverage.
  - No `AGENTS.md` exists in the repo.
- **User-settled choices:**
  - Recording metadata lives as a nested `record` object in `labs/scenarios.json` entries (confirmed against per-lab `record.json`).
  - `--scenario <id|all>` records the trace(s), renders each `trace.html`, and rebuilds `labs/index.html` (confirmed against record-only).
  - External extension paths in `record.extensions` resolve relative to the manifest or `~`, and existing `--ext` appends (confirmed against CLI-only extension paths).
- **Standing defaults:**
  - Positional CLI behavior and flags stay unchanged.
  - Manifest lookup defaults to repo `labs/scenarios.json`, overridable with `--manifest <path>` for tests.
  - `cwd` is relative to the manifest directory; `trace` resolves relative to the manifest directory; HTML path swaps the trace extension to `.html`.
  - Missing/invalid `record` metadata exits 2 before spawning pi or writing files.
  - README docs updated; committed traces are not re-recorded for this slice.
  - Tests use fake `pi` and temp manifests; no live model call.

## Open Questions

None.
