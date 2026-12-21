// Render a tracer JSONL file as one static HTML page.
// The timeline is vanilla pi: the events pi emits and the source that emits them.
// Anything an extension changed is drawn as a separate layer on top, never folded into pi's rows.
// Usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SNAP = fileURLToPath(new URL("../snapshot/pi-1.10.0/", import.meta.url));

// Where pi 1.10.0 emits each event. turn_start and message_end have several sites; see siteFor.
const SITES = {
  session_start: ["agent-session.ts", 3522, "The session starts and extensions are told"],
  input: ["agent-session.ts", 2182, "Extensions can intercept or rewrite the user's text before anything else"],
  before_agent_start: ["agent-session.ts", 2066, "Pi builds the system prompt; extensions can add sections or replace it"],
  agent_start: ["agent-loop.ts", 126, "The low-level loop starts"],
  turn_start: ["agent-loop.ts", 216, "A later turn starts: the loop came back because there were tool results"],
  turn_start_first: ["agent-loop.ts", 127, "The first turn starts right after agent_start"],
  message_end_prompt: ["agent-loop.ts", 130, "The prompt messages (system + user) are added to the context"],
  message_end_assistant: ["agent-loop.ts", 477, "The model's reply is complete and pushed onto the context"],
  message_end_toolResult: ["agent-loop.ts", 951, "A tool result message is created and added to the context"],
  context: ["runner.ts", 1327, "Extensions see the conversation, without system messages, and can change it (called via sdk.ts:431)"],
  context_with_system: ["runner.ts", 1353, "Extensions see the full transcript, system message included"],
  before_provider_request: ["sdk.ts", 377, "Extensions see the exact provider payload just before it is sent"],
  tool_execution_start: ["agent-loop.ts", 604, "Pi starts running the tool call (parallel mode, the default)"],
  tool_call: ["agent-session.ts", 756, "Extensions can block the call or patch its input"],
  tool_result: ["agent-session.ts", 778, "Extensions can rewrite the tool result"],
  tool_execution_end: ["agent-loop.ts", 924, "The tool call is finished"],
  turn_end: ["agent-loop.ts", 296, "The turn ends; tool results mean the loop goes around again"],
  agent_end: ["agent-loop.ts", 329, "No tool calls and no queued messages: the loop exits"],
  agent_before_settle: ["agent-session.ts", 2154, "Last chance for extensions to add entries or ask pi to continue"],
  agent_settled: ["agent-session.ts", 1172, "Pi will not continue on its own; the session is idle"],
  session_shutdown: ["runner.ts", 270, "The session ends"],
};

