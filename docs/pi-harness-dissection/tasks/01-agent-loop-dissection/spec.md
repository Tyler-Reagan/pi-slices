Consumer: /plan. Delete when: this slice ships and is logged, or the idea closes.

# Spec: Agent Loop at the Help Desk — V1

Seeds: [seed.md](../../seed.md), [breakdown.md](../../breakdown.md)

## Objective

Build the first slice of the pi harness dissection reference: a static, browser-only low-poly 3D help desk that teaches the pi agent loop by letting a learner click any object and inspect both a real pi 1.10.0 source excerpt and the live data object for that step.

The learner should be able to explain, after using this one page: a fresh model receives a newly assembled packet each turn; the model can only request work, not perform it; the host executes tool requests and pins the results to the case; the next request is rebuilt from the updated thread and given to a new rep; when there are no tool calls and no queued messages, the loop stops.

The office is explorable at rest. An optional scripted two-reply replay starts only when the learner presses **Run replay**: one user note on the case wall (`Please list the files in the case folder.`) → fresh printout → Rep #1 requests `bash` (`ls -1`) → Workshop runs it against a tiny fixed workspace fixture and the result is pinned to the case → case is reprinted with the result → a new Rep #2 reads the new printout and posts the final reply → the desk goes idle. The reprint is visibly animated for each turn (instantly under reduced motion).

This is one independently shippable slice: the API-backed runtime, branches, compaction, and live extension hooks are all excluded below.

## Tech Stack

- Runtime: Node v25.8.1 / npm 11.11.0 (repo initially has no `package.json`; new app lives at the repo root).
- App: React 19.3.1 + React DOM 19.3.1, TypeScript 7.1.2 (strict), Vite 8.4.4, `@vitejs/plugin-react` 6.3.1.
- 3D: `three` 0.188.0, `@react-three/fiber` 9.8.2, `@react-three/drei` 10.7.9. Peer constraints were checked: Fiber 9.8.2 accepts React `>=19 <19.4`; drei 10.7.9 accepts React `^19`, `three >=0.159`, and Fiber `^9.0.0`; React 19.3.1 satisfies both.
- Tests: Vitest 5.1.2 (Node environment; `react-dom/server` for markup smoke tests).
- Styling: plain CSS with custom properties; no CSS framework.
- No router, no state library, no syntax-highlighting library, no backend, no external 3D assets, textures, or fonts. Source excerpts render as plain preformatted text with line numbers.

## Commands

Run from the repo root:

```sh
npm install
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build -> static dist/
npm run preview    # serve the built dist/
npm run test       # vitest run
npm run typecheck  # tsc --noEmit
```

No linter is configured in this slice; strict TypeScript plus `npm run typecheck` is the static check.

## Project Structure

Snapshot source lives in the app but is never compiled or executed:

```text
docs/pi-harness-dissection/tasks/01-agent-loop-dissection/
  spec.md
  plan.md                      # /plan next
package.json, package-lock.json, index.html
vite.config.ts, tsconfig.json, tsconfig.node.json
src/
  main.tsx, App.tsx, styles.css
  snapshot/
    provenance.json            # upstream package/version/license/source-map origin/extraction date
    snapshot.ts                # raw imports, line-range lookup, excerpt validation
    pi-1.10.0/
      pi-agent-core/package.json
      pi-coding-agent/package.json
      pi-agent-core/src/agent.ts
      pi-agent-core/src/agent-loop.ts
      pi-agent-core/src/types.ts
      pi-ai/src/utils/transcript.ts
      pi-coding-agent/src/core/agent-session.ts
      pi-coding-agent/src/core/extensions/types.ts
      pi-coding-agent/src/core/messages.ts
      pi-coding-agent/src/core/skills.ts
      pi-coding-agent/src/core/system-prompt.ts
      pi-coding-agent/src/core/tools/bash.ts
      pi-coding-agent/src/core/tools/read.ts
  data/
    world.ts                   # object ids, labels, source refs, descriptors
    case.ts                    # scripted notes, workspace fixture, tool forms, policy/KB fixtures
    printout.ts                # pure printout and model-request builders
    replay.ts                  # pure scripted replay state/step reducer
  scene/HelpDeskScene.tsx      # R3F canvas, primitives, labels, selection, reprint/rep visuals
  ui/
    XRayPanel.tsx
    ObjectList.tsx             # always-visible keyboard-accessible object list
    ReplayControls.tsx
    ProvenanceBadge.tsx
  test/                        # Vitest unit and markup tests
```

