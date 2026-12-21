Consumer: the builder. Delete when: this slice ships and is logged, or the idea closes.

# Plan: Agent Loop at the Help Desk

Source spec: `docs/pi-harness-dissection/tasks/01-agent-loop-dissection/spec.md`

## Slice boundary

- **In the slice (files and areas):** the app at the repo root — `package.json`, `package-lock.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, and all new code/tests under `src/**` (including the read-only snapshot under `src/snapshot/pi-1.10.0/**` and `src/snapshot/provenance.json`), producing `dist/` via Vite.
- **Out of the slice (files and areas):** `docs/**` (read the spec, seed, and breakdown; do not edit them), anything outside `/Users/tylerreagan/Projects/pi-slices`, live pi/runtime/network calls, real shell execution, pi mechanics deferred in the spec, dependencies beyond Task 1, and any future-slice notes file.

## Route

- [ ] Task 1 — Scaffold config and test toolchain
- [ ] Task 2 — Add renderable app shell and smoke test
- [ ] Task 3 — Commit agent-core snapshot files and provenance manifest
- [ ] Task 4 — Commit prompt and context snapshot files
- [ ] Task 5 — Commit session, tool, and extension snapshot files
- [ ] Task 6 — Add snapshot loader, world model, and integrity tests
- [ ] Task 7 — Add case fixtures, printout builder, and tests
- [ ] Task 8 — Add scripted replay reducer and tests
- [ ] Task 9 — Add object list and x-ray panel with markup tests
- [ ] Task 10 — Add the 3D help-desk scene
- [ ] Task 11 — Add replay controls, provenance badge, and object data mapping
- [ ] Task 12 — Wire the app, controls, x-ray, and layout
- [ ] Task 13 — Add reprint/rep animations and reduced-motion polish

## Decisions

| # | Decision | Recommended / settled | Alternatives | Why | Settled by |
|---|---|---|---|---|---|
| 1 | Stack and versions: Vite 8.4.4, React/React DOM 19.3.1, TypeScript 7.1.2, three 0.188.0, Fiber 9.8.2, drei 10.7.9, Vitest 5.1.2 | Settled | Vanilla three or other UI stack | Already checked for peer compatibility and recorded in spec | Spec standing default |
| 2 | Printout is captured when printed (`state.packet`), not recomputed live when the thread changes | Recommended default | Recompute printout from live thread every render | Shows printout #1 lacking the bash result while the case gains it, matching per-request assembly | Plan default |
| 3 | Replay has seven states (`idle`, `turn1-print`, `turn1-request`, `turn1-result`, `turn2-reprint`, `turn2-reply`, `idle-complete`) and six `advanceReplay` transitions | Recommended default | Fewer states or separate turn substeps | Deterministic reducer, directly matches the spec's visible sequence | Plan default |
| 4 | Case wall displays Rep #1's assistant tool-call note as part of the thread | Settled | Omit it and show only user note, result, and final reply | Turn-two printout needs the complete thread and pi messages include the tool call | Spec standing default |
| 5 | KB index is titles-only (`collect-seed`, `encode-guardrails`); x-ray shows pi's real catalog format | Settled | Full catalog entries or full skill bodies | Matches breakdown wording and avoids full article fetch | Spec standing default |
| 6 | Workshop supports only `ls -1` against `README.md`, `notes/`, `ticket-1042.md`; Records is an idle read-tool window | Settled | Real shell or arbitrary commands | Slice excludes real execution and arbitrary prompts | Spec standing default |
| 7 | Snapshot is 13 listed files copied verbatim from npm source maps plus `provenance.json`; extraction is one-time, never build/runtime | Settled | Extract at build time or fetch upstream | Spec requires a committed pinned snapshot | Spec standing default |
| 8 | App state is local React state plus pure data modules; replay timer is a 1100 ms `useEffect` timeout | Recommended default | Router, reducer store, or state library | No routing or shared state needed; fewer dependencies | Plan default |
| 9 | Tests use Vitest Node and `renderToStaticMarkup`; the App smoke test mocks `HelpDeskScene`; no browser E2E | Settled | Playwright or jsdom | WebGL cannot render in Node; pointer picking is a manual final check | Spec standing default |
| 10 | Toolchain config is a root solution `tsconfig.json` referencing `tsconfig.app.json` and `tsconfig.node.json`, with one `vite.config.ts` carrying Vitest settings | Recommended default | One combined tsconfig or separate Vitest config | Standard Vite layout, keeps snapshot exclusion and Node config types separate | Plan default |
| 11 | X-ray source meta is ASCII `path:start-end`; excerpts are plain `<pre>` lines numbered with actual source line numbers | Recommended default | En dash ranges or syntax highlighter | Easy to assert in tests and needs no extra dependency | Plan default |
| 12 | `@types/react`, `@types/react-dom`, `@types/three`, and `@types/node` use the latest versions compatible with the pinned stack at install time | Recommended default | Pin unverified type versions | Core runtime versions were verified; type packages are dev-only | Plan default |

## Unknowns

- **Found facts (`file:line`):**
  - Repo is docs-only (`docs/pi-harness-dissection/seed.md`, `breakdown.md`); no `package.json` exists yet. Node v25.8.1 / npm 11.11.0 are available.
  - Pi 1.10.0 packages are installed at `/Users/tylerreagan/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/`; `pi-coding-agent/package.json:2-3` and `:89-94`, `pi-agent-core/package.json:2-3` and `:37-42` confirm version `1.10.0`, MIT, repository `git+https://github.com/earendil-works/pi.git`.
  - Source maps exist and embed full TypeScript sources at `pi-agent-core/dist/{agent,agent-loop,types}.js.map`, `pi-ai/dist/utils/transcript.js.map`, `pi-coding-agent/dist/core/{system-prompt,skills,messages,agent-session}.js.map`, `pi-coding-agent/dist/core/tools/{bash,read}.js.map`, and `pi-coding-agent/dist/core/extensions/types.js.map`.
  - Loop and assembly facts to cite are in the spec Verified facts: `pi-agent-core/src/agent-loop.ts:172-188`, `:267-326`, `:389-417`, `:512-531`; `pi-agent-core/src/types.ts:17-25`, `:382-420`, `:514-520`; `pi-ai/src/utils/transcript.ts:10-34`; `pi-coding-agent/src/core/system-prompt.ts:146-213`; `pi-coding-agent/src/core/skills.ts:364-393`; `pi-coding-agent/src/core/messages.ts:157-205`; `pi-coding-agent/src/core/agent-session.ts:1841-1869`, `:2278-2316`, `:2382-2405`; `pi-coding-agent/src/core/tools/bash.ts:40-45`, `:283-310`, `:478-496`; `pi-coding-agent/src/core/tools/read.ts:14-18`, `:229-249`; `pi-coding-agent/src/core/extensions/types.ts:981-1006`, `:1242-1252`, `:1687-1713`, `:1726-1736`.
  - Expected snapshot line counts (verified with `wc -l` on the extracted sources): `agent.ts` 623, `agent-loop.ts` 952, `types.ts` 551, `transcript.ts` 263, `system-prompt.ts` 249, `skills.ts` 511, `messages.ts` 205, `agent-session.ts` 4640, `bash.ts` 503, `read.ts` 363, `extensions/types.ts` 2364, `pi-agent-core/package.json` 50, `pi-coding-agent/package.json` 98.
- **Still to verify (with default if it cannot be verified):**
  - Pinned npm install peer resolution (Vite 8/TS 7/Vitest 5/React 19.3.1/Fiber 9.8.2/drei 10.7.9): run `npm install`; if peer resolution fails, stop and report rather than changing pinned runtime versions or swapping libraries.
  - Snapshot `sourcesContent` line endings/counts: normalize CRLF to LF and drop only a single trailing empty split line; if a count differs, confirm the upstream package version before committing and record actual counts in provenance; do not edit source text.
  - `ReactDOMServer` cannot render the WebGL `<Canvas>`: mock `HelpDeskScene` in `src/test/smoke.test.ts`; if any other DOM component fails SSR, keep smoke coverage to DOM-only components and rely on `npm run build` plus manual preview for scene checks.

## Dependency Graph & Risks

```text
Task 1 -> Task 2 -> Task 12
Task 1 -> Tasks 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10 -> 11 -> 12 -> 13
                        6 -> 9, 10
                        8 -> 9, 10, 11
                        9, 10, 11 -> 12
```

- **High — snapshot extraction errors:** line-count and excerpt assertions in `src/test/snapshot.test.ts` catch truncation, wrong file, or missing entries before UI work starts.
- **Medium — WebGL/pointer picking and label overlap:** the DOM object list is the canonical keyboard path; pointer selection and label legibility are checked manually in the final preview. No external 3D assets are allowed.
- **Medium — package/SSR compatibility:** pinned versions were checked; if `npm install`, `tsc -b`, or Vite build fails on peer/toolchain mismatch, stop and report instead of adding alternative libraries. Mock the scene for SSR tests.
- **Low — animation timing:** keep transitions short, stop at final state, and jump straight to final state under `prefers-reduced-motion`.

## Tasks

### Task 1 — Scaffold config and test toolchain

- **Scope:** M — 5 files
- **Depends on:** None
- **Read first:** spec `Tech Stack`, `Commands`, `Project Structure`; confirm repo has no `package.json`.
- **Files:** `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`
- **Acceptance criteria:**
  - [ ] `package.json` pins `react`/`react-dom` `19.3.1`, `three` `0.188.0`, `@react-three/fiber` `9.8.2`, `@react-three/drei` `10.7.9`, `typescript` `7.1.2`, `vite` `8.4.4`, `@vitejs/plugin-react` `6.3.1`, `vitest` `5.1.2`; adds compatible `@types/*`; defines scripts `dev`, `build` (`tsc -b && vite build`), `preview`, `test` (`vitest run`), `typecheck` (`tsc -b`).
  - [ ] `tsconfig.json` is a solution file referencing `tsconfig.app.json` and `tsconfig.node.json`; app config is strict, includes `src`, excludes `src/snapshot/pi-1.10.0`, and uses `types: ["vite/client"]`; node config covers `vite.config.ts` with `types: ["node"]`.
  - [ ] `vite.config.ts` enables the React plugin and Vitest `environment: "node"`, `include: ["src/test/**/*.test.ts"]`; no source files exist outside config.
