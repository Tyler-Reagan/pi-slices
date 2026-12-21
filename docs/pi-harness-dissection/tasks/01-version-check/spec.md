Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Trace pi version and warn on citation mismatch — V1

Seeds: [seed.md](../../seed.md)

## Objective

Record which pi version produced each trace in its header and show a visible warning in the rendered page when that version differs from the pi version the renderer cites (`SITES.pi`, currently `1.10.0`). Readers of a lab can then tell whether the `file:line` citations match the recorded run, and a trace from a newer pi does not silently look authoritative. Today the renderer hardcodes the cited version (`render/trace-to-html.mjs:16`) and traces carry no pi version at all (`tracer/format.mjs:107`), so the breakdown goal "catches drift past 1.10.0" rests on the reader noticing.

## Tech Stack

Unchanged: Node ESM (`tracer/format.mjs`, `tracer/record.mjs`, `render/trace-to-html.mjs`), TypeScript pi extensions (`tracer/core.ts`, `tracer/first.ts`, `tracer/last.ts`), `node:test`, no dependencies, no build step.

## Commands

```sh
# tests
node --test render/render.test.mjs tracer/tracer.test.mjs

# record a lab (unchanged interface)
node tracer/record.mjs out.jsonl "prompt" --ext path/to/ext.js --html out.html

# render (unchanged interface)
node render/trace-to-html.mjs --explorer labs/scenarios.json labs/index.html
node render/trace-to-html.mjs labs/01-the-loop/trace.jsonl labs/01-the-loop/trace.html
```

## Project Structure

No new directories. Changes stay in `tracer/format.mjs`, `tracer/record.mjs`, `tracer/core.ts`, `render/trace-to-html.mjs`, and the two existing test files `tracer/tracer.test.mjs` and `render/render.test.mjs`.

## Code Style

Small pure helpers and dependency-injected options, matching the existing files:

```js
export function createTraceWriter({ append, run = randomUUID(), cwd = process.cwd(), ... } = {}) { ... }
export const siteFor = (e) => SITES.sites[e.event]?.find(...);
```

## Testing Strategy

`node:test` + `node:assert/strict`, in the two existing test files. Unit tests with a fake `createTraceWriter` `append` and hand-built records/meta objects; no live model needed. The existing fake-`pi` record test extends to emit a version for `--version`.

## Boundaries

- **Always:** keep trace format `v: 1` and backward compatible; old traces without the new header field must parse and render unchanged; keep the renderer usable with no build step; keep `record.mjs` CLI flags unchanged.
- **Ask first:** changing `FORMAT_VERSION`; modifying the committed lab traces under `labs/`; changing `labs/scenarios.json` shape.
- **Never:** fail rendering because of a version mismatch; add dependencies or a build step; query pi at page-view time; make the tracer require environment variables that break plain `pi -e tracer/first.ts`.

## Success Criteria

1. `tracer/record.mjs` obtains the version of the `pi` binary it is about to spawn via `pi --version` (using the `--pi` option's binary) and passes it to the tracer in the child environment. If the version command fails or prints nothing, recording still proceeds and exits 0.
2. When that value is present, the trace header includes a top-level `piVersion` string (e.g. `"1.10.0"`). When the tracer runs outside `record.mjs` with no version in its environment, the header omits `piVersion` rather than writing an empty or guessed value.
3. `parseTrace` exposes `piVersion` in its `meta`; traces without it still parse; `FORMAT_VERSION` remains `1`; all existing format tests pass.
4. Both renderer entry points pass the trace header `meta` into the rendered scenario: the single-trace CLI path (`render/trace-to-html.mjs:769-770` currently calls `render(records)` without meta) and the explorer path (`:766-767` currently spreads only manifest fields).
5. When `meta.piVersion` is present and differs from `SITES.pi`, the single-trace page and the affected scenario in the explorer show a visible mismatch banner naming the recorded version and the cited version. When `piVersion` equals `SITES.pi` or is absent, no banner appears.
6. `record.mjs` prints a warning on stderr when the spawned pi version differs from the cited version in `render/sites/pi-1.10.0.json`, but still records, renders, and exits 0.
7. Both committed labs still render with zero gaps, the explorer still renders both tabs, and the full test command passes with new tests covering criteria 1–6.

## Out of Scope (Deferred)

- Scenario-driven recording (`record.mjs --scenario`) — separate slice, ordered after this one.
- `trace-diff` CLI — separate slice, ordered last so it can consume scenario paths and version metadata from the earlier slices.
- Re-recording the committed lab traces to add `piVersion` — not needed for this slice; old traces stay versionless and warning-free.
- Selecting or rendering multiple cited pi versions (`sites/pi-<version>.json`) — this slice only compares against the existing cited version.
- Deterministic/replay provider and executable answer-key checks — separate concern, not part of version metadata.

## Unknowns & Decisions

- **Verified facts (`file:line`):**
  - `tracer/format.mjs:107` — header is `{ type: "header", v: FORMAT_VERSION, run, cwd, argv, startedAt, loadout? }`; no pi version.
  - `tracer/format.mjs:145` — parser rejects only `header.v !== FORMAT_VERSION`, so an optional added header field needs no version bump.
  - `tracer/record.mjs:38-46` — `buildCommand` returns `{ cmd: pi, args, env: { PI_TRACE } }`; `main` spawns it with `{ ...process.env, ...command.env }` at `:61`.
  - `pi --version` on the installed CLI prints `1.10.0`.
  - `render/trace-to-html.mjs:16` — `SITES` is loaded from `./sites/pi-1.10.0.json`; `SITES.pi` is used in copy at `:222`, `:578`, `:587`, `:714`.
  - `render/trace-to-html.mjs:758` — `load` returns only `parseTrace(...).records`, discarding header meta.
  - `render/trace-to-html.mjs:728` — `render(records, meta = {})` already accepts a meta argument, and `scenarioBody(records, meta)` at `:115` reads scenario fields like `name`/`description` from it; no header fields are consumed today.
  - `snapshot/pi-1.10.0/*.ts` — no version symbol is exposed to extension code, so the tracer cannot read pi's version from its API.
  - Existing test hooks: fake-pi spawn test at `tracer/tracer.test.mjs`, format round-trip and header-reject tests at `tracer/tracer.test.mjs`, lab render and explorer tests at `render/render.test.mjs`.
- **User-settled choices:**
  - Slice boundary: this spec is item 2 only (version in header + mismatch warning); items 1 and 4 are deferred to their own slices.
  - Version source: `record.mjs` runs `pi --version` and passes it to the tracer in the environment; the tracer omits the field when loaded outside `record.mjs`.
  - Mismatch behavior: the renderer shows a visible banner and still renders successfully.
- **Standing defaults:**
  - Header field name is `piVersion`; optional; format stays `v: 1`.
  - `record.mjs` warns on stderr when the installed pi differs from the cited version, but still records.
  - Committed lab traces are not regenerated for this slice.
  - Environment variable carrying the version from `record.mjs` to the tracer is internal (unset by default); its exact name is a plan detail.

## Open Questions

None.
