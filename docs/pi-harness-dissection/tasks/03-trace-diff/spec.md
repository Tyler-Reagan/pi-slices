Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Trace diff — V1

Seeds: [seed.md](../../seed.md)

## Objective
Add a read-only `node tracer/diff.mjs <a> <b> [--manifest <path>]` CLI that consumes traces or scenario pairs and prints a deterministic plain-text report of what an extension changed relative to a vanilla baseline: provider requests per turn, loadout, loop stop reasons/tokens, and event presence/order. It resolves a baseline-vs-extension scenario pair straight from `scenarios.json` to the two trace paths (e.g. `01-the-loop` vs `case-ponytail`) and flags cross-version comparisons as noise when the trace headers carry different `piVersion` values. Primary use is extension vs vanilla so a reader or extension author can see in one place where an extension alters what the model or loop sees without opening two HTML pages side by side. The command writes nothing to disk.

## Tech Stack
Node ESM (existing repo, Node 25.8.1), no dependencies. Imports `parseTrace` from `tracer/format.mjs` and `resolveScenario` from `tracer/record.mjs`.

## Commands
- Test: `node --test render/render.test.mjs tracer/tracer.test.mjs`
- Diff: `node tracer/diff.mjs <a> <b> [--manifest <path>]` — each of `<a>` and `<b>` is a scenario id from the manifest or a trace path
- Existing: `node tracer/record.mjs --scenario <id|all>`, `node render/trace-to-html.mjs <trace.jsonl> <out.html>`

## Project Structure
- New CLI: `tracer/diff.mjs` (pure comparison exported for tests, `main()` only when run directly, matching `tracer/record.mjs:153`).
- Tests: `tracer/tracer.test.mjs` (add unit and CLI tests alongside existing format/record tests).
- Docs: `README.md` run section (usage example).
- No changes to `render/`, `labs/`, or the trace format.

## Code Style
Line-oriented ESM with named exports and `[pi-slices]` error prefix, matching `tracer/record.mjs`:
```js
export function resolveScenario(manifest, id, manifestDir) { ... }
if (isMain()) main();
```

## Testing Strategy
`node:test` + `node:assert/strict` in `tracer/tracer.test.mjs`.
- Unit tests on synthetic v1 traces: volatile header/record fields ignored; provider payload path changes; loadout changes; loop stop reason/token changes; event presence/order changes; added/removed turns; equal traces report match; differing `piVersion` headers emit the cross-version noise warning while absent versions show `absent` without the warning.
- CLI spawn tests: committed `01-the-loop` vs `case-ponytail` exits 1 and report names the `ponytail` loadout command and changed messages/system prompt; a trace against itself exits 0 with `traces match`; scenario ids resolve from repo root; missing trace, unparseable trace, bad CLI args, and unreadable explicit manifest exit 2 with stderr message and no partial report.
- Regression: committed traces, `.html` pages, and `labs/index.html` stay untouched.

## Boundaries
- **Always:** parse both inputs before printing (no partial report on error); deterministic section order and sorted paths; use `parseTrace` and `resolveScenario`; keep exit codes `0` same / `1` different / `2` error.
- **Ask first:** adding output formats or flags beyond `--manifest` and `--help`; changing trace format, renderer output, or scenario manifest shape.
- **Never:** write/modify traces, pages, or any file; spawn `pi` or call a model/network; add dependencies; change committed lab artifacts for this slice.

## Success Criteria
1. `node tracer/diff.mjs <a> <b>` resolves each argument as a scenario id when it matches the manifest (default `labs/scenarios.json`, override `--manifest <path>`) and otherwise as a trace file path; scenario traces resolve via `resolveScenario`.
2. Comparison uses the effective view of each trace: the `last` record of each phase pair when present, else the `first` record, plus the header `loadout`. It ignores header `run`, `startedAt`, `cwd`, `argv`, record `t`, and object keys named `timestamp` recursively. The metadata section reports each trace's `piVersion` (or `absent`); when both traces carry a `piVersion` and they differ, the report flags the comparison as cross-version and warns that differences may be version noise rather than extension effects. When either header lacks `piVersion`, no cross-version warning is emitted and the metadata section shows `absent`.
3. Report prints fixed sections in order — metadata, loadout, provider requests, loop, events — with:
   - loadout differences in `tools`, `activeTools`, and `commands`;
   - provider requests aligned by turn order, reporting added/removed turns and JSON paths that differ in the payload (`added`/`removed`/`changed`), with one-line truncated value summaries;
   - loop differences per turn in message `stopReason` and token/cost usage fields;
   - event differences as missing/extra event names and the first index where the effective event-name sequence diverges.
