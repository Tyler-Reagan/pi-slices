Consumer: /plan or a builder. Delete when this slice ships and is logged, or the idea closes.

# Spec: Extension-authoring exercise — V1

## Objective
Give novice extension developers a small, readable extension they can edit and trace end to end. A committed lab (`04-extension-authoring`) loads a ~40-line extension that registers a tool (`count_words`), registers a command (`/count`), and hooks `tool_result` to append a tag. The committed trace shows the extension in the loadout, the tool schema and tool call in the wire payload, the first/last layer pair on `tool_result`, the tagged result in the transcript, and the second provider request carrying that tagged result. The lab README walks through the code and gives safe edit-and-rerun exercises.

## One-slice boundary
- **In scope:**
  - New committed extension `labs/04-extension-authoring/extension.ts` (~40 lines): tool `count_words` (`defineTool` with Type.String `text` param, returns word count + details), command `count` (notify word count), and `pi.on("tool_result")` hook appending a tagged text block to `count_words` results.
  - New manifest entry `04-extension-authoring`: same fixture as lab 01 (`cwd: "01-the-loop/fixture"`), prompt asking the model to call `count_words` on a short sentence, `tools: "bash"`, `record.extensions: ["04-extension-authoring/extension.ts"]`, live-recorded `trace.jsonl`, `trace.html`, generated `replay.json`, lab README, explorer tab in `labs/index.html`.
  - Answer-key tests for lab 04: loadout tool/command facts, extension source attribution, wire tool schema/call, first/last `tool_result` pair (hook mutation), canonical toolResult/toolCall messages, second request carries tagged result, stop reasons; presence-based, no prose assertions.
  - README and GAPS docs updated: root README lists lab 04 and the authoring exercise; `labs/01-the-loop/GAPS.md` notes replay-fixture limitation relevant to editing a prompt/tool schema (replay re-emits recorded payload; use `--live` to see prompt/schema changes on the wire).
- **Out of scope:** changing replay to recompute provider payload conversion; new recorder flags/commands; UI/TUI overlays or snapshots; custom provider extension authoring; packaging/installing extensions; modifying existing labs' traces/fixtures/READMEs; build/config tooling.

## Codebase facts
- Extension API (verified from `/Users/tylerreagan/.pi-bolt/pi-bolt-darwin-arm64/examples/extensions/hello.ts`, `plan-mode/index.ts`, `docs/extensions.md`):
  - `import { Type } from "@earendil-works/pi-ai"; import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";`
  - `defineTool({ name, label, description, parameters: Type.Object({ text: Type.String(...) }), async execute(_toolCallId, params) { return { content: [{ type: "text", text }], details: {...} }; } })`
  - `pi.registerTool(tool)`, `pi.registerCommand(name, { description, handler: async (args, ctx) => ctx.ui.notify(msg, "info") })`, `pi.on("tool_result", async (event) => event.toolName === "count_words" ? { content: [...event.content, { type: "text", text: "..." }] } : undefined)`.
  - Pi loads extension files passed via `-e`; tracer runs as `-e first.ts`, extension files, `-e last.ts`, so each event with both phases yields first (pre-extension) and last (post-extension) records paired in the trace.
  - Extension tools appear in `meta.loadout.tools` with `{name, source, path}`; commands in `meta.loadout.commands`; built-in tool source is `"builtin"`, extension commands/tools source is `"extension"` (verified in `labs/answer-keys.test.mjs` for case-ponytail).
- `tracer/record.mjs`: scenario `record.extensions` resolves relative to the manifest directory (`labs/`); `buildCommand` adds `--tools <tools>` then `-e first.ts`, extension paths, `-e last.ts`, then `-p prompt`. Slice 09 adds replay `-e replay.ts`/`--offline`/`--model` and `--live`; after merge, scenario record without `--live` uses `record.replay` fixture, while live recording is `--live`.
- `labs/scenarios.json` has `01-the-loop`, `case-ponytail`, `02-discovery` (and slice 10 `03-anthropic-wire` expected); `01-the-loop/fixture` exists; default provider `deepseek/deepseek-flash` in `~/.pi/agent/settings.json`; recording uses default `pi` command.
- `labs/answer-keys.test.mjs` loads traces via `parseTrace`, helpers `effective`, `pairs`, `assertLoopShape`; case-ponytail asserts extension loadout commands source `extension`, hook/system prompt layer differences; use its style.
- `render/trace-to-html.mjs` renders loadout commands/tools, extension-layer `first` vs `last` comparisons via event `compare` fields (catalog `tool_result` compare `["content", "isError"]`), and explorer tabs from `labs/scenarios.json`; no renderer changes expected unless live trace exposes an issue.
- Replay fidelity limit: replay `streamSimple` emits recorded payload and recorded assistant message; live tool execution still runs for recorded tool calls, but changing system prompt/tool schema in an extension under replay will NOT change the recorded `before_provider_request` payload. Exercises that change prompts/schemas must use `--live`; exercises that only change locally executed tool logic can use replay but trace will mix changed tool events with recorded wire payload.

