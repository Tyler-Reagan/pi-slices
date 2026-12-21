// Shared tracer: logs pi's extension events and provider payloads to JSONL.
// Load it twice to separate vanilla pi from extensions (handlers run in extension load order):
//   pi -e tracer/first.ts [-e other extensions...] -e tracer/last.ts
// "first" sees each value as pi built it; "last" sees it after every other extension had its turn.
// Both only observe: returning undefined leaves every chained value unchanged.
import { appendFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const EVENTS = [
  "session_start", "input", "before_agent_start", "agent_start", "turn_start",
  "context", "context_with_system", "before_provider_request", "message_end",
  "tool_execution_start", "tool_call", "tool_result", "tool_execution_end",
  "turn_end", "agent_end", "agent_before_settle", "agent_settled", "session_shutdown",
] as const;

export function trace(pi: ExtensionAPI, phase: "first" | "last") {
  const out = process.env.PI_TRACE ?? "trace.jsonl";
  let seq = 0, streamed = 0;
  const log = (event: string, data: unknown) =>
    appendFileSync(out, JSON.stringify({ phase, seq: seq++, t: Date.now(), event, data }) + "\n");

  // Streaming deltas are too many to log; count them onto the message_end that follows.
  pi.on("message_update", () => { streamed++; });

  for (const name of EVENTS) {
    pi.on(name as any, (event: any) => {
      if (name === "message_end") { log(name, { ...event, streamedUpdates: streamed }); streamed = 0; return; }
      log(name, event);
      // Who owns each tool and command, so the page never credits an extension's tool to pi.
      if (name === "session_start" && phase === "first") {
        log("loadout", {
          tools: pi.getAllTools().map((t) => ({ name: t.name, source: t.sourceInfo.source, path: t.sourceInfo.path })),
          activeTools: pi.getActiveTools(),
          commands: pi.getCommands().map((c) => ({ name: c.name, source: c.source, path: c.sourceInfo.path })),
        });
      }
    });
  }
}