- **Verify:** `npm install && npm run typecheck` -> exit 0; `package-lock.json` created; both typechecks pass with no errors.

### Task 2 — Add renderable app shell and smoke test

- **Scope:** M — 5 files
- **Depends on:** Task 1
- **Read first:** spec `Objective`, `Project Structure`, `Code Style`; `vite.config.ts`.
- **Files:** `index.html`, `src/main.tsx`, `src/App.tsx`, `src/styles.css`, `src/test/smoke.test.ts`
- **Acceptance criteria:**
  - [ ] `index.html` has `#root` and loads `/src/main.tsx`; `main.tsx` imports `styles.css` and mounts `<App />` in `StrictMode`; `App` renders `<main>` with `<h1>Pi Harness Dissection</h1>` and a real one-line subtitle naming the help-desk pi 1.10.0 dissection.
  - [ ] `styles.css` defines the neutral dark theme, box sizing/reset, and visible `:focus-visible` outlines; no external fonts or assets.
  - [ ] `smoke.test.ts` renders `<App />` with `renderToStaticMarkup` and asserts the heading plus absence of `coming soon`, `lorem`, and `placeholder`.
- **Verify:** `npm run build && npm test` -> build exits 0, `dist/index.html` exists, and 1 test file passes.

### Task 3 — Commit agent-core snapshot files and provenance manifest

