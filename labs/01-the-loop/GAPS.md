# Gaps: what the tracer captures and the page shows, versus what pi does

**Status:** the three suggested fixes at the bottom are done. The tracer now records 18 events plus a `loadout` record (which tools and commands come from pi and which from an extension). Streaming updates are counted rather than logged, and every line has a timestamp. The page shows `stopReason`, tokens and cost, the system prompt split into sections, the full tool schemas, the request settings, and the message roles `context` saw next to the ones the provider got.

The tracer also runs twice now, first and last in load order. Any difference between the two records is drawn as a separate purple extension layer, so an extension's work is never shown as pi's (see `../case-ponytail`).

Still open: everything in section 3 except the extension before/after, plus the 21 events that never fired in this run.

The comparison run listened to all 41 extension events pi 1.10.0 declares (`ExtensionAPI.on` in `extensions/types.ts`). It used the same prompt and the same flags as the lab.

## 1. Events: 11 of 41 captured

| Fired in this run, not captured | Count | Why it matters for teaching |
|---|---|---|
| `session_start`, `resources_discover`, `session_shutdown` | 1 each | The run has a start and an end around the loop. Skills and prompts are discovered at `resources_discover`. |
| `input` | 1 | The first point where an extension can intercept a prompt, before `before_agent_start`. |
| `message_start` | 5 | Marks the boundaries of each message. |
| `message_update`, `provider_stream_event` | 79 each | Shows streaming: the reply arrives in pieces. Too noisy to show row by row; one collapsed row per reply would do. |
| `context_with_system` | 2 | The last hook that can change messages. Unlike `context`, it sees the system message. |
| `before_provider_headers`, `after_provider_response` | 2 each | The HTTP request and response around the payload: status 200, headers. |
| `tool_execution_start` / `_update` / `_end` | 1 / 2 / 1 | The tool run itself. `tool_call` and `tool_result` are only the hooks that can change it. |
| `agent_before_settle` | 1 | The last point where an extension can make pi keep going. It carries the session entries. |

These did not fire because the run never reached them: `project_trust`, `session_before_*` (switch, fork, compact, tree), `session_compact*`, `session_tree`, `model_select`, `thinking_level_select`, `user_bash`, `ui_prompt_*`, `cache_warming_decision`, `mcp_servers_change`, `session_info_changed`. They belong to later chapters (session tree, compaction) or are outside this guide's scope.

## 2. Captured, but the page hides it

- **System prompt structure.** The system message has `sections` (`preamble, tools, rules, docs, model, cwd`) and a `toolsAdded` field. The page shows only the first 1200 characters of the text.
  - It also doesn't say that the payload's system message is exactly the `systemPrompt` from `before_agent_start`. The comparison run confirmed they match.
- **`context` never sees the system message.** It received `[user]`, then `[user, assistant, toolResult]`, while the payload has `system` first. Each request's conversion view now shows this: the system message appears only after `context`, in `context_with_system` and the wire payload.
- **Conversion to the provider's format.** Pi's `toolResult` message becomes `tool`, and the tool-call content becomes `tool_calls` (done by `convertToLlm` plus the provider adapter). Each request's conversion view now links the two forms (`toolResult → tool`, `toolCall → tool_calls[]`, `thinking → reasoning_content`).
- **Tool schemas.** The page shows tool names only. It hides the full description and parameter JSON, which is what the model actually reads.
- **Request settings.** `max_tokens`, `thinking`, `reasoning_effort`, and `stream` are in the payload but not shown.
- **Reply metadata.**
  - `stopReason` is not shown. It is `toolUse`, then `stop`, and it is the visible reason the loop continues or stops.
  - Tokens, cost, and cache reads are not shown. Turn 1 used 976 tokens, 768 of them read from cache.
  - Thinking content is not shown. The turn 2 reply had thinking.
- **`turn_end` payload.** `toolResults` and `turnIndex` are captured but not shown.
- **Timing.** Messages have timestamps, but the tracer does not stamp its own events. The page has no idea of latency, such as the time spent waiting on the model.

## 3. Not captured at all

- **The loop's decisions.** `hasMoreToolCalls`, the follow-up check, and `finishTurn` still have no events. The page now narrates each `turn_end` decision (`stopReason`, tool names, `outcome`) and marks `hasMoreToolCalls` as **derived** — it is read off the tool results and `continue`, not logged. The lab's answer key covers this.
- **Effects below the hook layer.** The page shows hook-level differences between first and last, but not effects that bypass pi's hooks, such as transport-layer compression.
- **The session file.** `--no-session` means no session file is written. Session entries appear only inside `agent_before_settle` and `turn_end` (`model_change`, `thinking_level_change`, 5 `message`s), and the tracer captures neither of those fields. This is needed for the session tree chapter.
- **Provider format.** Only DeepSeek's chat-completions format has been tested. Anthropic and Responses-style payloads put the system prompt and tool results in different places.

## Suggested next fixes, smallest first

1. Add `input`, `context_with_system`, `tool_execution_start`/`_end`, `agent_before_settle`, and `session_start`/`session_shutdown` to the tracer. Leave out the streaming events, or count them instead of logging each one.
2. On the page: show `stopReason`, tokens/cost, and the full system prompt split into `sections`. Put each `context` message list beside the payload's message list so the system message and role renaming are visible.
3. Add a timestamp to each trace line.