// The hooks whose return value or mutation pi uses. Only these can show an extension layer.
const CHANGEABLE = {
  input: (d) => d.text,
  before_agent_start: (d) => ({ systemPrompt: d.systemPrompt, sections: d.systemPromptOptions?.sections }),
  context: (d) => d.messages,
  context_with_system: (d) => d.messages,
  before_provider_request: (d) => d.payload,
  tool_call: (d) => d.input,
  tool_result: (d) => ({ content: d.content, isError: d.isError }),
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const files = {};
const excerpt = (file, line, pad = 4) => {
  const lines = (files[file] ??= readFileSync(SNAP + file, "utf8").split("\n"));
  const from = Math.max(1, line - pad), to = Math.min(lines.length, line + pad);
  return lines.slice(from - 1, to).map((t, i) =>
    `<span class="${from + i === line ? "hit" : ""}">${String(from + i).padStart(5)}  ${esc(t)}</span>`).join("\n");
};

// JSON paths that differ between two values, for summarising an extension's change.
const diffPaths = (a, b, path = "", out = []) => {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && out.length < 20) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], `${path}.${k}`, out);
  } else out.push(`${path || "(value)"}: ${a === undefined ? "added" : b === undefined ? "removed" : "changed"}`);
  return out;
};

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) throw new Error("usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>");
const all = readFileSync(inPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const first = all.filter((e) => e.phase === "first");
const last = all.filter((e) => e.phase === "last");
if (!last.length) throw new Error("trace has no 'last' phase; record with -e tracer/first.ts ... -e tracer/last.ts");

// Pair the nth "first" event of a name with the nth "last" event of that name.
const lastByName = {};
for (const e of last) (lastByName[e.event] ??= []).push(e);
const seen = {};
const pairOf = (e) => lastByName[e.event]?.[(seen[e.event] = (seen[e.event] ?? -1) + 1)];

const loadout = first.find((e) => e.event === "loadout")?.data ?? { tools: [], commands: [] };
const extensionPaths = [...new Set([...loadout.tools, ...loadout.commands].filter((x) => x.source !== "builtin").map((x) => x.path))];
const t0 = first[0].t;

// System prompt sections an extension added at before_agent_start (first = as pi built it, last = after extensions).
const basLast = last.find((e) => e.event === "before_agent_start");
const extSections = new Set(Object.keys(basLast?.data.systemPromptOptions?.sections ?? {}));

const siteFor = (e, turnsSeen) => {
  if (e.event === "turn_start") return SITES[turnsSeen ? "turn_start" : "turn_start_first"];
  if (e.event === "message_end") {
    const role = e.data.message.role;
    return SITES[role === "assistant" ? "message_end_assistant" : role === "toolResult" ? "message_end_toolResult" : "message_end_prompt"];
  }
  return SITES[e.event];
};

const textOf = (m) => Array.isArray(m.content)
  ? m.content.map((c) => c.type === "text" ? c.text : c.type === "thinking" ? `[thinking] ${c.thinking}` : c.type === "toolCall" ? `→ ${c.name}(${JSON.stringify(c.arguments)})` : `[${c.type}]`).join(" ")
  : String(m.content ?? "");

const summary = (e) => {
  const d = e.data;
  switch (e.event) {
    case "message_end": {
      const m = d.message, t = textOf(m);
      const meta = m.role === "assistant"
        ? ` <span class="meta">stopReason=${esc(m.stopReason)} · ${m.usage?.totalTokens} tokens (${m.usage?.cacheRead} cached) · $${(m.usage?.cost?.total ?? 0).toFixed(6)} · ${d.streamedUpdates} streamed updates</span>`
        : "";
      return `<b>${esc(m.role)}</b> ${esc(t.slice(0, 140))}${t.length > 140 ? "…" : ""}${meta}`;
    }
    case "input": return esc(d.text);
    case "tool_execution_start": case "tool_call": return `${esc(d.toolName)} ${esc(JSON.stringify(d.args ?? d.input))}`;
    case "tool_result": case "tool_execution_end": return `${esc(d.toolName)} ${d.isError ? "error" : "ok"}`;
    case "context": case "context_with_system": return `${d.messages.length} messages: ${d.messages.map((m) => m.role).join(", ")}`;
    case "turn_end": return `${d.toolResults.length} tool result(s)`;
    default: return "";
  }
};

// The system message, split into sections and labelled by who wrote each one.
const sectionsView = (sections) => Object.entries(sections ?? {}).map(([k, v]) => {
  const ext = extSections.has(k);
  return `<details class="section ${ext ? "ext" : ""}"><summary><code>${esc(k)}</code> · ${ext ? "added by an extension" : "pi"} · ${v.length} chars</summary><pre>${esc(v)}</pre></details>`;
}).join("");

let prevCount = 0, requestNo = 0;
const payloadView = (p, cws) => {
  requestNo++;
  const msgs = p.messages ?? [];
  const rows = msgs.map((m, i) => {
    const isNew = i >= prevCount;
    const head = `<span class="role">${esc(m.role)}${isNew ? " · new" : ""}</span>`;
    if (m.role === "system" && cws?.messages[0]?.sections) {
      return `<div class="msg ${isNew ? "new" : ""}">${head} — sections:${sectionsView(cws.messages[0].sections)}</div>`;
    }
    const body = typeof m.content === "string" ? m.content : JSON.stringify(m.content, null, 1);
    const calls = m.tool_calls ? m.tool_calls.map((c) => `tool_call ${c.function.name}(${c.function.arguments})`).join("\n") : "";
    return `<div class="msg ${isNew ? "new" : ""}">${head}<pre>${esc((body ?? "").slice(0, 1500))}${esc(calls)}</pre></div>`;
  }).join("");
  const toolSource = (n) => loadout.tools.find((t) => t.name === n)?.source ?? "?";
  const tools = (p.tools ?? []).map((t) => {
    const name = t.function?.name ?? t.name, src = toolSource(name);
    return `<details class="section ${src === "builtin" ? "" : "ext"}"><summary><code>${esc(name)}</code> · ${src === "builtin" ? "pi built-in" : "extension: " + esc(src)}</summary><pre>${esc(JSON.stringify(t, null, 2))}</pre></details>`;
  }).join("");
  const { messages, tools: _t, ...settings } = p;
  const roles = cws ? `<p class="meta">Extensions at <code>context</code> saw: ${cws.messages.filter((m) => m.role !== "system").map((m) => m.role).join(", ")}.
    The provider gets: ${msgs.map((m) => m.role).join(", ")}. Pi adds the system message back and converts roles for the provider.</p>` : "";
  const out = `<p class="req">Request #${requestNo}: ${msgs.length} messages (${msgs.length - prevCount} new)</p>${roles}
    ${rows}<p class="req">Tools sent</p>${tools}<details class="section"><summary>Request settings</summary><pre>${esc(JSON.stringify(settings, null, 2))}</pre></details>`;
  prevCount = msgs.length;
  return out;
};

// The extension layer for one hook: what changed between the first and last tracer.
const extLayer = (e, pair) => {
  const pick = CHANGEABLE[e.event];
  if (!pick || !pair) return "";
  const before = pick(e.data), after = pick(pair.data);
  const paths = diffPaths(before, after);
  if (!paths.length) return "";
  let detail = paths.map((p) => `<li><code>${esc(p)}</code></li>`).join("");
  if (e.event === "before_agent_start") {
    const added = Object.keys(after.sections ?? {}).filter((k) => !(k in (before.sections ?? {})));
    detail = `<li>Added system prompt section(s): ${added.map((k) => `<code>${esc(k)}</code>`).join(", ") || "none"}</li>
      <li>System prompt: ${before.systemPrompt.length} → ${after.systemPrompt.length} chars</li>`;
  }
  return `<div class="ext-layer"><b>Extension layer</b> — changed at this hook:<ul>${detail}</ul></div>`;
};

let turns = 0;
let lastCws = null;
const rows = first.filter((e) => e.event !== "loadout").map((e) => {
  const pair = pairOf(e);
  const site = siteFor(e, turns);
  if (e.event === "turn_start") turns++;
  if (e.event === "context_with_system") lastCws = pair?.data ?? e.data;
  const [file, line, why] = site;
  // The payload actually sent is the one after every extension had its turn.
  const extra = e.event === "before_provider_request" ? payloadView((pair ?? e).data.payload, lastCws) : "";
  return `<details class="ev ev-${e.event}" ${e.event === "before_provider_request" ? "open" : ""}>
  <summary><span class="seq">+${e.t - t0}ms</span><span class="turn">${turns ? "turn " + turns : ""}</span><code>${e.event}</code><span class="sum">${summary(e)}</span></summary>
  <p class="why">${esc(why)} — <code>${file}:${line}</code></p>
  <pre class="src">${excerpt(file, line)}</pre>
  ${extra}
  <details class="raw"><summary>raw event</summary><pre>${esc(JSON.stringify(e.data, null, 2))}</pre></details>
</details>${extLayer(e, pair)}`;
}).join("\n");

const loadoutView = `<table>
<tr><th>Tools</th><td>${loadout.tools.map((t) => `<code>${esc(t.name)}</code> (${t.source === "builtin" ? "pi" : "ext"}${loadout.activeTools?.includes(t.name) ? ", active" : ""})`).join(", ")}</td></tr>
<tr><th>Commands</th><td>${loadout.commands.map((c) => `<code>/${esc(c.name)}</code> (${esc(c.source)})`).join(", ") || "none"}</td></tr>
<tr><th>Extensions with tools or commands</th><td>${extensionPaths.map((p) => `<code>${esc(p)}</code>`).join("<br>") || "none besides the tracer"}</td></tr>
</table>`;

writeFileSync(outPath, `<!doctype html><meta charset="utf-8"><title>pi turn trace</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#222}
code,pre{font:12px/1.35 ui-monospace,monospace}
table{border-collapse:collapse;margin-bottom:1rem}th{text-align:left;padding-right:1rem;vertical-align:top}
.ev{border-left:3px solid #ccc;margin:.25rem 0;padding:.2rem .6rem}
.ev>summary{cursor:pointer;display:flex;gap:.6rem;align-items:baseline}
.seq{color:#999;width:4rem;text-align:right}.turn{color:#888;width:3.5rem}
.sum{color:#555;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.meta{color:#777;font-size:12px}
.ev-before_provider_request{border-color:#c60}.ev-tool_call,.ev-tool_result,.ev-tool_execution_start,.ev-tool_execution_end{border-color:#36a}
.ev-turn_start,.ev-turn_end{border-color:#999;background:#f6f6f6}
.why{margin:.4rem 0;color:#444}
pre.src{background:#f4f4f4;padding:.5rem;overflow:auto}.hit{background:#fe9;display:inline-block;width:100%}
.msg{border:1px solid #ddd;margin:.3rem 0;padding:.3rem}.msg.new{border-color:#c60;background:#fff8f0}
.msg pre,.section pre{white-space:pre-wrap;margin:.2rem 0;max-height:16rem;overflow:auto}.role{font-weight:600}
.section{margin:.15rem 0 .15rem 1rem}.section.ext>summary{color:#7a2ca0;font-weight:600}
.ext-layer{margin:.1rem 0 .4rem 2.5rem;padding:.3rem .6rem;border-left:3px solid #7a2ca0;background:#f7f0fb}
.ext-layer ul{margin:.2rem 0}
.req{font-weight:600;margin:.6rem 0 .2rem}.raw pre{max-height:20rem;overflow:auto;background:#fafafa}
</style>
<h1>One prompt through pi 1.10.0</h1>
<p>Grey rows are <b>vanilla pi</b>: the events pi emits, in order, with the source line that emits each one.
<span style="color:#7a2ca0;font-weight:600">Purple</span> marks the <b>extension layer</b>: anything an extension changed at a hook, or added to the prompt or tool list.
No purple means this run's extensions changed nothing that pi sends.
Orange messages are new since the previous model request.</p>
${loadoutView}
${rows}
<p class="meta">Recorded by <code>tracer/first.ts</code> and <code>tracer/last.ts</code>. Extensions run between the two in load order, so a difference between them is what those extensions changed.
The tracer can't see handlers that only observe, or state an extension keeps to itself.</p>
`);
console.log(`wrote ${outPath} (${first.length} events)`);