- **Scope:** M — 5 files
- **Depends on:** Task 1
- **Read first:** spec `Verified facts` and `Project Structure`; local package files under `/Users/tylerreagan/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/`. For each `.js.map`, parse JSON, locate the `sources` entry whose path ends with the target `src/...` file, and copy the matching `sourcesContent` string verbatim (normalize CRLF to LF, single trailing newline). Copy `package.json` verbatim. This is one-time extraction; the app must never reference this install path.
- **Files:** `src/snapshot/pi-1.10.0/pi-agent-core/package.json`, `src/snapshot/pi-1.10.0/pi-agent-core/src/agent.ts`, `src/snapshot/pi-1.10.0/pi-agent-core/src/agent-loop.ts`, `src/snapshot/pi-1.10.0/pi-agent-core/src/types.ts`, `src/snapshot/provenance.json`
- **Acceptance criteria:**
  - [ ] Snapshot files match upstream source text and line counts: `agent.ts` 623, `agent-loop.ts` 952, `types.ts` 551, `pi-agent-core/package.json` 50; `agent-loop.ts` contains `export async function runAgentLoop` and `export interface AgentState` is in `types.ts`.
  - [ ] `provenance.json` records version `1.10.0`, license `MIT`, repository `git+https://github.com/earendil-works/pi.git`, packages `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent` (each version `1.10.0`, matching directory), `sourceMapOrigin: "npm package dist/*.js.map sourcesContent"`, `extractedAt: "2026-12-20"`, and a `files` manifest of all 13 snapshot entries (path, package, sourceMap, lineCount).
  - [ ] No extraction script, source edit, or local-install path is added to the repo.
- **Verify:** `npm run typecheck && wc -l src/snapshot/pi-1.10.0/pi-agent-core/package.json src/snapshot/pi-1.10.0/pi-agent-core/src/agent.ts src/snapshot/pi-1.10.0/pi-agent-core/src/agent-loop.ts src/snapshot/pi-1.10.0/pi-agent-core/src/types.ts` -> exit 0; line counts 50, 623, 952, 551.

**Manifest targets for all 13 files** (paths are relative to `src/snapshot/pi-1.10.0/`; source maps relative to the package root):