`src/snapshot/pi-1.10.0/**` is listed in `tsconfig.json` `exclude`; those files are imported only as Vite `?raw` text. Their canonical paths are package-relative roots (`pi-agent-core/...`, `pi-coding-agent/...`, `pi-ai/...`) matching the source-map package origins.

## Code Style

Strict TypeScript; no `any`; pure data builders in `src/data/` separated from React components; named exports for shared data/helpers; plain CSS; sentence-case UI copy with no placeholder wording.

Key shared types (single source of truth for scene, list, x-ray, and tests):

```ts
export type DeskObjectId =
  | "case-wall" | "printer" | "rep-booth" | "records"
  | "workshop" | "checkpoints" | "pi-badge";

export type SourceRef = {
  file: SnapshotFile;    // package-relative snapshot path
  start: number;         // 1-based inclusive
  end: number;           // 1-based inclusive
};

export type DeskObject = {
  id: DeskObjectId;
  label: string;
  sources: SourceRef[];
};
```

## Testing Strategy

`npm test` runs Vitest in Node. Tests cover the single source of truth, not WebGL pixels:

1. **Snapshot integrity:** every `SourceRef` in `world.ts` resolves to an existing committed snapshot file with `1 <= start <= end <= lineCount` and a non-empty excerpt; `provenance.json` names `@earendil-works/pi-coding-agent@1.10.0` and `@earendil-works/pi-agent-core@1.10.0`; no x-ray path or app runtime reads the live local install.
2. **Printout derivation:** `buildPrintout(caseWall)` equals `{ policyHeader, activeThread, requestForms, kbIndex }`; `activeThread` is the case-wall thread state (cloned, in order); printout #1 has the user note and no tool result; printout #2 has the user note, Rep #1's tool-call message, and the Workshop tool result. The assembled model request puts prompt/KB text in a leading system message with `toolsAdded` request forms, followed by the thread, matching the transcript contract.
3. **Replay reducer:** the scripted sequence visits every state in order, never auto-runs before Run, assigns different rep labels to the two turns, clears the booth at idle, and derives Workshop output from the fixed workspace fixture. `ls -1` output must equal the sorted fixture entries (`README.md`, `notes/`, `ticket-1042.md`) and the response step must include that result.
4. **Object-list and x-ray markup:** `renderToStaticMarkup` of the object list contains seven buttons, one per required object; rendering the x-ray for each object contains its source file path, a line range, an excerpt, and a JSON data section; no rendered copy contains `coming soon`, `lorem`, or `placeholder`.
5. **Build/typecheck:** `npm run typecheck` and `npm run build` pass.

Manual verification after `npm run build` / `npm run preview`: serve `dist/`, click every object with the pointer, select every object from the DOM list by keyboard, close the x-ray with Escape and the Close button, run and reset the replay, and check the reduced-motion path.

Known boundary: there is no browser E2E runner in this slice. The 3D pointer-picking and visual animation are verified manually; the shared model, source refs, DOM list, and x-ray marking are covered by Vitest.

## Boundaries

- **Always:** load x-ray source from the committed snapshot; keep the world, printout, and replay derivations pure and tested; show file path and 1-based line range for every excerpt; keep all interactive controls reachable by keyboard with visible focus; respect `prefers-reduced-motion`; label the Workshop and KB data as scripted fixtures, not live pi; include snapshot provenance and upstream MIT license metadata.
- **Ask first:** adding dependencies beyond the locked stack; changing the scripted user note, tool command, workspace fixture, or replay state order; adding pi source files outside the snapshot list above; expanding scene or UI scope beyond this slice.
- **Never:** start a live pi runtime or call an API/provider; read source from the local pi install at build or runtime (the `/tmp/pi110src` extraction used during spec research is not an app input); execute a real shell or arbitrary user command (Workshop is a fixed-fixture simulator); compile or execute snapshot files; add branching, compaction, steering, follow-up, abort, hook execution, or full skill article fetch to this slice; add placeholder/“coming soon” UI; create a future-slice notes/inventory document.

## Success Criteria

