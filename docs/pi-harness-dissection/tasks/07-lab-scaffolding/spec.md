Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Lab scaffolding `--new-lab` — V1

Seeds: [seed.md](../../seed.md)

## Objective
Add a one-command way to create and record a new lab: `node tracer/record.mjs --new-lab <id> --prompt "<text>" [--ext <path>]... [--tools bash] [--fixture <dir>] [--manifest <path>] [--pi pi]` creates the lab directory (and default fixture), records through the two tracers, renders the page, appends the manifest entry, and rebuilds the explorer. Invalid input writes nothing; a failed recording/rendering leaves no manifest entry and removes directories the scaffold created.

## Tech Stack
Node ESM, existing `tracer/record.mjs` (`parseArgs`, `recordRun`, `renderPage`, `buildCommand`), `node:test` with a fake `--pi` executable (same pattern as existing record tests). No dependencies.

## Commands
- Test: `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`
- Help: `node tracer/record.mjs --help`

## Project Structure
- `tracer/record.mjs` — CLI parsing, scaffolding, manifest/explorer writing, failure cleanup.
- `tracer/tracer.test.mjs` — tests.
- `README.md` — scaffold usage docs.

## Code Style
Follow `tracer/record.mjs` style: exported `parseArgs`/helpers for tests, `main()` for CLI, `console.error` + exit 2 on usage/validation errors, exit pi's status/1 on run failure, small local helpers, no new files/modules.

## Testing Strategy
- Unit: `parseArgs` accepts scaffold flags and rejects conflicts/invalid values before writes.
- Integration (temp dir + fake pi copying a committed trace):
  - default fixture creation, lab dir, trace/html, manifest entry, explorer, manifest JSON formatting;
  - `--fixture` existing directory reuses it (no new fixture dir);
  - `--ext` repeatable, paths stored in manifest portable form, passed to pi in order between tracers;
  - duplicate id / existing lab dir / missing fixture / missing ext / bad name -> exit 2, manifest unchanged, no new dirs;
  - failing fake pi -> exit nonzero, manifest unchanged, created dir removed.
- Existing tests remain green.

## Boundaries
- **Always:** validate all input and existing paths before creating anything; preserve existing `--scenario` and positional record flows; write manifest as JSON with 2-space indent + trailing newline; rebuild explorer via existing renderer CLI; clean up scaffold-created directories and restore manifest on failure; escape nothing (JSON/markdown safe).
- **Ask first:** changing trace format, record command flags for existing modes, manifest schema beyond the existing fields, adding dependencies.
- **Never:** spawn network, edit committed lab traces/pages/manifests, change renderer/tracer core, or require pi for tests (always pass fake `--pi`).

## Success Criteria
1. `parseArgs` supports `--new-lab <id>`, `--prompt <text>`, `--fixture <dir>` in addition to existing flags; `--new-lab` conflicts with `--scenario`, positional arguments, and `--html`; requires `--prompt`; id must match `^[a-z0-9][a-z0-9-]*$` (no leading/trailing/double hyphen? if regex allows double, reject `--`? use `^[a-z0-9]+(?:-[a-z0-9]+)*$`), and errors throw clear messages. `--manifest` defaults to `labs/scenarios.json` for `--new-lab`.
2. Scaffold validates before writes: manifest exists and is a JSON array; id not already in manifest; lab dir `<manifestDir>/<id>` does not exist; `--fixture` path exists and is a directory; every `--ext` path exists; invalid -> exit 2, stderr message, manifest and filesystem unchanged.
3. On success:
   - creates `<manifestDir>/<id>/`; if `--fixture` omitted, creates `<manifestDir>/<id>/fixture/` and sets `record.cwd` to `<id>/fixture`; if `--fixture` given, sets `record.cwd` to a portable path (relative to manifest dir if inside, `~/...` if under home, else absolute) and creates no fixture;
   - records with existing sandwich command using prompt, tools (default `bash`), given extensions (normalized portable paths stored in manifest, resolved for pi), and `--pi`; renders `<trace>.html` and rebuilds `<manifestDir>/index.html` using existing renderer;
   - appends manifest entry `{ id, name: id, description: prompt, trace: "<id>/trace.jsonl", record: { cwd, tools, prompt, extensions } }`, JSON 2-space + newline; existing entries untouched/order preserved.
4. Failure cleanup: if recording, page render, manifest write, or explorer render fails, exit nonzero, restore prior manifest content (if written), and remove the lab directory the scaffold created (including default fixture); a pre-existing `--fixture` directory is never deleted. No partial manifest entry remains.
5. Tests cover the cases in Testing Strategy; `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs` passes.
6. `README.md` documents `--new-lab` usage/options briefly (and `--help`/USAGE includes it); no other README changes. No committed lab trace, page, or manifest changed (`git diff --stat labs/ tracer/record.mjs` allowed only tracer/record.mjs; `labs/` diff empty).

## Out of Scope (Deferred)
- Copying fixture trees, interactive prompts, `--name`/`--description` flags, discovery/replay/provider flags.
- Auto-updating breakdown/task logs or lab prose.
- Recording without pi (replay mode comes separately).

## Unknowns & Decisions
- **Verified facts (`file:line`):**
  - `tracer/record.mjs:19-49` `parseArgs`; `:54-78` `resolveScenario`; `:77-86` `buildCommand`; `:100-113` `recordRun`; `:115-119` `renderPage`; `:121-157` `main`.
  - Existing tests in `tracer/tracer.test.mjs:83-105` parse/build; `:135-171` temp manifest + fake pi scenario flow; `:330-389` logging fake pi; fake pi shell/node scripts copy `$FAKE_TRACE` to `$PI_TRACE` and exit 0 for `--version`.
  - Manifest entries have `id`, `name`, `description`, `trace`, `record: { cwd, tools, prompt, extensions }`; explorer built at `join(dirname(manifestPath), "index.html")`.
  - `recordRun` currently calls `process.exit` on pi failure; scaffold failure cleanup needs a return/throw path instead (keep existing CLI exit codes).
- **User-settled choices:** none beyond ordered program authorization (m00332); defaults below stand.
- **Standing defaults:**
  - Manifest entry defaults `name = id`, `description = prompt`; no extra name/description flags.
  - Portable path helper: relative to manifest dir if inside it, `~/...` if under home, otherwise absolute.
  - `--new-lab` runs recording immediately (requires pi; tests use fake pi).
  - Existing `--scenario`/positional behavior unchanged.

## Open Questions
None.
