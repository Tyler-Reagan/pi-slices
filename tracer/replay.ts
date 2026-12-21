// Deterministic offline replay provider.
//
// Loaded by record.mjs (see buildCommand) as the first extension after the
// tracer's "first" pass. Reads PI_REPLAY=<fixture.json>, then registers the
// fixture's provider with a streamSimple that replays recorded turns instead
// of calling a model, so `--scenario` runs are byte-deterministic and offline.
//
// The fixture is produced by tracer/extract-replay.mjs from a recorded v1
// trace: { provider, model, api, turns: [{ request, response }] }. `request` is
// the before_provider_request payload and `response` is the following assistant
// message_end, both deep-cloned at extract time.
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  createAssistantMessageEventStream,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from "@earendil-works/pi-ai/compat";

type ReplayTurn = { request: unknown; response: AssistantMessage };
type ReplayFixture = { provider: string; model: string; api: string; turns: ReplayTurn[] };

export default (pi: ExtensionAPI) => {
  const replayPath = process.env.PI_REPLAY;
  if (!replayPath) return;

  const fixture = JSON.parse(readFileSync(replayPath, "utf8")) as ReplayFixture;
  let cursor = 0;

  const streamSimple = (
    model: Model<any>,
    _context: TranscriptContext,
    options?: SimpleStreamOptions,
  ): AssistantMessageEventStream => {
    const stream = createAssistantMessageEventStream();
    const turn = fixture.turns[cursor++];
    if (!turn) {
      throw new Error(`replay fixture has ${fixture.turns.length} turns; requested turn ${cursor}`);
    }
    if (model.provider !== fixture.provider || model.id !== fixture.model || model.api !== fixture.api) {
      throw new Error(
        `replay fixture ${fixture.provider}/${fixture.model} (${fixture.api}) does not match ` +
          `requested model ${model.provider}/${model.id} (${model.api})`,
      );
    }

    void (async () => {
      // Clone so the agent loop can mutate (e.g. thinkingLevel) without touching the fixture.
      const output = JSON.parse(JSON.stringify(turn.response)) as AssistantMessage;
      try {
        // Fire before_provider_request with the recorded payload, then the response headers.
        await options?.onPayload?.(turn.request, model);
        await options?.onResponse?.({ status: 200, headers: {} }, model);

        stream.push({ type: "start", partial: output });
        output.content.forEach((block, contentIndex) => {
          if (block.type === "text") {
            stream.push({ type: "text_start", contentIndex, partial: output });
            stream.push({ type: "text_delta", contentIndex, delta: block.text, partial: output });
            stream.push({ type: "text_end", contentIndex, content: block.text, partial: output });
          } else if (block.type === "thinking") {
            stream.push({ type: "thinking_start", contentIndex, partial: output });
            stream.push({ type: "thinking_delta", contentIndex, delta: block.thinking, partial: output });
            stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial: output });
          } else if (block.type === "toolCall") {
            stream.push({ type: "toolcall_start", contentIndex, partial: output });
            stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(block.arguments), partial: output });
            stream.push({ type: "toolcall_end", contentIndex, toolCall: block, partial: output });
          }
        });

        if (output.stopReason === "error" || output.stopReason === "aborted") {
          stream.push({ type: "error", reason: output.stopReason, error: output });
        } else {
          stream.push({ type: "done", reason: output.stopReason ?? "stop", message: output });
        }
      } catch (err) {
        output.stopReason = "error";
        output.errorMessage = err instanceof Error ? err.message : String(err);
        stream.push({ type: "error", reason: "error", error: output });
      }
      stream.end();
    })();

    return stream;
  };

  pi.registerProvider(fixture.provider, {
    apiKey: "offline",
    api: fixture.api,
    streamSimple,
  });
};