1. `npm run build` exits 0 and produces a static `dist/` with no backend; the page renders the office diorama and displays a visible `pi 1.10.0` badge.
2. The scene contains the required world objects: `case-wall`, `printer`, `rep-booth`, `records` (Records / read), `workshop` (Workshop / bash), `checkpoints` (five inert labeled extension sockets: `before_agent_start`, `tool_call`, `tool_result`, `turn_end`, `session_before_compact`), and `pi-badge`.
3. Every object can be selected by pointer click in the scene and from the always-visible DOM object list via Tab + Enter/Space; the selected object is visibly indicated; the x-ray panel opens for the selected object, closes with Escape or the Close button, and updates its data when the replay advances.
4. Every x-ray panel shows real pi 1.10.0 source loaded from the committed snapshot with its package-relative file path, inclusive line range, excerpt, the help-desk role explanation, and the current data object; no excerpt or runtime path comes from the live local install.
5. The source snapshot contains the files listed in Project Structure plus `provenance.json` recording upstream packages, version `1.10.0`, MIT license, source-map origin, extraction date, and the file manifest; snapshot files are raw text and are not typechecked or executed.
6. Before Run, the desk is idle: case wall holds the user note only, the rep booth is empty, and the printer has no active printout. Pressing **Run replay** plays the full two-reply sequence with visible reprints; **Reset** returns to idle. Pressing Run is the only way replay starts.
7. At rest and during replay, the printer's visible printout equals the derived printout object: policy header + active thread + blank request forms for `read` and `bash` + catalog-only KB index (`collect-seed`, `encode-guardrails`, titles only, no full skill bodies). Printout #1 contains the user note and no bash result; printout #2 contains the user note, Rep #1's assistant tool-call message, and the bash result pinned to the case wall.
8. Rep #1 and Rep #2 are visibly distinct (numbered badge/label); each booth occupant appears only after its printout exists and reads only that printout; the booth is empty again at idle. The turn-two model request data object shows the updated thread and includes the bash result.
9. Workshop executes the scripted request `bash` with `command: "ls -1"` against the fixed workspace fixture and displays `README.md`, `notes/`, `ticket-1042.md`; the result note includes that output and appears in printout #2. Rep #2 posts a final reply naming those entries, and no third printout is produced.
10. The checkpoints are visibly marked inert/not wired in this slice; their x-ray shows the real `ExtensionAPI.on` overloads and event type excerpts from the snapshot without claiming any hook executes.
11. Automated tests pass for snapshot integrity, printout derivation, replay sequence, Workshop fixture output, object-list/x-ray markup, and probe copy; there are no placeholder UI strings.
12. `prefers-reduced-motion: reduce` makes replay state changes instant and removes non-essential motion; the page otherwise has no continuous camera motion or auto-advancing UI.

## Out of Scope (Deferred)

- Branching, fork/clone, tree navigation, and compaction — session-tree mechanics get their own slice after the loop is solid.
- Parallel tool-call animation, steering, follow-up, and abort timing/interaction — the two-reply sequential path already demonstrates stateless rebuild.
- Filled extension staff, hook execution, checkpoint wiring, and full event semantics — only inert checkpoint markers ship now.
- Full skill article fetching, prompt templates, and deep grounded examples from ponytail/agent-primitives — deferred to the extension/skill slices; this slice only shows a catalog-only KB index.
- Live pi runtime, arbitrary user prompts, provider/auth integration, session persistence, and real shell/filesystem execution — the seed excludes a live runtime/sandbox, and this slice is a scripted static reference.
- Mobile-specific layout, route/deep-link state, save/share, syntax highlighting, and richer camera navigation — not needed to prove the first slice; desktop-first static page only.

## Unknowns & Decisions