4. Identical effective traces print `traces match` on stdout and exit 0; any reported difference exits 1; invalid arguments, missing/unreadable/unparseable trace, or unreadable/invalid explicit manifest print an error on stderr and exit 2 without a stdout report.
5. Tests cover all Success Criteria above, including the committed `01-the-loop` vs `case-ponytail` comparison and the cross-version noise warning.
6. `README.md` documents `node tracer/diff.mjs` usage with an extension-vs-vanilla example.
7. `node --test render/render.test.mjs tracer/tracer.test.mjs` passes, and `git diff --stat labs/` is empty.

## Out of Scope (Deferred)
- Cross-version drift analysis beyond the noise warning — no version normalization, upgrade guidance, or separate drift mode.
- HTML side-by-side diff page or explorer integration — renderer already shows first-vs-last layers within one trace.
- JSON or other machine-readable output — plain text only for this slice.
- Diffing the extension's internal first-vs-last layer — already drawn by `render/trace-to-html.mjs`.
- Normalizing semantic IDs/content beyond the listed volatile fields (e.g. `responseId`, `toolCallId`) — compare as-is until a real noise source appears.
- Tracer capture changes, renderer changes, scenario recording changes.

## Unknowns & Decisions
- **Verified facts (`file:line`):**
  - `parseTrace` (`tracer/format.mjs:142-169`) returns `{meta, records}` with blobs/same-pairs decoded; `loadout` is synthesized as a first record at `tracer/format.mjs:165-166`; headers emit `run`, `cwd`, `argv`, `startedAt`, optional `piVersion` at `tracer/format.mjs:109`; records carry `{phase, seq, pair, t, event, data}` at `tracer/format.mjs:163`; first/last pairing at `tracer/format.mjs:120-135`.
  - `resolveScenario(manifest, id, manifestDir)` (`tracer/record.mjs:54-78`) resolves scenario ids and trace paths; default manifest is `tracer/../labs/scenarios.json` (`tracer/record.mjs:13`).
  - Committed `labs/01-the-loop/trace.jsonl` and `labs/case-ponytail/trace.jsonl` have the same 27 event names/order (28 effective records incl. loadout). `case-ponytail` loadout has 7 extension commands vs 0 for vanilla; provider payloads differ in `messages` (including the system message) on both turns with identical `tools`; turn stop/usage totals are vanilla `toolUse/976`, `stop/1166` vs ponytail `toolUse/1636`, `stop/1830`. Both traces lack `piVersion`.
  - Renderer's `diffPaths` (`render/trace-to-html.mjs:35`) is a local unexported helper for its internal first/last layer, not reusable as a module.
  - Tests live in `tracer/tracer.test.mjs` (format tests at `tracer/tracer.test.mjs:14`; scenario CLI e2e at `tracer/tracer.test.mjs:329`), run with `node --test render/render.test.mjs tracer/tracer.test.mjs` (`tracer/tracer.test.mjs:1`).
- **User-settled choices:**
  - Primary use is extension vs vanilla (reframe gate answer, m00281).
  - Inputs accept both scenario ids and trace file paths (m00281).
  - Scope is provider requests + loadout + loop stop reasons/tokens + event presence/order; ignore volatile `run`, `startedAt`, `cwd`, `argv`, timestamps (m00281).
  - Output is plain text on stdout only; exit `0` same / `1` different / `2` error; no JSON or HTML (m00281).
  - The tool consumes traces and scenario pairs: a baseline-vs-extension scenario pair resolves straight from `scenarios.json` to the two trace paths, and cross-version comparisons (headers carry different `piVersion`) are flagged as noise (m00311).
- **Standing defaults:**
  - Effective view uses `last` per pair, falling back to `first` (final state after extensions; vanilla phases agree).
  - Ignore recursively keys named `timestamp` plus record `t`; everything else compares as-is, including `responseId` and `toolCallId`.
  - Changed paths print one-line truncated summaries for readability.
  - Manifest defaults to `labs/scenarios.json`; unreadable/invalid explicit manifest exits 2; unmatched arguments are paths.
  - `piVersion` absent on either trace shows `absent` in metadata with no cross-version noise warning (the check only fires when both headers have versions).
  - No new dependencies, no file writes, deterministic sorted path output, root README only for docs.

## Open Questions
None.
