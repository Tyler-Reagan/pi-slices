# Gaps: what the tracer captures and the page shows, versus what pi does

**Status:** the tracer subscribes to all 19 pi events in `catalog/events.json` plus a `loadout` record (which tools and commands come from pi and which from an extension). It runs twice — first and last in load order — so any difference between the two records is drawn as a separate purple extension layer, and an extension's work is never shown as pi's (see `../case-ponytail`). Streaming updates are counted (as `streamedUpdates` on `message_end`), not logged row by row.

The page now shows `stopReason`, tokens and cost, the system prompt split into `sections`, the full tool schemas, the request settings, the message roles `context` saw next to the ones the provider got, the context → wire payload conversion, and a per-turn loop narration marked *derived*. `labs/answer-keys.test.mjs` asserts these facts against the committed traces.

What remains invisible:

## 1. Loop decisions are not logged

`hasMoreToolCalls`, the follow-up check, and `finishTurn` have no events. The page narrates each `turn_end` decision (`stopReason`, tool results, `continue`) and marks `hasMoreToolCalls` as derived — read off the tool results and `continue`, not logged. The answer key cites pi source (`agent-loop.ts:281,271,311,329`) for what the trace only infers.

## 2. 22 of 41 events are not captured

pi 1.10.0 declares 41 extension events; the tracer records 19. Of the 22 not captured, 6 fired in this run:

| Fired, not captured | Count | Notes |
|---|---|---|
| `message_start` | 5 | Marks each message boundary. |
| `message_update` | 79 | Streaming deltas; counted, not logged. |
| `provider_stream_event` | 79 | Transport-level streaming; not captured at all. |
| `before_provider_headers` | 2 | The HTTP request headers around the payload. |
| `after_provider_response` | 2 | The HTTP response (status, headers). |
| `tool_execution_update` | 2 | Mid-tool progress; `tool_execution_start`/`_end` are captured, the update is not. |

`resources_discover` is now captured by the tracer and shown in the `02-discovery` lab; the committed `01-the-loop` trace predates that subscription. The other 15 never fired in this run: `project_trust`, `session_before_switch`, `session_before_fork`, `session_before_compact`, `session_before_tree`, `session_compact`, `session_compact_failed`, `session_tree`, `model_select`, `thinking_level_select`, `user_bash`, `ui_prompt_start`, `ui_prompt_end`, `cache_warming_decision`, `mcp_servers_change`, `session_info_changed`. They belong to later chapters (session tree, compaction) or sit outside this guide's scope.

## 3. Below the hook layer

The first/last layer shows hook-level differences only. Effects that bypass pi's hooks — transport-layer compression, state an extension keeps to itself, observe-only handlers — are invisible.

## 4. Session file and entries

`--no-session` means no session file is written, and the tracer does not record session entries. They appear only inside `agent_before_settle` and `turn_end` fields the tracer does not capture (`entries`). Needed for the session tree chapter.

## 5. Provider formats beyond chat-completions

Two wire formats are now recorded: DeepSeek chat-completions (`01-the-loop`, `case-ponytail`, `02-discovery`) and Anthropic messages (`03-anthropic-wire`, `opencode-go/claude-haiku-5-5`). The Anthropic lab shows the top-level `system` field, `tool_use`/`tool_result` content blocks, and `input_schema` tools; provider-specific empty `system` entries in `messages` are shown as metadata. Responses-style and Google payloads, and other provider-specific variants, are still untested. Offline replay replays each recorded payload verbatim, so it does not recompute provider conversion.

## 6. Drift

The `agent-loop.ts` line citations in the lab answer key are not drift-tested; they are verified against the committed pi 1.10.0 snapshot but not re-checked automatically when pi moves.

## 7. Replay re-emits recorded provider payloads

`replay.json` stores each turn's provider request and assistant message from a live trace. Offline replay re-emits them verbatim while still running the real pi loop and tools. So an extension edit to the tool output or `tool_result` hook appears in the new `tool_result`/`context` events, but an edit to the tool schema, prompt, or other provider-visible content does **not** appear in the replayed provider request, and the assistant reply stays the recorded one. Prompt/schema edits need `--live`, then `extract-replay.mjs` to refresh the fixture. Lab 04's exercises walk through this.

## 8. Live reruns are new samples

A `--live` run calls the model afresh and records whatever it returns. Prose and tool choice can vary — for example, lab 04's model could call `bash` instead of `count_words` — so the committed trace, replay fixture, and answer-key assertions may need updating after a live rerun. The committed traces are snapshots, not live reproducibility guarantees. Default offline replay stays deterministic because it reuses the committed fixture.