- **Verified facts (`file:line`):** Upstream source was extracted from the npm 1.10.0 source maps for research to `/tmp/pi110src` (ephemeral, not an app input); canonical package-relative paths and line ranges below are for the committed snapshot.
  - `pi-agent-core/src/agent-loop.ts:172-188` drives the loop from steering messages and `hasMoreToolCalls`; `:267-286` appends each tool result to both `currentContext.messages` and `newMessages`; `:289-326` exits only when there are no tool calls, steering messages, or follow-ups, and otherwise continues with a new turn.
  - `pi-agent-core/src/agent-loop.ts:389-417` runs `transformContext`, `convertToLlm`, and `normalizeContext` before calling the stream function; `pi-ai/src/utils/transcript.ts:10-34` creates the leading system message and folds system prompt/tools into it; `pi-agent-core/src/types.ts:17-25` states system prompt and tool declarations are carried by transcript system messages, never `context.systemPrompt`/`context.tools`.
  - `pi-agent-core/src/agent.ts:78-96` unshifts `createInitialSystemMessage(initialState?.systemPrompt, tools.map(toToolDeclaration))` when no leading system message exists; `pi-agent-core/src/types.ts:382-420` documents that the transcript's system messages carry the prompt and tool declarations; `types.ts:514-520` defines `AgentContext.messages`.
  - `pi-agent-core/src/agent-loop.ts:512-531` executes tools sequentially only when `config.toolExecution === "sequential"` or a called tool has `executionMode === "sequential"`; otherwise parallel.
  - `pi-coding-agent/src/core/system-prompt.ts:146-213` builds prompt sections in order, including preamble, tools, rules, docs, project context, skills catalog, model, and cwd; `:174-175` is the default "You are a coding assistant running inside pi..." preamble. `pi-coding-agent/src/core/agent-session.ts:1841-1869` rebuilds prompt options from loaded skills/context files, and `:2278-2316` / `:2382-2405` expand prompt templates and `/skill:name` commands before the user message exists.
  - `pi-coding-agent/src/core/skills.ts:364-393` `formatSkillsForPrompt` filters non-invocable skills, returns only the available-skills catalog (name, description, location), and tells the model to load a skill's file with the read tool; it does not embed full skill bodies.
  - `pi-coding-agent/src/core/messages.ts:157-205` `convertToLlm` maps agent/custom messages to LLM messages, wrapping branch and compaction summaries.
  - `pi-coding-agent/src/core/tools/read.ts:14-18` defines the `read` schema (`path`, optional `offset`/`limit`); `:229-249` defines the `read` tool. `pi-coding-agent/src/core/tools/bash.ts:40-45` defines the `bash` schema (`command`, optional `timeout`); `:283-310` defines the shell tool and execute loop; `:478-496` names it `bash` and creates it. Bash is host-side real execution in pi, so this slice simulates it with a deterministic fixture instead.
  - `pi-coding-agent/src/core/extensions/types.ts:981-1006` defines the before-agent-start event and result types; `:1242-1252` defines tool-call event bases; `:1687-1713` and `:1726-1736` contain the `ExtensionAPI.on` overloads for `session_before_compact`, `before_agent_start`, `turn_end`, `tool_call`, and `tool_result`.
  - Environment/repo facts: repo `/Users/tylerreagan/Projects/pi-slices` contains only `docs/pi-harness-dissection/seed.md` and `breakdown.md`; no `package.json` and no `AGENTS.md` at the checked depth. Pi is installed at `/Users/tylerreagan/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/pi-coding-agent`; npm latest and both installed core packages are 1.10.0, MIT, repository `github.com/earendil-works/pi`. Package dists contain no `src`; `.js.map` files embed TypeScript `sourcesContent`.
  - Version checks on 2026-12-20: React/React DOM 19.3.1, Vite 8.4.4, TypeScript 7.1.2, three 0.188.0, Fiber 9.8.2, drei 10.7.9, Vitest 5.1.2, `@vitejs/plugin-react` 6.3.1.
- **User-settled choices:** The seed's browser reference scope (real pi source from a pinned release snapshot, no enforced learning path, agent loop/context/session/extensions center of gravity, no live runtime). The help-desk/office analogy, confirmed by the user. The confirmed breakdown slice "Agent loop at the help desk" and its boundaries: static explorable low-poly office, two-reply scripted replay, source + data x-ray per object, committed snapshot, no backend, no deferred mechanics. The user declined a future-slice notes/inventory document and asked to proceed to spec.
- **Standing defaults:** Stack is Vite + React + TypeScript + React Fiber/drei from the confirmed breakdown draft; the case wall displays the full thread including Rep #1's assistant tool-call slip (needed for a truthful turn-two printout and matching pi's message transcript); KB index is titles-only per breakdown while the x-ray shows pi's real catalog format; policy header and tool forms are scripted fixtures following pi's section/schema order, not a live `buildSystemPrompt` call; Rep #1/#2 labels and empty-at-idle booth; Run/Reset-only replay with fixed ~1.1s auto-advance; Workshop's only supported command is the scripted `ls -1` against the three-entry fixture, and Records is an idle tool window with the real read schema; source viewer is plain `<pre>` with line numbers, no highlighter; tests are Vitest Node + `react-dom/server`, no browser E2E; desktop-first WebGL, no mobile layout; no linter beyond strict TypeScript; scene uses in-code primitives and DOM labels only.

## Open Questions

None. The standing defaults above are the points to object to at approval; any change to the confirmed slice boundary or replay script routes back through the user.