## Settled choices
| # | Question | Choice | Why |
| --- | --- | --- | --- |
| 1 | Lab id/name | `04-extension-authoring`, "Authoring: a tiny extension" | Clear teaching slot after provider lab |
| 2 | Extension surface | Tool `count_words` + command `/count` + `tool_result` hook adding a tag to `count_words` results | Three core extension APIs in ~40 lines; hook gives visible first/last layer pair |
| 3 | Fixture/prompt | Reuse `01-the-loop/fixture`; prompt explicitly requires `count_words` on "pi extensions are small programs."; tools `bash` | Keeps setup small and makes tool call deterministic |
| 4 | Live recording | Record once live with default `deepseek/deepseek-flash`; committed trace must show one `count_words` call, its tagged result, and final stop | Real harness behavior; no fake provider |
| 5 | Replay | Generate `replay.json` with `extract-replay.mjs`; scenario defaults to offline replay; README warns replay payloads are recorded and not recomputed | Consistency with prior labs and honest limits |
| 6 | Exercises | README walkthrough + 3 safe edits: (a) change tool execute output/tag, replay diff shows tool-side changes vs recorded wire; (b) change tool description or add `before_agent_start` prompt line and run `--live` to see loadout/wire change; (c) add/rename command and inspect loadout; includes restore command and cost note for `--live` | Teaches edit→replay→diff loop and when live is required |
| 7 | Answer-key assertions | Presence-based facts in choice 6 above + loadout `/count` `source: extension`, `count_words` tool `source: extension`, wire second request includes tag, first/last `tool_result` content differs, canonical assistant `toolCall` `count_words` stop `toolUse`, final stop `stop`; no model prose | Verifies all extension mechanisms without fragile text equality |
| 8 | GAPS update | Add replay limitation note tied to editing extensions (recorded payloads/assistant messages; live needed for prompt/schema edits); update coverage counts if events fired differ | Prevents misleading exercise expectations |

## Success criteria
1. `labs/04-extension-authoring/extension.ts` exists and works when loaded with `pi -e`; records one live trace using the default deepseek model with at least one `count_words` tool call; committed `trace.jsonl`, `trace.html`, `replay.json`, README; manifest entry; explorer tab in `labs/index.html`.
2. Trace facts: loadout includes `count_words` tool and `/count` command sourced from extension; wire request tool schema includes `count_words`; canonical assistant message calls `count_words` (`stopReason: "toolUse"`); `tool_result` first and last records show the hook's tagged content; effective `toolResult` message and second provider request carry the tag; final assistant stops with `stop`.
3. Offline replay: `node tracer/record.mjs --scenario 04-extension-authoring` succeeds without network using `replay.json`; `node tracer/diff.mjs` against saved committed trace reports match; committed trace/html/index restored byte-identical.
4. Answer-key tests for lab 04 pass, existing lab tests pass, renderer tests pass; `node --test render/render.test.mjs tracer/tracer.test.mjs labs/answer-keys.test.mjs`.
5. README explains extension code, trace layers, exercises, live vs replay behavior, restore command; root README lists lab 04; GAPS notes replay limitation; existing lab traces unchanged.
6. Commit created with slice files; report sha, files, tests, trace facts, residual risks.

## Risks
- **Medium — model ignores tool prompt:** deepseek might use bash instead of `count_words`; prompt says "Call the count_words tool (not bash) ..."; if it still doesn't, retry once with clearer prompt; if no count_words call, stop and report blocker rather than adjusting assertions to a non-authoring trace.
- **Medium — extension import resolution:** arbitrary `labs/` extension importing `@earendil-works/pi-ai` / `@earendil-works/pi-coding-agent` must resolve under pi's loader. If it fails, inspect installed package resolution and use the same import style as working examples/extensions; do not bundle a build step. If unresolvable, report blocker.
- **Medium — hook tool_result semantics:** verify returned `{ content: [...event.content, tag] }` yields a last phase differing from first and is carried into the canonical toolResult and second request; if pi expects a different content shape or hook doesn't run for extension tools, inspect docs/trace and adjust extension minimally while keeping hook demo.
- **Low — active tools:** `--tools bash` may or may not include extension-registered tool in activeTools; record and assert actual activeTools/schema facts from trace; adjust prompt/manifest if count_words absent from wire.
- **Low — replay mismatch in exercises:** modifying extension under replay mixes new tool results with recorded payload; README explicitly teaches this and directs prompt/schema edits to `--live`; answer-key tests run against committed trace only.
- **Low — cost:** one short live recording (2 model requests) on default deepseek; exercises with `--live` left optional and noted.