| Snapshot file | Source map | Lines |
|---|---|---:|
| `pi-agent-core/package.json` | — | 50 |
| `pi-coding-agent/package.json` | — | 98 |
| `pi-agent-core/src/agent.ts` | `pi-agent-core/dist/agent.js.map` | 623 |
| `pi-agent-core/src/agent-loop.ts` | `pi-agent-core/dist/agent-loop.js.map` | 952 |
| `pi-agent-core/src/types.ts` | `pi-agent-core/dist/types.js.map` | 551 |
| `pi-ai/src/utils/transcript.ts` | `pi-ai/dist/utils/transcript.js.map` | 263 |
| `pi-coding-agent/src/core/agent-session.ts` | `pi-coding-agent/dist/core/agent-session.js.map` | 4640 |
| `pi-coding-agent/src/core/extensions/types.ts` | `pi-coding-agent/dist/core/extensions/types.js.map` | 2364 |
| `pi-coding-agent/src/core/messages.ts` | `pi-coding-agent/dist/core/messages.js.map` | 205 |
| `pi-coding-agent/src/core/skills.ts` | `pi-coding-agent/dist/core/skills.js.map` | 511 |
| `pi-coding-agent/src/core/system-prompt.ts` | `pi-coding-agent/dist/core/system-prompt.js.map` | 249 |
| `pi-coding-agent/src/core/tools/bash.ts` | `pi-coding-agent/dist/core/tools/bash.js.map` | 503 |
| `pi-coding-agent/src/core/tools/read.ts` | `pi-coding-agent/dist/core/tools/read.js.map` | 363 |

### Task 4 — Commit prompt and context snapshot files

- **Scope:** M — 4 files
- **Depends on:** Task 3
- **Read first:** spec `Verified facts`; extraction instructions in Task 3; source maps `pi-ai/dist/utils/transcript.js.map` and `pi-coding-agent/dist/core/{system-prompt,skills,messages}.js.map`.
- **Files:** `src/snapshot/pi-1.10.0/pi-ai/src/utils/transcript.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/system-prompt.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/skills.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/messages.ts`
- **Acceptance criteria:**
  - [ ] Files copy verbatim from their `sourcesContent` and have line counts: `transcript.ts` 263, `system-prompt.ts` 249, `skills.ts` 511, `messages.ts` 205.
  - [ ] `skills.ts` contains `export function formatSkillsForPrompt`; `system-prompt.ts` contains `export function buildSystemPromptSections`; `messages.ts` contains `export function convertToLlm`; `transcript.ts` contains `export function normalizeContext`.
  - [ ] No other files change.
- **Verify:** `wc -l src/snapshot/pi-1.10.0/pi-ai/src/utils/transcript.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/system-prompt.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/skills.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/messages.ts` -> line counts 263, 249, 511, 205.

### Task 5 — Commit session, tool, and extension snapshot files

