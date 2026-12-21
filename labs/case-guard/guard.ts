// Demo extension for this case: one hook that stops pi, one that rewrites a value.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default (pi: ExtensionAPI) => {
  // Blocking stops pi before tracer/last.ts sees the call, so the page shows "an extension stopped it here".
  pi.on("tool_call", (e: any) => (/\brm\b/.test(e.input?.command ?? "") ? { block: true, reason: "guard: rm is not allowed" } : undefined));
  // Rewriting shows as a normal purple layer on tool_result.
  pi.on("tool_result", (e: any) => (e.isError ? undefined : { content: [...e.content, { type: "text", text: "[checked by guard]" }] }));
};
