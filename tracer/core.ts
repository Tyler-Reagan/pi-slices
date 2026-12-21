// Shared tracer: records pi's extension events to JSONL.
// Load it twice to separate vanilla pi from extensions (handlers run in extension load order):
//   pi -e tracer/first.ts [-e other extensions...] -e tracer/last.ts
// "first" sees each value as pi built it; "last" sees it after every other extension had its turn.
// Both only observe: returning undefined leaves every chained value unchanged.
import { openSync, readFileSync, writeSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createTraceWriter } from "./format.mjs";

const CATALOG = JSON.parse(readFileSync(fileURLToPath(new URL("../catalog/events.json", import.meta.url)), "utf8"));
export const EVENTS = Object.keys(CATALOG).filter((name) => CATALOG[name].origin !== "tracer");

type Writer = ReturnType<typeof createTraceWriter>;
type State = { writer: Writer; fd: number | null; warned: boolean; broken: boolean };

// first.ts and last.ts must share one writer (and pair state) even when loaded as separate modules.
const STATE_KEY = Symbol.for("pi-slices.tracer.states");
function stateFor(out: string): State {
  const states = ((globalThis as any)[STATE_KEY] ??= {});
  if (states[out]) return states[out];
  const state: State = {
    writer: null as unknown as Writer,
    fd: null,
    warned: false,
    broken: false,
  };
  state.writer = createTraceWriter({
    piVersion: process.env.PI_TRACE_PI_VERSION,
    append: (line) => {
      if (state.broken) return;
      try {
        if (state.fd === null) state.fd = openSync(out, "w");
        writeSync(state.fd, line + "\n");
      } catch (err) {
        state.broken = true;
        if (!state.warned) {
          state.warned = true;
          console.error(`[pi-slices tracer] cannot write ${out}: ${err instanceof Error ? err.message : err}`);
        }
      }
    },
  });
  return (states[out] = state);
}

export function trace(pi: ExtensionAPI, phase: "first" | "last") {
  const out = resolve(process.env.PI_TRACE ?? "trace.jsonl");
  const state = stateFor(out);
  const warn = (err: unknown) => {
    if (state.warned) return;
    state.warned = true;
    console.error(`[pi-slices tracer] ${err instanceof Error ? err.message : err}`);
  };
  const log = (event: string, data: unknown) => {
    try { state.writer.record(phase, event, data); } catch (err) { warn(err); }
  };
  // Who owns each tool and command, so the page never credits an extension's tool to pi.
  const loadout = () => ({
    tools: pi.getAllTools().map((t) => ({ name: t.name, source: t.sourceInfo.source, path: t.sourceInfo.path })),
    activeTools: pi.getActiveTools(),
    commands: pi.getCommands().map((c) => ({ name: c.name, source: c.source, path: c.sourceInfo.path })),
  });

  let streamed = 0;
  // Streaming deltas are too many to log; count them onto the message_end that follows.
  pi.on("message_update", () => { streamed++; });

  for (const name of EVENTS) {
    pi.on(name as any, (event: any) => {
      try {
        if (name === "message_end") {
          log(name, { ...event, streamedUpdates: streamed });
          streamed = 0;
          return;
        }
        if (name === "session_start" && phase === "first") {
          try { state.writer.header(loadout()); } catch (err) { warn(err); }
        }
        log(name, event);
      } catch (err) {
        warn(err);
      }
    });
  }
}