- **Scope:** M — 5 files
- **Depends on:** Task 4
- **Read first:** spec `Verified facts`; extraction instructions in Task 3; source maps `pi-coding-agent/dist/core/{agent-session,extensions/types}.js.map` and `pi-coding-agent/dist/core/tools/{bash,read}.js.map`; copy `pi-coding-agent/package.json` verbatim.
- **Files:** `src/snapshot/pi-1.10.0/pi-coding-agent/package.json`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/agent-session.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/extensions/types.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/tools/bash.ts`, `src/snapshot/pi-1.10.0/pi-coding-agent/src/core/tools/read.ts`
- **Acceptance criteria:**
  - [ ] Files copy verbatim and have line counts: `package.json` 98, `agent-session.ts` 4640, `extensions/types.ts` 2364, `bash.ts` 503, `read.ts` 363.
  - [ ] `bash.ts` contains `const bashSchema = Type.Object`; `read.ts` contains `const readSchema = Type.Object`; `extensions/types.ts` contains `on(event: "tool_call"`; `package.json` contains `"version": "1.10.0"`.
  - [ ] All 13 files listed in the Task 3 manifest now exist; no other files change.
- **Verify:** `wc -l src/snapshot/pi-1.10.0/pi-coding-agent/package.json src/snapshot/pi-1.10.0/pi-coding-agent/src/core/agent-session.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/extensions/types.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/tools/bash.ts src/snapshot/pi-1.10.0/pi-coding-agent/src/core/tools/read.ts` -> line counts 98, 4640, 2364, 503, 363.

### Task 6 — Add snapshot loader, world model, and integrity tests

- **Scope:** M — 3 files
- **Depends on:** Tasks 3–5
- **Read first:** spec `Project Structure`, `Code Style`, `Testing Strategy` (item 1), and `Verified facts`; all committed snapshot files; `provenance.json`.
- **Files:** `src/snapshot/snapshot.ts`, `src/data/world.ts`, `src/test/snapshot.test.ts`
- **Acceptance criteria:**
  - [ ] `snapshot.ts` raw-imports all 13 snapshot files (`.ts?raw` and `.json?raw`), exports `SNAPSHOT_FILES`, `SnapshotFile`, `getSnapshotLines`, `getLineCount`, and `getExcerpt(file, start, end)` (1-based inclusive; normalized so trailing newline does not add a phantom line; invalid ranges throw a clear RangeError); no path references the local pi install.
  - [ ] `world.ts` exports `DeskObjectId`, `SourceRef`, `DeskObject`, `CHECKPOINTS`, and `WORLD_OBJECTS` in canonical order with these exact ids/labels/source refs:

    | id | label | source refs (package-relative) |
    |---|---|---|
    | `case-wall` | Case wall | `pi-agent-core/src/agent-loop.ts:267-286`; `pi-agent-core/src/types.ts:514-520` |
    | `printer` | Printer bench | `pi-agent-core/src/agent-loop.ts:389-417`; `pi-ai/src/utils/transcript.ts:10-34`; `pi-coding-agent/src/core/system-prompt.ts:146-213`; `pi-coding-agent/src/core/skills.ts:364-393` |
    | `rep-booth` | Sealed rep booth | `pi-agent-core/src/types.ts:17-25`; `pi-agent-core/src/agent-loop.ts:389-417` |
    | `records` | Records | `pi-coding-agent/src/core/tools/read.ts:14-18`; `pi-coding-agent/src/core/tools/read.ts:229-249` |
    | `workshop` | Workshop | `pi-coding-agent/src/core/tools/bash.ts:40-45`; `pi-coding-agent/src/core/tools/bash.ts:283-310`; `pi-coding-agent/src/core/tools/bash.ts:478-496` |
    | `checkpoints` | Extension checkpoints | `pi-coding-agent/src/core/extensions/types.ts:981-1006`; `:1242-1252`; `:1687-1713`; `:1726-1736` |
    | `pi-badge` | pi 1.10.0 | `pi-coding-agent/package.json:1-5`; `:89-94` |

    Each object also has a non-empty `role` sentence describing its help-desk meaning (per spec); `CHECKPOINTS` is the five labels `before_agent_start`, `tool_call`, `tool_result`, `turn_end`, `session_before_compact`.
  - [ ] `snapshot.test.ts` asserts manifest length 13, every manifest line count matches `getLineCount`, every `SourceRef` resolves with non-empty excerpt, `getExcerpt` rejects zero/out-of-range/reversed ranges, provenance has version `1.10.0` and MIT, and object labels/roles contain no placeholder copy.
- **Verify:** `npm run typecheck && npx vitest run src/test/snapshot.test.ts` -> exit 0; 1 test file passes.

### Task 7 — Add case fixtures, printout builder, and tests

- **Scope:** M — 3 files
- **Depends on:** Task 6
- **Read first:** spec `Objective`, `Success Criteria` 7–9, `Testing Strategy` 2; snapshot `pi-agent-core/src/types.ts:17-25`, `pi-agent-core/src/agent-loop.ts:267-286`, `pi-ai/src/utils/transcript.ts:10-34`, `pi-coding-agent/src/core/system-prompt.ts:170-180`, `pi-coding-agent/src/core/skills.ts:364-393`, `pi-coding-agent/src/core/tools/bash.ts:40-45`, `pi-coding-agent/src/core/tools/read.ts:14-18`.
- **Files:** `src/data/case.ts`, `src/data/printout.ts`, `src/test/printout.test.ts`
- **Acceptance criteria:**
  - [ ] `case.ts` exports the four thread messages — user note `"Please list the files in the case folder."`, assistant tool call `{ role: "assistant", content: [{ type: "toolCall", id: "call-bash-1", name: "bash", arguments: { command: "ls -1" } }], timestamp: 2 }`, tool result `{ role: "toolResult", toolCallId: "call-bash-1", toolName: "bash", content: [{ type: "text", text: WORKSHOP_OUTPUT }], isError: false, timestamp: 3 }`, and final reply `"The folder contains README.md, notes/, and ticket-1042.md."` — plus `WORKSPACE_FILES` (`README.md`, `notes/`, `ticket-1042.md`), `WORKSHOP_OUTPUT` (three newline-joined entries), `runWorkshopFixture(command)` (returns the output only for `ls -1`, otherwise throws `Unsupported scripted command: <command>`), `POLICY_HEADER` (pi preamble + read/bash lines + working directory), `READ_FORM`, `BASH_FORM`, `TOOL_FORMS = [READ_FORM, BASH_FORM]` (schemas matching snapshot parameter names), and `KB_INDEX = ["collect-seed", "encode-guardrails"]` (titles only).
  - [ ] `printout.ts` exports `Printout`, `ModelRequest`, `buildPrintout(thread) = { policyHeader: POLICY_HEADER, activeThread: cloned thread, requestForms: cloned TOOL_FORMS, kbIndex: [...KB_INDEX] }`, and `buildModelRequest(printout, repId) = { repId, readsOnly: "printout", messages: [systemMessage, ...cloned printout.activeThread] }` where `systemMessage = { role: "system", content: policyHeader + "\n\nKnowledge base: " + kbIndex.join(", "), toolsAdded: cloned requestForms }`.
  - [ ] `printout.test.ts` proves printout #1 (thread `[USER_NOTE]`) has no bash result, printout #2 (thread `[USER_NOTE, TOOL_CALL_NOTE, TOOL_RESULT_NOTE]`) includes the tool call and result in order, caller mutations do not leak into builder outputs, KB index contains only two titles, and the model request's system message contains policy/KB plus `toolsAdded` forms while remaining messages equal the active thread; fixture rejects any command except `ls -1`.
- **Verify:** `npm run typecheck && npx vitest run src/test/printout.test.ts` -> exit 0; 1 test file passes.

### Task 8 — Add scripted replay reducer and tests

- **Scope:** S — 2 files
- **Depends on:** Task 7
- **Read first:** spec `Objective`, `Success Criteria` 6–9, `Testing Strategy` 3; Task 7 files `src/data/case.ts`, `src/data/printout.ts`; snapshot `pi-agent-core/src/agent-loop.ts:289-326`.
- **Files:** `src/data/replay.ts`, `src/test/replay.test.ts`
- **Acceptance criteria:**
  - [ ] `replay.ts` exports `ReplayPhase` (the seven phases in Decision 3), `ReplayState` (`phase`, `step` 0–6, `thread`, `packet: { number: 1 | 2; printout: Printout } | null`, `rep: { id: "Rep #1" | "Rep #2"; packetNumber: 1 | 2 } | null`, `workshop: { command: "ls -1"; status: "idle" | "requested" | "done"; output: string | null }`), `createReplayState()`, `advanceReplay(state)`, and `isReplayComplete(state)`; `advanceReplay` is pure and returns the same state at step 6.
  - [ ] Transitions are exact: 0 idle (`thread=[user]`, no packet/rep, workshop idle) → 1 `turn1-print` (packet #1 from `[user]`, Rep #1) → 2 `turn1-request` (append tool call, workshop `requested`, Rep #1 still present) → 3 `turn1-result` (run Workshop fixture, append result, workshop `done`, rep null) → 4 `turn2-reprint` (packet #2 from three notes, Rep #2) → 5 `turn2-reply` (append final reply, Rep #2 stays) → 6 `idle-complete` (rep null, packet #2 stays, workshop done).
  - [ ] `replay.test.ts` walks all states, verifies distinct Rep #1/#2 labels and packet numbers, verifies booth is empty at steps 0/3/6, asserts packet #1 lacks the result and packet #2 includes it at step 4, asserts `buildModelRequest(packet #2, "Rep #2")` includes the bash result, asserts final reply names all three entries, and asserts no third packet exists after step 5+.
- **Verify:** `npm run typecheck && npx vitest run src/test/replay.test.ts` -> exit 0; 1 test file passes.

### Task 9 — Add object list and x-ray panel with markup tests

- **Scope:** M — 3 files
- **Depends on:** Task 6 (`WORLD_OBJECTS`, snapshot loader)
- **Read first:** spec `Project Structure`, `Testing Strategy` 4, `Success Criteria` 3–4 and 10; `src/snapshot/snapshot.ts`, `src/data/world.ts`.
- **Files:** `src/ui/ObjectList.tsx`, `src/ui/XRayPanel.tsx`, `src/test/markup.test.ts`
- **Acceptance criteria:**
  - [ ] `ObjectList` props `{ objects: readonly DeskObject[]; selectedId: DeskObjectId | null; onSelect: (id: DeskObjectId) => void }` renders `<nav aria-label="Desk map">`, heading `Desk map`, and one `<button type="button" aria-pressed={selectedId === object.id}>` per object in canonical order with its label.
  - [ ] `XRayPanel` props `{ object: DeskObject; data: unknown; onClose: () => void }` renders an aside labeled `${object.label} x-ray`, heading with the label, a `Close` button calling `onClose`, the help-desk role text, for each source a meta line `file:start-end` with numbered plain-text excerpt from `getExcerpt`, and a `data-testid="xray-data"` `<pre>` containing `JSON.stringify(data, null, 2)`.
  - [ ] `markup.test.ts` proves the list has seven buttons/order, each x-ray renders at least one `path:start-end` meta line, an excerpt from committed snapshot source, and formatted JSON data, and no rendered output contains `coming soon`, `lorem`, or `placeholder`.
- **Verify:** `npx vitest run src/test/markup.test.ts` -> exit 0; 1 test file passes.

### Task 10 — Add the 3D help-desk scene

- **Scope:** S — 1 file
- **Depends on:** Task 6 (`WORLD_OBJECTS`) and Task 8 (`ReplayState`)
- **Read first:** spec `Objective`, `Project Structure`, `Boundaries`, `Success Criteria` 2, 6–10; `src/data/world.ts`, `src/data/replay.ts`.
- **Files:** `src/scene/HelpDeskScene.tsx`
- **Acceptance criteria:**
  - [ ] Exports `HelpDeskScene` with props `{ state: ReplayState; selectedId: DeskObjectId | null; onSelect: (id: DeskObjectId) => void }`, rendering a `<Canvas>` with camera/lights/floor, in-code low-poly primitives, and all seven objects in distinct positions: case wall, printer bench, sealed rep booth, Records window, Workshop window, extension checkpoint area, and pi badge; no external models, textures, or fonts.
  - [ ] Every object group has a pointer click handler calling `onSelect(id)` with event propagation stopped, a visible DOM label via drei `<Html>` with pointer events disabled, and a visible selected highlight; visible labels include all seven object labels and all five checkpoint names.
  - [ ] State-driven visuals: printer paper is visible only when `state.packet` exists (label/paper indicates `Packet #1` or `#2`); booth occupant is visible only when `state.rep` exists with its `Rep #1`/`Rep #2` label; Workshop displays its `ls -1` output when status is `done`; Records is visibly idle with the read form; no continuous camera motion and no auto-replay.
- **Verify:** `npm run typecheck` -> exit 0 (scene rendering is manually checked after Task 12).

### Task 11 — Add replay controls, provenance badge, and object data mapping

- **Scope:** M — 4 files
- **Depends on:** Task 6 (provenance, world), Task 8 (replay state), Task 7 (forms/case)
- **Read first:** spec `Success Criteria` 4, 6, 8–10; `src/data/replay.ts`, `src/data/case.ts`, `src/data/world.ts`, `src/snapshot/provenance.json`.
- **Files:** `src/ui/ReplayControls.tsx`, `src/ui/ProvenanceBadge.tsx`, `src/data/objectData.ts`, `src/test/controls.test.ts`
- **Acceptance criteria:**
  - [ ] `ReplayControls` props `{ running: boolean; complete: boolean; onRun: () => void; onReset: () => void }` renders `<button type="button">Run replay</button>` (disabled only while running) and `<button type="button">Reset</button>`; `ProvenanceBadge` renders `pi 1.10.0` plus `MIT` and the extracted date from `provenance.json`.
  - [ ] `objectData.ts` exports `getObjectData(state, id)` returning JSON-serializable data: case-wall `{ thread }`; printer `{ packetNumber, printout }`; rep-booth `{ rep, modelRequest }` (request computed from current packet and rep, null when no rep/packet); records `{ tool: "read", status: "idle", form: READ_FORM }`; workshop `{ command, status, output }`; checkpoints `{ wired: false, sockets: CHECKPOINTS }`; pi-badge the provenance object.
  - [ ] `controls.test.ts` renders both controls badge states, asserts Run is disabled while `running` and Reset label, exercises `getObjectData` for all seven ids at steps 0, 2, 4, 6, and asserts the step-4 rep-booth model request contains the bash result while the step-2 request does not.
- **Verify:** `npx vitest run src/test/controls.test.ts` -> exit 0; 1 test file passes.

### Task 12 — Wire the app, controls, x-ray, and layout

- **Scope:** M — 3 files
- **Depends on:** Tasks 9–11
- **Read first:** spec `Objective`, `Success Criteria` 1–10; `src/data/objectData.ts`, `src/ui/ObjectList.tsx`, `src/ui/XRayPanel.tsx`, `src/ui/ReplayControls.tsx`, `src/ui/ProvenanceBadge.tsx`, `src/scene/HelpDeskScene.tsx`, `src/data/replay.ts`, `src/test/smoke.test.ts`.
- **Files:** `src/App.tsx`, `src/styles.css`, `src/test/smoke.test.ts`
- **Acceptance criteria:**
  - [ ] `App` owns `selectedId`, `replay` (from `createReplayState()`), and `running`; renders header with `<h1>Pi Harness Dissection</h1>` + `ProvenanceBadge`, `HelpDeskScene`, always-visible `ObjectList` (canonical order, selecting sets `selectedId` and opens `XRayPanel` with `getObjectData(replay, selectedId)`), `ReplayControls`, and an `aria-live="polite"` status line with phase-specific text (including idle-with-empty-booth, rep requests, workshop result, packet #2, final reply, replay complete).
  - [ ] Pressing Run starts a single 1100 ms `setTimeout` chain advancing one state at a time until `isReplayComplete` (then clears `running`); Reset cancels the timer and returns to step 0; Run is the only action that starts replay; Escape and the x-ray Close button clear `selectedId`; the x-ray data updates live as replay advances.
  - [ ] `styles.css` lays out the full-viewport scene with readable overlay panels for the desk map, x-ray, controls, and badge, with focus-visible outlines and no external assets; `smoke.test.ts` mocks `HelpDeskScene` with `vi.mock` and asserts the rendered App contains the heading, `pi 1.10.0`, `Desk map`, seven object buttons, `Run replay`, `Reset`, and no placeholder copy.
- **Verify:** `npm run build && npm test` -> exit 0; `dist/index.html` exists; all 6 test files pass; manual preview shows the diorama, all seven list buttons, x-ray open/close, and Run/Reset replay.

### Task 13 — Add reprint/rep animations and reduced-motion polish

- **Scope:** S — 2 files
- **Depends on:** Task 12
- **Read first:** spec `Objective`, `Boundaries`, `Success Criteria` 5–8 and 12, `Testing Strategy`; `src/scene/HelpDeskScene.tsx`, `src/styles.css`, `src/App.tsx`.
- **Files:** `src/scene/HelpDeskScene.tsx`, `src/styles.css`
- **Acceptance criteria:**
  - [ ] When `state.packet` first appears or its packet number changes, the printer shows a short one-shot paper reprint motion; when a rep appears/changes in the booth, the new rep token/label appears with a short transition (no continuous animation, no camera movement, no idle loop).
  - [ ] The scene detects `prefers-reduced-motion: reduce` via `window.matchMedia` in the component's hook/effect and sets reprint/rep visuals immediately with no tween; CSS transitions/animations are also disabled under that media query.
  - [ ] Both printouts (packet #1 then #2) trigger the reprint, Rep #2 is visibly a new rep after the second print, and the final idle state leaves the booth empty with no running animation.
- **Verify:** `npm run build && npm test` -> exit 0; manual preview with reduced motion off/on confirms both reprints, Rep #1→#2 change, empty idle booth, and instant reduced-motion transitions.

## Checkpoint — after Tasks 1–2

- [ ] `npm run build` exits 0, `dist/index.html` exists, and `npm test` passes with `src/test/smoke.test.ts`.
- [ ] Only root scaffold files and `src/` app-shell files exist; docs were not changed. Continue to snapshot tasks only after both hold.

## Checkpoint — after Tasks 3–5

- [ ] All 13 snapshot files and `provenance.json` exist; line counts match the Task 3 manifest; `npm run typecheck` passes.
- [ ] The snapshot directory is excluded from TypeScript compilation, no extraction script is in the repo, and the app does not reference the local install path. Continue to Task 6 only after both hold.

## Checkpoint — after Tasks 6–8

- [ ] `npx vitest run src/test/snapshot.test.ts src/test/printout.test.ts src/test/replay.test.ts` passes (3 files).
- [ ] `npm run typecheck` passes; snapshot source refs resolve and replay's seven states match Decision 3. Continue to UI tasks only after both hold.

## Checkpoint — after Tasks 9–11

- [ ] `npx vitest run src/test/markup.test.ts src/test/controls.test.ts` passes (2 files).
- [ ] `npm run build` passes with the UI components and scene compiling; object order, source excerpts, and replay data mapping are covered by tests. Continue to Task 12 only after both hold.

## Checkpoint — after Tasks 12–13

- [ ] `npm run typecheck` and `npm test` pass; `npm run build` produces static `dist/` and all 6 test files pass.
- [ ] Manual preview against the spec `Success Criteria` passes every check below; if any manual item fails, fix it in the owning task before declaring the slice complete.

## Acceptance checks

1. `npm install` -> exit 0; `package-lock.json` is present and pins the spec stack.
2. `npm run typecheck` -> exit 0 with no diagnostics.
3. `npm test` -> `Test Files 6 passed (6)`: `snapshot.test.ts`, `printout.test.ts`, `replay.test.ts`, `markup.test.ts`, `controls.test.ts`, `smoke.test.ts`.
4. `npm run build` -> exit 0; `test -f dist/index.html` exits 0; no backend process is needed.
5. `npm run preview` -> open the printed URL; verify:
   - At rest the case wall shows the single user note, the rep booth is empty, no active printout is on the printer, and the page shows `pi 1.10.0` plus MIT/2026-12-20 provenance.
   - Each of the seven scene objects is clickable with the pointer and each of the seven `Desk map` buttons selects via Tab + Enter/Space; the x-ray opens, shows `path:start-end`, a committed pi excerpt, help-desk role, and live JSON data; Close and Escape close it; selection is visibly highlighted.
   - Pressing `Run replay` advances through: packet #1 → Rep #1 files `bash` `ls -1` → Workshop shows `README.md`, `notes/`, `ticket-1042.md` and the result is pinned → packet #2 includes the assistant tool call and bash result → Rep #2 replies naming the three entries → booth empty / desk idle; no third packet appears; Reset returns to the initial idle state.
   - The extension checkpoint sockets show all five labels and are marked inert/not wired; no `coming soon`, `lorem`, or `placeholder` text is visible.
   - With reduced motion enabled in the browser/OS, the reprint and rep appearance are instant and no continuous or camera motion occurs; with reduced motion off, both printouts visibly animate and Rep #2 is distinct from Rep #1.
