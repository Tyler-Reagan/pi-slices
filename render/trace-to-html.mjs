// Render a tracer JSONL run as a visual map of how pi handles one prompt.
// The page explains the harness concept at every step (prompt -> system prompt -> context ->
// provider request -> model -> tools -> loop), shows what a recorded run actually did there,
// cites the pi 1.10.0 source line, and draws what extensions changed as a separate purple layer.
// What to show per event lives in catalog/events.json; where pi emits it lives in sites/pi-<version>.json.
// Unknown events still render, as raw rows marked "unmapped".
// Usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>
//        node render/trace-to-html.mjs --explorer <scenarios.json> <out.html>
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrace } from "../tracer/format.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const DESCRIPTORS = JSON.parse(readFileSync(here("../catalog/events.json"), "utf8"));
export const SITES = JSON.parse(readFileSync(here("./sites/pi-1.10.0.json"), "utf8"));
const SNAP = here(`../${SITES.snapshot}/`);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);
const raw = (d) => `<details class="raw"><summary>raw event</summary><pre>${esc(JSON.stringify(d, null, 2))}</pre></details>`;

const files = {};
const excerpt = (file, line, pad = 4) => {
  const lines = (files[file] ??= readFileSync(SNAP + file, "utf8").split("\n"));
  const from = Math.max(1, line - pad), to = Math.min(lines.length, line + pad);
  return lines.slice(from - 1, to).map((t, i) =>
    `<span class="${from + i === line ? "hit" : ""}"><span class="code-ln">${from + i}</span>${esc(t)}</span>`).join("\n");
};

// The first rule whose `when` paths all match the event; a rule without `when` is the default.
export const siteFor = (e) => SITES.sites[e.event]?.find((r) => Object.entries(r.when ?? {}).every(([p, v]) => get(e, p) === v));

// JSON paths that differ between two values, for summarising an extension's change.
const diffPaths = (a, b, path = "", out = []) => {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && out.length < 20) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], `${path}.${k}`, out);
  } else out.push(`${path || "(value)"}: ${a === undefined ? "added" : b === undefined ? "removed" : "changed"}`);
  return out;
};

const textOf = (m) => Array.isArray(m.content)
  ? m.content.map((c) => {
    if (c.type === "text") return c.text;
    if (c.type === "thinking") return `[thinking] ${c.thinking}`;
    if (c.type === "toolCall" || c.type === "tool_use") return `→ ${c.name}(${JSON.stringify(c.arguments ?? c.input)})`;
    if (c.type === "tool_result") return `tool_result ${typeof c.content === "string" ? c.content : JSON.stringify(c.content)}`;
    return `[${c.type}]`;
  }).join(" ")
  : String(m.content ?? "");

const fmt = (v) => typeof v === "string" ? v : JSON.stringify(v);
const pathSummary = (d, paths) => esc(paths.map((p) => `${p}=${fmt(get(d, p))}`).join(" · "));
const num = (n) => Number(n ?? 0).toLocaleString("en-US");

// The concepts the map teaches. Order is the order a single prompt passes through them.
const STAGE_META = {
  session: { n: 1, title: "Session starts", hooks: ["session_start"],
    heading: "A session loads the loadout.",
    concept: "Pi starts the session and loads its loadout: built-in tools, commands, skills, and any extensions. It discovers AGENTS.md context files, skills, and prompt templates, then asks extensions for more through resources_discover." },
  input: { n: 2, title: "Your prompt arrives", hooks: ["input"],
    heading: "Your prompt passes one hook first.",
    concept: "An extension can rewrite your text or handle it itself. What pi runs on is the text after this hook." },
  system: { n: 3, title: "System prompt is built", hooks: ["before_agent_start"],
    heading: "One system message, assembled from parts.",
    concept: "Pi assembles the system message from parts: preamble, tool docs, rules, model info, cwd. Every request carries it. Extensions can add sections or replace it at before_agent_start." },
  agent_start: { n: 4, title: "Agent run begins", hooks: ["agent_start"],
    heading: "One call starts the agent loop.",
    concept: "Pi starts one agent run. The turn loop below repeats until a reply has no tool calls and nothing is queued." },
  context: { n: 5, title: "Context assembly", hooks: ["context", "context_with_system"],
    heading: "Context is rebuilt every turn.",
    concept: "The model has no memory between requests: pi rebuilds the conversation list every turn. context sees all messages except system; context_with_system sees the full transcript. Extensions can add, remove, or rewrite messages." },
  request: { n: 6, title: "Provider request", hooks: ["before_provider_request"],
    heading: "One payload per model call.",
    concept: "Pi converts its internal messages into the provider's format and builds the payload: system message, whole history, tool schemas, request settings. before_provider_request can replace the payload." },
  model: { n: 7, title: "Model replies", hooks: [],
    heading: "The model only sees this payload.",
    concept: "The model reads only this payload and has no state of its own. Its reply is a message plus a stop reason. If it asks for tool calls, the loop continues." },
  tools: { n: 8, title: "Tools run", hooks: ["tool_call", "tool_result"],
    heading: "Tool calls run between turns.",
    concept: "Pi runs each tool call. tool_call can patch or block a call before it runs; tool_result can rewrite the result. Results become messages for the next request." },
  loop: { n: 9, title: "Turn ends · loop decision", hooks: ["turn_end", "agent_before_settle"],
    heading: "The loop decides whether to go again.",
    concept: "A tool call makes pi run another turn, resending the whole history plus the new messages. turn_end and agent_before_settle let extensions add entries or ask pi to continue." },
  settle: { n: 10, title: "Pi settles", hooks: [],
    heading: "No tool calls ends the loop.",
    concept: "No tool calls and no queued messages: the loop exits and pi goes idle. Nothing continues until the next prompt." },
  shutdown: { n: 11, title: "Session ends", hooks: ["session_shutdown"],
    heading: "The session gets a last cleanup hook.",
    concept: "The session shuts down; extensions get a last event to clean up." },
};

// Left-border accent of each stage's trace panel (mockup --panel-accent), matching the timeline dot colours.
const PANEL_ACCENT = {
  session: "var(--stage-session)", settle: "var(--stage-session)", shutdown: "var(--stage-session)", other: "var(--stage-session)",
  input: "var(--stage-prompt)", system: "var(--stage-system)", agent_start: "var(--stage-run)",
  context: "var(--stage-plum)", request: "var(--stage-plum)", model: "var(--stage-plum)", tools: "var(--stage-plum)", loop: "var(--stage-plum)",
};
const SOURCE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><line x1="3" y1="12" x2="9" y2="12"/><line x1="15" y1="12" x2="21" y2="12"/></svg>`;
const PI_SOURCE_URL = `https://github.com/earendil-works/pi/tree/v${SITES.pi}`;

const STAGE_ORDER = ["context", "request", "model", "tools", "loop"];

const eventStage = (e) => {
  if (e.event === "session_start") return "session";
  if (e.event === "resources_discover") return "session";
  if (e.event === "input") return "input";
  if (e.event === "before_agent_start") return "system";
  if (e.event === "message_end") {
    const r = e.data?.message?.role;
    if (r === "system") return "system";
    if (r === "user") return "context";
    if (r === "assistant") return "model";
    if (r === "toolResult") return "tools";
  }
  if (e.event === "agent_start") return "agent_start";
  if (e.event === "context" || e.event === "context_with_system") return "context";
  if (e.event === "before_provider_request") return "request";
  if (["tool_execution_start", "tool_call", "tool_result", "tool_execution_end"].includes(e.event)) return "tools";
  if (e.event === "turn_start" || e.event === "turn_end") return "loop";
  if (["agent_end", "agent_before_settle", "agent_settled"].includes(e.event)) return "settle";
  if (e.event === "session_shutdown") return "shutdown";
  return "other";
};

const messageSummary = (d) => {
  const m = d.message, t = textOf(m);
  const meta = m.role === "assistant"
    ? ` <span class="meta">stopReason=${esc(m.stopReason)} · ${m.usage?.totalTokens} tokens (${m.usage?.cacheRead} cached) · $${(m.usage?.cost?.total ?? 0).toFixed(6)} · ${d.streamedUpdates} streamed updates</span>`
    : "";
  return `<b>${esc(m.role)}</b> ${esc(t.slice(0, 140))}${t.length > 140 ? "…" : ""}${meta}`;
};

const roleChips = (messages) => messages.map((m) => {
  const t = m.role === "assistant" && m.tool_calls?.length
    ? `→ ${m.tool_calls.map((c) => c.function?.name).join(", ")}`
    : (typeof m.content === "string" ? m.content : textOf(m)).replace(/\s+/g, " ").slice(0, 48);
  return `<span class="mchip role-${esc(m.role)}"><b>${esc(m.role)}</b>${t ? ` <span class="mprev">${esc(t)}</span>` : ""}</span>`;
}).join("");

function scenarioBody(records, meta = {}) {
  const first = records.filter((e) => e.phase === "first");
  const last = records.filter((e) => e.phase === "last");
  if (!first.length) throw new Error("trace has no 'first' phase records");
  const gaps = { unmapped: {}, noSite: {}, unpaired: [], viewErrors: 0, noLast: !last.length };

  // Both tracers log one emit back to back, so each "last" record pairs with the latest unpaired "first"
  // record of the same key, in file order. A first record left without a partner is one an extension
  // stopped (handled input, blocked tool call). Tool events key on toolCallId too, since calls can run in parallel.
  const keyOf = (e) => e.data?.toolCallId ? `${e.event} ${e.data.toolCallId}` : e.event;
  const count = (list) => list.reduce((m, e) => (m[keyOf(e)] = (m[keyOf(e)] ?? 0) + 1, m), {});
  const firstN = count(first), lastN = count(last);
  if (last.length) for (const k of new Set([...Object.keys(firstN), ...Object.keys(lastN)])) {
    if (DESCRIPTORS[k]?.origin !== "tracer" && firstN[k] !== lastN[k]) gaps.unpaired.push(`${k} (${firstN[k] ?? 0} first, ${lastN[k] ?? 0} last)`);
  }
  const pairs = new Map(), open = {}, byPair = new Map();
  for (const e of records) {
    if (e.pair !== undefined) {
      if (e.phase === "first") byPair.set(e.pair, e);
      else if (byPair.has(e.pair)) pairs.set(byPair.get(e.pair), e);
    } else if (e.phase === "first") (open[keyOf(e)] ??= []).push(e);
    else if (e.phase === "last") { const f = open[keyOf(e)]?.pop(); if (f) pairs.set(f, e); }
  }
  const pairOf = (e) => pairs.get(e);
  const events = first.filter((e) => DESCRIPTORS[e.event]?.origin !== "tracer");
  const t0 = first[0].t;
  const loadout = first.find((e) => e.event === "loadout")?.data ?? {};
  const tools = loadout.tools ?? [], commands = loadout.commands ?? [];
  const extensionPaths = [...new Set([...tools, ...commands].filter((x) => x.source !== "builtin").map((x) => x.path))];

  // System prompt sections an extension added at before_agent_start (first = as pi built it, last = after extensions).
  // Collected across every prompt, since an extension may add a section only on some of them.
  const extSections = new Set(last.filter((e) => e.event === "before_agent_start")
    .flatMap((e) => Object.keys(e.data.systemPromptOptions?.sections ?? {})));

  const sectionsView = (sections) => Object.entries(sections ?? {}).map(([k, v]) => {
    const ext = extSections.has(k);
    return `<details class="section ${ext ? "ext" : ""}"><summary><code>${esc(k)}</code> · ${ext ? "added by an extension" : "pi"} · ${v.length} chars</summary><pre>${esc(v)}</pre></details>`;
  }).join("");

  // What an extension changed on one event, if anything (first vs last tracer).
  const extFor = (e, pair, desc) => {
    if (!desc?.compare || !last.length) return null;
    if (!pair) return { stopped: true, short: "stopped before the last tracer saw it", detail: "" };
    const pick = (d) => Object.fromEntries(desc.compare.map((p) => [p, get(d, p)]));
    const before = pick(e.data), after = pick(pair.data);
    const paths = diffPaths(before, after);
    if (!paths.length) return null;
    if (desc.view === "system_prompt") {
      const added = Object.keys(after["systemPromptOptions.sections"] ?? {}).filter((k) => !(k in (before["systemPromptOptions.sections"] ?? {})));
      const beforeLen = before.systemPrompt?.length ?? 0, afterLen = after.systemPrompt?.length ?? 0;
      return {
        short: `added system prompt section(s): ${added.join(", ") || "none"} (${num(beforeLen)} → ${num(afterLen)} chars)`,
        detail: `<li>Added system prompt section(s): ${added.map((k) => `<code>${esc(k)}</code>`).join(", ") || "none"}</li>
      <li>System prompt: ${num(beforeLen)} → ${num(afterLen)} chars</li>`,
      };
    }
    return { short: paths.join("; "), detail: paths.map((p) => `<li><code>${esc(p)}</code></li>`).join("") };
  };

  const noteHtml = (e, ext) => `<div class="ext-layer"><div class="ext-layer-head"><span class="ext-layer-tag">Extension layer · ${esc(e.event)}</span><span class="badge badge-ext">EXT</span></div><div class="ext-layer-body">${
    ext.stopped
      ? "The last tracer never saw this event, so an extension stopped it here (blocked the call or handled the input)."
      : `Changed this hook:<ul>${ext.detail}</ul>`}</div></div>`;

  const summaryOf = (e) => {
    const d = e.data ?? {}, desc = DESCRIPTORS[e.event];
    if (e.event === "message_end") return messageSummary(d);
    if (e.event === "context" || e.event === "context_with_system") return `${d.messages?.length ?? 0} messages: ${(d.messages ?? []).map((m) => m.role).join(", ")}`;
    if (e.event === "before_agent_start") return `${num(d.systemPrompt?.length ?? 0)} chars`;
    if (e.event === "before_provider_request") return `${(d.payload?.messages?.length ?? 0) + (d.payload?.system !== undefined ? 1 : 0)} messages, ${d.payload?.tools?.length ?? 0} tools`;
    if (desc?.summary) return pathSummary(d, desc.summary);
    return "";
  };

  const messageBody = (d) => {
    const m = d.message;
    if (!m || Array.isArray(m.content)) return "";
    return m.content ? `<pre class="msg-content">${esc(String(m.content))}</pre>` : "";
  };
  const VIEWS = {
    message: { body: (e) => messageBody(e.data) },
    messages: {
      body: (e) => `<div class="mchips">${roleChips(e.data.messages ?? [])}</div>`,
    },
    payload: { body: () => "" },
    system_prompt: { body: () => "" },
  };

  const eventBlock = (e, opts = {}) => {
    const desc = DESCRIPTORS[e.event];
    const pair = pairOf(e);
    if (!desc) {
      gaps.unmapped[e.event] = (gaps.unmapped[e.event] ?? 0) + 1;
      return `<details class="ev g-unmapped"><summary><span class="seq">+${e.t - t0}ms</span><code>${esc(e.event)}</code> <span class="badge">unmapped</span></summary>
  <p class="why">Not described in <code>catalog/events.json</code> yet, so pi's source isn't cited. Raw data below.</p>
  ${raw(e.data)}</details>`;
    }
    try {
      const view = desc.view ? VIEWS[desc.view] : null;
      if (desc.view && !view) throw new Error(`no view named "${desc.view}"`);
      const site = siteFor(e);
      if (!site) gaps.noSite[e.event] = (gaps.noSite[e.event] ?? 0) + 1;
      const sum = summaryOf(e);
      const body = opts.body ?? (view?.body ? view.body(e, pair) : "");
      const cite = site
        ? `<details class="cite"><summary><code>${esc(site.file)}:${site.line}</code> — ${esc(site.why)}</summary><pre class="src">${excerpt(site.file, site.line)}</pre></details>`
        : `<p class="why">No pi ${esc(SITES.pi)} source cited for this event.</p>`;
      return `<details class="ev g-${esc(desc.group ?? "other")}"${opts.open ? " open" : ""}>
  <summary><span class="seq">+${e.t - t0}ms</span><code>${esc(e.event)}</code><span class="sum">${sum}</span></summary>
  ${body}${cite}${raw(e.data)}
</details>`;
    } catch (err) {
      gaps.viewErrors++;
      return `<details class="ev g-other"><summary><span class="seq">+${e.t - t0}ms</span><code>${esc(e.event)}</code> <span class="badge">view failed</span></summary>
  <p class="why">The view for this event failed: <code>${esc(err.message)}</code>. Raw data below.</p>
  ${raw(e.data)}</details>`;
    }
  };

  // The nearest earlier event of `name` (by seq), returning effective data (after extensions).
  const priorEvent = (name, e) => {
    let best = null;
    for (const x of events) if (x.event === name && x.seq < e.seq && (!best || x.seq > best.seq)) best = x;
    return best ? (pairOf(best)?.data ?? best.data) : null;
  };
  const toolSource = (n) => tools.find((t) => t.name === n)?.source ?? "?";

  let requestNo = 0, prevCount = 0;
  // Anthropic payloads carry the system prompt at top level instead of as messages[0].
  const wireMsgs = (payload) => payload.system !== undefined
    ? [{ role: "system", content: payload.system }, ...(payload.messages ?? [])]
    : (payload.messages ?? []);
  const payloadDetails = (payload, newFrom, cws) => {
    const msgs = wireMsgs(payload);
    const rows = msgs.map((m, i) => {
      const isNew = i >= newFrom;
      const head = `<span class="role">${esc(m.role)}${isNew ? " · new" : ""}</span>`;
      if (m.role === "system" && cws?.messages?.[0]?.sections) {
        return `<div class="msg ${isNew ? "new" : ""}">${head} — sections:${sectionsView(cws.messages[0].sections)}</div>`;
      }
      const body = typeof m.content === "string" ? m.content : JSON.stringify(m.content, null, 1);
      const calls = m.tool_calls ? m.tool_calls.map((c) => `tool_call ${c.function.name}(${c.function.arguments})`).join("\n") : "";
      return `<div class="msg ${isNew ? "new" : ""}">${head}<pre>${esc((body ?? "").slice(0, 1500))}${esc(calls)}</pre></div>`;
    }).join("");
    const toolRows = (payload.tools ?? []).map((t) => {
      const name = t.function?.name ?? t.name, src = toolSource(name);
      return `<details class="section ${src === "builtin" ? "" : "ext"}"><summary><code>${esc(name)}</code> · ${src === "builtin" ? "pi built-in" : "extension: " + esc(src)}</summary><pre>${esc(JSON.stringify(t, null, 2))}</pre></details>`;
    }).join("");
    const { messages, tools: _t, system: _s, ...settings } = payload;
    return `<details class="full"><summary>Full payload: message contents, tool schemas, request settings</summary>
      ${rows}
      <p class="req">Tool schemas sent (${(payload.tools ?? []).length})</p>${toolRows || "<p class='meta'>none</p>"}
      <details class="section"><summary>Request settings</summary><pre>${esc(JSON.stringify(settings, null, 2))}</pre></details>
    </details>`;
  };

  const payloadPreview = (m) => {
    if (m.role === "system") return `${num(typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length)} chars`;
    if (m.tool_calls?.length) return m.tool_calls.map((c) => `→ ${c.function?.name}(${(c.function?.arguments ?? "").slice(0, 40)})`).join(" ");
    const t = typeof m.content === "string" ? m.content : textOf(m);
    return t.replace(/\s+/g, " ").slice(0, 64);
  };

  const conversionView = (e, payload) => {
    const msgs = wireMsgs(payload);
    const ctx = priorEvent("context", e);
    const cws = priorEvent("context_with_system", e);
    const ctxMsgs = ctx?.messages ?? [];
    const cwsMsgs = cws?.messages ?? [];
    const row = (label, data, captured) => captured
      ? `<div class="ctx-row"><code>${esc(label)}</code> <span class="meta">${data.length} message(s)</span><div class="mchips">${roleChips(data)}</div></div>`
      : `<div class="ctx-row"><code>${esc(label)}</code> <span class="meta">not captured</span></div>`;
    const hasSystem = (list) => list.some((m) => m.role === "system");
    const notes = [];
    if (!hasSystem(ctxMsgs) && (hasSystem(cwsMsgs) || hasSystem(msgs))) {
      notes.push("the system message was added after <code>context</code> — <code>context</code> never sees it.");
    }
    const anthropic = payload.system !== undefined;
    if (anthropic) {
      notes.push("the system prompt is sent in top-level <code>payload.system</code>; <code>payload.messages</code> carries the conversation turns (Anthropic format).");
      if ((payload.messages ?? []).some((m) => m.role === "system")) {
        notes.push("empty system-role entries in <code>payload.messages</code> are provider metadata, not system prompt content.");
      }
    }
    let toolResultBlocks = false, thinkingBlocks = false;
    const toolUseBlocks = [];
    for (const m of msgs) {
      if (m.role === "tool") {
        const id = m.tool_call_id ?? m.toolCallId;
        notes.push(`pi's <code>toolResult</code> message became the wire role <code>tool</code>${id ? ` (toolCallId=${esc(id)})` : ""}.`);
      }
      if (m.role === "assistant" && m.tool_calls?.length) {
        const fns = m.tool_calls.map((c) => `<code>${esc(c.function?.name ?? "?")}</code>`).join(", ");
        notes.push(`the assistant's <code>toolCall</code> content became <code>tool_calls[]</code> (${fns}).`);
      }
      if (m.reasoning_content) {
        notes.push("<code>thinking</code> content became <code>reasoning_content</code>.");
      }
      if (Array.isArray(m.content)) {
        for (const b of m.content) {
          if (b.type === "tool_result") toolResultBlocks = true;
          if (b.type === "thinking") thinkingBlocks = true;
          if (b.type === "tool_use") toolUseBlocks.push(b.name);
        }
      }
    }
    if (toolResultBlocks) {
      notes.push("pi's <code>toolResult</code> messages became <code>tool_result</code> blocks inside a <code>user</code> message (Anthropic format).");
    }
    if (toolUseBlocks.length) {
      const fns = toolUseBlocks.map((n) => `<code>${esc(n ?? "?")}</code>`).join(", ");
      notes.push(`the assistant's <code>toolCall</code> content became <code>tool_use</code> blocks (${fns}).`);
    }
    if (thinkingBlocks) {
      notes.push("<code>thinking</code> content stayed <code>thinking</code> blocks with signatures (Anthropic format).");
    }
    const notesHtml = notes.length ? `<ul class="conv-notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul>` : "";
    return `<details class="section conversion"><summary>context → wire payload</summary>
  ${row("context", ctxMsgs, !!ctx)}
  ${row("context_with_system", cwsMsgs, !!cws)}
  ${row(payload.system !== undefined ? "payload.system + messages" : "payload.messages", msgs, true)}
  ${notesHtml}</details>`;
  };

  const requestVisual = (evs) => evs.map((e) => {
    const pair = pairOf(e);
    const payload = (pair ?? e).data.payload ?? {};
    const cws = priorEvent("context_with_system", e);
    requestNo++;
    const msgs = wireMsgs(payload);
    const newFrom = prevCount;
    const newCount = Math.max(0, msgs.length - newFrom);
    const chips = msgs.map((m, i) => `<span class="mchip role-${esc(m.role)} ${i >= newFrom ? "new" : ""}"><b>${esc(m.role)}</b>${` <span class="mprev">${esc(payloadPreview(m))}</span>`}</span>`).join("");
    const toolChips = (payload.tools ?? []).map((t) => {
      const name = t.function?.name ?? t.name, src = toolSource(name);
      return `<span class="tchip ${src === "builtin" ? "" : "ext"}"><code>${esc(name)}</code> · ${src === "builtin" ? "pi built-in" : "extension"}</span>`;
    }).join("");
    const html = `<div class="request-block">
  <p class="req">Request #${requestNo} — ${msgs.length} message(s) (${newCount} new), ${(payload.tools ?? []).length} tool(s)</p>
  <div class="mchips">${chips}</div>
  <div class="tchips">${toolChips || '<span class="meta">no tools sent</span>'}</div>
  ${conversionView(e, payload)}
  ${payloadDetails(payload, newFrom, cws)}
</div>`;
    prevCount = msgs.length;
    return html;
  }).join("");

  const contextVisual = (evs) => {
    const out = [];
    for (const e of evs) {
      if (e.event === "message_end") {
        const text = typeof e.data.message?.content === "string" ? e.data.message.content : textOf(e.data.message ?? {});
        out.push(`<blockquote class="prompt">${esc(text)}</blockquote>`);
      } else if (e.event === "context" || e.event === "context_with_system") {
        const msgs = e.data.messages ?? [];
        const roleNote = msgs.some((m) => m.role === "system") ? "including the system message" : "no system message";
        out.push(`<div class="ctx-row"><code>${esc(e.event)}</code> <span class="meta">sees ${msgs.length} message(s), ${roleNote}</span><div class="mchips">${roleChips(msgs)}</div></div>`);
      }
    }
    return `<div class="ctx-grid">${out.join("")}</div>`;
  };

  const modelVisual = (evs) => evs.map((e) => {
    const m = e.data.message;
    const stop = m.stopReason;
    const verdict = stop === "toolUse" ? "asks for tools → the loop continues"
      : stop === "stop" ? "finished → the loop ends"
      : `stopReason=${esc(stop)}`;
    const text = textOf(m);
    return `<div class="reply">
  <div class="reply-head"><span class="badge stop-${esc(stop)}">${verdict}</span>
  <span class="meta">${m.durationMs ?? "?"}ms · ${num(m.usage?.totalTokens)} tokens (${num(m.usage?.cacheRead)} cached) · $${(m.usage?.cost?.total ?? 0).toFixed(6)}</span></div>
  <pre class="reply-text">${esc(text.slice(0, 700))}${text.length > 700 ? "…" : ""}</pre>
</div>`;
  }).join("");

  const toolsVisual = (evs) => {
    const groups = new Map();
    for (const e of evs) {
      const id = e.data?.toolCallId ?? e.data?.message?.toolCallId;
      if (!id) continue;
      (groups.get(id) ?? groups.set(id, []).get(id)).push(e);
    }
    return [...groups].map(([id, ges]) => {
      const callEv = ges.find((e) => e.event === "tool_call");
      const startEv = ges.find((e) => e.event === "tool_execution_start");
      const endEv = ges.find((e) => e.event === "tool_execution_end");
      const resEv = ges.find((e) => e.event === "tool_result");
      const msgEv = ges.find((e) => e.event === "message_end");
      const name = callEv?.data.toolName ?? startEv?.data.toolName ?? msgEv?.data.message?.toolName ?? "?";
      const input = callEv?.data.input ?? startEv?.data.args;
      const blocked = !!last.length && !!callEv && !pairOf(callEv);
      const rewritten = !!resEv && !!extFor(resEv, pairOf(resEv), DESCRIPTORS.tool_result);
      // Show the final result the model received (after the tool_result hook), not the first tracer's copy.
      const endData = endEv?.data;
      const result = endData
        ? { content: endData.result?.content ?? resEv?.data.content ?? msgEv?.data.message?.content, isError: endData.isError ?? false, durationMs: endData.durationMs ?? msgEv?.data.message?.durationMs }
        : (resEv?.data ?? (msgEv ? { content: msgEv.data.message?.content, isError: msgEv.data.message?.isError, durationMs: msgEv.data.message?.durationMs } : null));
      const isError = !!result?.isError;
      const content = result?.content;
      const resultText = Array.isArray(content)
        ? content.map((c) => c.text ?? JSON.stringify(c)).join("\n")
        : typeof content === "string" ? content : JSON.stringify(content ?? "");
      const status = blocked ? "blocked by extension" : isError ? "error" : "ok";
      const flow = blocked
        ? "tool_call hook → blocked → pi turns the block into an error result"
        : `tool_call hook → execute${result?.durationMs != null ? ` ${result.durationMs}ms` : ""} → tool_result hook → toolResult message`;
      const flags = `${blocked ? `<span class="badge status-blocked">${status}</span>` : `<span class="badge status-${isError ? "error" : "ok"}">${status}</span>`}${rewritten ? ' <span class="badge ext-badge">result rewritten</span>' : ""}`;
      return `<div class="toolcall ${blocked ? "blocked" : ""}">
  <div class="tool-head"><code class="tool-name">${esc(name)}</code> <code class="args">${esc(fmt(input ?? {}))}</code> ${flags}</div>
  <p class="tool-flow">${esc(flow)}</p>
  ${resultText ? `<pre class="tool-result">${esc(resultText.slice(0, 400))}${resultText.length > 400 ? "…" : ""}</pre>` : ""}
</div>`;
    }).join("");
  };

  const loopVisual = (evs) => {
    const ends = evs.filter((e) => e.event === "turn_end");
    return ends.map((e) => {
      const d = e.data ?? {};
      const n = d.toolResults?.length ?? 0;
      const cont = d.continue === true;
      const stopReason = d.message?.stopReason ?? "?";
      const fromContent = (d.message?.content ?? []).filter((c) => c.type === "toolCall").map((c) => c.name);
      const fromResults = (d.toolResults ?? []).map((r) => r.toolName).filter(Boolean);
      const names = [...new Set(fromContent.length ? fromContent : fromResults)];
      const via = names.length ? ` via ${names.map((x) => `<code>${esc(x)}</code>`).join(", ")}` : "";
      const decision = n > 0
        ? `<b>↻ ${n} tool result(s)${via}</b> → hasMoreToolCalls <span class="meta">(derived)</span> → pi runs another turn and resends the full history plus the new messages.`
        : cont
          ? "<b>↻ continue</b> → an extension asked pi to keep going, so pi runs another turn even with no tool calls."
          : "<b>■ no tool calls</b> → hasMoreToolCalls <span class=\"meta\">(derived)</span> is false → the agent loop ends.";
      const extra = n > 0 && cont ? " Extensions also asked to continue." : "";
      return `<p class="decision">${decision}${extra} <span class="meta">(stopReason=${esc(stopReason)} · outcome=${esc(d.outcome ?? "?")})</span></p>`;
    }).join("");
  };

  const settleVisual = (evs) => {
    const parts = [];
    for (const e of evs) {
      if (e.event === "agent_end") parts.push(`Loop ended with ${e.data.messages?.length ?? 0} messages in the context`);
      if (e.event === "agent_before_settle") parts.push(`Extensions' last chance: outcome=${e.data.outcome ?? "?"}, continue=${e.data.continue ?? false}`);
      if (e.event === "agent_settled") parts.push(`Pi is idle${e.data.aborted ? " (aborted)" : ""}`);
    }
    return parts.length ? `<p class="decision">${esc(parts.join(" → "))}</p>` : "";
  };

  const loadoutView = `<table class="loadout">
<tr><th>Tools</th><td>${tools.map((t) => `<code>${esc(t.name)}</code> (${t.source === "builtin" ? "pi" : "ext"}${loadout.activeTools?.includes(t.name) ? ", active" : ""})`).join(", ") || "none"}</td></tr>
<tr><th>Commands</th><td>${commands.map((c) => `<code>/${esc(c.name)}</code> (${esc(c.source)})`).join(", ") || "none"}</td></tr>
<tr><th>Extensions with tools or commands</th><td>${extensionPaths.map((p) => `<code>${esc(p)}</code>`).join("<br>") || "none besides the tracer"}</td></tr>
</table>`;

  // Visual summary for one stage card's group of events.
  const stageVisual = (stageKey, evs) => {
    if (stageKey === "session") return loadoutView;
    if (stageKey === "input") {
      const e = evs.find((x) => x.event === "input");
      const text = e?.data.text ?? e?.data.prompt ?? "";
      return text ? `<blockquote class="prompt">${esc(text)}</blockquote>` : "";
    }
    if (stageKey === "system") {
      const bas = evs.find((x) => x.event === "before_agent_start");
      const sysMsg = evs.find((x) => x.event === "message_end");
      const sections = sysMsg?.data?.message?.sections ?? {};
      const firstLen = bas?.data?.systemPrompt?.length ?? 0;
      const pair = bas ? pairOf(bas) : null;
      const lastLen = pair?.data?.systemPrompt?.length ?? firstLen;
      const grew = lastLen !== firstLen;
      const head = firstLen
        ? `<p class="sys-meta"><b>System prompt:</b> ${num(firstLen)} chars${grew ? ` → <span class="ext-text">${num(lastLen)} chars after extensions</span>` : ""}${Object.keys(sections).length ? ` · ${Object.keys(sections).length} sections` : ""}</p>`
        : "";
      const secs = Object.keys(sections).length
        ? `<div class="section-list">${sectionsView(sections)}</div>`
        : (bas?.data?.systemPrompt ? `<details class="section"><summary>Full system prompt · ${num(firstLen)} chars</summary><pre>${esc(bas.data.systemPrompt)}</pre></details>` : "");
      return head + secs;
    }
    if (stageKey === "context") return contextVisual(evs);
    if (stageKey === "request") return requestVisual(evs);
    if (stageKey === "model") return modelVisual(evs);
    if (stageKey === "tools") return toolsVisual(evs);
    if (stageKey === "loop") return loopVisual(evs);
    if (stageKey === "settle") return settleVisual(evs);
    return "";
  };

  const BADGES = {
    session: ["SESSION", "badge-session"], input: ["USER", "badge-user"], system: ["SYSTEM", "badge-system"],
    agent_start: ["RUN", "badge-run"], context: ["CONTEXT", "badge-plum"], request: ["WIRE", "badge-plum"],
    model: ["MODEL", "badge-plum"], tools: ["TOOL", "badge-plum"], loop: ["LOOP", "badge-plum"],
    settle: ["SETTLE", "badge-session"], shutdown: ["END", "badge-session"], other: ["OTHER", "badge-session"],
  };
  const clip = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
  const stageSignal = (stageKey, evs) => {
    const e = evs[0], d = e?.data ?? {};
    if (stageKey === "session") {
      const res = evs.find((x) => x.event === "resources_discover");
      return `${tools.length} tools · ${commands.length} commands${res?.data?.cwd ? ` · ${clip(res.data.cwd, 28)}` : ""}`;
    }
    if (stageKey === "input") { const t = e?.data?.text ?? e?.data?.prompt ?? ""; return t ? `role: user · "${clip(t, 52)}"` : "role: user"; }
    if (stageKey === "system") {
      const bas = evs.find((x) => x.event === "before_agent_start");
      return `${num(bas?.data?.systemPrompt?.length ?? 0)} chars · ${Object.keys(bas?.data?.systemPromptOptions?.sections ?? {}).length} sections`;
    }
    if (stageKey === "agent_start") return "one agent run · while (true) loop below";
    if (stageKey === "context") {
      const ev = evs.find((x) => x.event === "context_with_system") ?? evs.find((x) => x.event === "context");
      const msgs = ev?.data?.messages ?? [];
      return `${msgs.length} messages · ${msgs.some((m) => m.role === "system") ? "incl. system" : "no system"}`;
    }
    if (stageKey === "request") {
      const ev = evs.find((x) => x.event === "before_provider_request");
      const payload = (pairOf(ev ?? e) ?? ev ?? e).data?.payload ?? {};
      return `${wireMsgs(payload).length} messages · ${(payload.tools ?? []).length} tools${payload.model ? ` · ${clip(payload.model, 24)}` : ""}`;
    }
    if (stageKey === "model") {
      const m = evs.find((x) => x.event === "message_end")?.data?.message ?? {};
      return `stopReason=${m.stopReason ?? "?"}${textOf(m) ? ` · ${clip(textOf(m), 44)}` : ""}`;
    }
    if (stageKey === "tools") {
      const names = [...new Set(evs.filter((x) => ["tool_call", "tool_execution_start"].includes(x.event)).map((x) => x.data?.toolName).filter(Boolean))];
      return names.length ? `${names.join(", ")} · ${evs.length} events` : `${evs.length} events`;
    }
    if (stageKey === "loop") {
      const te = evs.find((x) => x.event === "turn_end");
      const n = te?.data?.toolResults?.length ?? 0, cont = te?.data?.continue === true, sr = te?.data?.message?.stopReason ?? "?";
      return n ? `${n} tool result(s) → next turn · stopReason=${sr}` : cont ? `continue requested · stopReason=${sr}` : `no tool calls → settle · stopReason=${sr}`;
    }
    if (stageKey === "settle") {
      const s = evs.find((x) => x.event === "agent_settled");
      return `pi ${s?.data?.aborted ? "aborted" : "idle"} · ${evs.find((x) => x.event === "agent_end")?.data?.messages?.length ?? 0} messages`;
    }
    if (stageKey === "shutdown") return d.reason ? `reason=${clip(d.reason, 30)}` : `${evs.length} shutdown event(s)`;
    return `${evs.length} event(s)`;
  };

  const cards = [];
  const stageCard = (stageKey, evs, opts = {}) => {
    const meta = STAGE_META[stageKey] ?? { title: stageKey === "other" ? "Other events" : stageKey, hooks: [], concept: "" };
    const stageEvs = stageKey === "system" ? [...evs, ...bakedSystemMsgs(evs.find((x) => x.event === "before_agent_start"))] : evs;
    const notes = stageEvs.map((e) => ({ e, ext: extFor(e, pairOf(e), DESCRIPTORS[e.event]) })).filter((x) => x.ext);
    let visual = "";
    try { visual = opts.visual ?? stageVisual(stageKey, stageEvs); }
    catch (err) { visual = `<p class="why">Couldn't draw this step: <code>${esc(err.message)}</code>.</p>`; }
    // A request row's source block should not print the payload a second time.
    const eventHtml = stageEvs.map((e) => eventBlock(e, e.event === "before_provider_request" ? { body: "" } : {})).join("");
    const idx = cards.length;
    const [badge, badgeClass] = BADGES[stageKey] ?? BADGES.other;
    const title = `${meta.title}${opts.turnNo ? ` · Turn ${opts.turnNo}` : ""}`;
    const signal = stageSignal(stageKey, stageEvs);
    cards.push({ stageKey, title, signal, badge, badgeClass, ext: notes.length > 0, loopStart: stageKey === "agent_start" || (opts.turnNo > 1 && stageKey === "context") });
    const cm = meta.heading ? [null, meta.heading, meta.concept] : meta.concept.match(/^(.+?[.!?])(?:\s+([\s\S]*))?$/);
    const conceptHtml = cm
      ? `<div class="concept-heading">${esc(cm[1])}</div>${cm[2] ? `<p class="concept-body">${esc(cm[2])}</p>` : ""}`
      : `<p class="concept-body first">${esc(meta.concept)}</p>`;
    const traceSection = String(visual).trim()
      ? `<div class="layer-section"><div class="layer-label"><span>Recorded trace</span></div><div class="trace-panel" style="--panel-accent: ${PANEL_ACCENT[stageKey] ?? PANEL_ACCENT.other}">${visual}</div></div>`
      : "";
    return `<section class="stage s-${stageKey}" data-panel="${idx}"${idx ? " hidden" : ""}>
  <header class="inspector-head">
    <div>
      <div class="inspector-meta"><span class="badge ${badgeClass}">${String(idx + 1).padStart(2, "0")} · ${badge}</span><span class="mono-note">${esc(meta.hooks.join(" · ") || "pi harness step")}</span></div>
      <h2 class="inspector-title s-${stageKey}">${esc(title)}</h2>
      ${notes.length ? '<span class="badge ext-badge">extension changed this</span>' : ""}
    </div>
    <div class="step-nav">
      <button type="button" class="step-btn" data-step="-1"${idx === 0 ? " disabled" : ""}>← Prev</button>
      <button type="button" class="step-btn" data-step="1">Next →</button>
    </div>
  </header>
  ${meta.concept ? `<div class="layer-section"><div class="layer-label"><span>Concept</span></div><div class="concept-prose">${conceptHtml}</div></div>` : ""}
  ${traceSection}
  ${notes.map(({ e, ext }) => noteHtml(e, ext)).join("\n  ")}
  ${stageEvs.length ? `<div class="source-branch"><details class="evs"><summary><span class="source-toggle-left">${SOURCE_ICON}<span>pi source &amp; events · ${stageEvs.length} row(s)</span></span><span class="mono-note"><span class="when-closed">Inspect snippet +</span><span class="when-open">Hide snippet −</span></span></summary>${eventHtml}</details></div>` : ""}
</section>`;
  };

  // The system message is emitted inside turn 1, but it belongs to the system-prompt step that
  // before_agent_start just produced. Fold it into that step instead of drawing a second one.
  const beforeStarts = events.filter((e) => e.event === "before_agent_start");
  const bakedSystemMsgs = (bas) => {
    if (!bas) return [];
    const next = beforeStarts.find((x) => x.seq > bas.seq)?.seq ?? Infinity;
    return events.filter((e) => e.event === "message_end" && e.data?.message?.role === "system" && e.seq > bas.seq && e.seq < next);
  };

  // ---- Group events into stages in causal order ----
  const pre = [], post = [], turns = [];
  let cur = null;
  for (const e of events) {
    if (e.event === "message_end" && e.data?.message?.role === "system" && beforeStarts.some((b) => b.seq < e.seq)) continue;
    if (e.event === "turn_start") { cur = { start: e, evs: [], index: turns.length + 1 }; turns.push(cur); continue; }
    if (e.event === "turn_end") { if (cur) cur.evs.push(e); cur = null; continue; }
    if (cur) cur.evs.push(e);
    else if (turns.length) post.push(e);
    else pre.push(e);
  }
  const runs = (list) => {
    const out = [];
    for (const e of list) {
      const s = eventStage(e);
      if (out.length && out[out.length - 1].stage === s) out[out.length - 1].evs.push(e);
      else out.push({ stage: s, evs: [e] });
    }
    return out;
  };

  const stageBlocks = [];
  for (const r of runs(pre)) stageBlocks.push(stageCard(r.stage, r.evs));

  for (const t of turns) {
    const byStage = {};
    for (const e of t.evs) (byStage[eventStage(e)] ??= []).push(e);
    for (const s of STAGE_ORDER) {
      if (s === "loop") stageBlocks.push(stageCard("loop", [t.start, ...(byStage.loop ?? [])], { turnNo: t.index }));
      else if (byStage[s]?.length) stageBlocks.push(stageCard(s, byStage[s], { turnNo: t.index }));
    }
    // Any event the fixed order missed still renders.
    for (const [s, evs] of Object.entries(byStage)) if (!STAGE_ORDER.includes(s)) stageBlocks.push(stageCard(s, evs, { turnNo: t.index }));
  }

  for (const r of runs(post)) stageBlocks.push(stageCard(r.stage, r.evs));

  // ---- Header stats and extension summary ----
  const assistantMsgs = events.filter((e) => e.event === "message_end" && e.data?.message?.role === "assistant").map((e) => e.data.message);
  const tokens = assistantMsgs.reduce((a, m) => a + (m.usage?.totalTokens ?? 0), 0);
  const cached = assistantMsgs.reduce((a, m) => a + (m.usage?.cacheRead ?? 0), 0);
  const cost = assistantMsgs.reduce((a, m) => a + (m.usage?.cost?.total ?? 0), 0);
  const duration = (records[records.length - 1]?.t ?? t0) - t0;
  const turnCount = events.filter((e) => e.event === "turn_start").length;
  const reqCount = events.filter((e) => e.event === "before_provider_request").length;
  const callIds = new Set(events.filter((e) => ["tool_execution_start", "tool_call"].includes(e.event)).map((e) => e.data?.toolCallId).filter(Boolean));
  const stats = `<div class="stats">
  <span><b>${num(duration)}</b> ms</span><span><b>${turnCount}</b> turns</span><span><b>${reqCount}</b> requests</span>
  <span><b>${callIds.size}</b> tool calls</span><span><b>${num(tokens)}</b> tokens (${num(cached)} cached)</span><span><b>$${cost.toFixed(6)}</b></span>
</div>`;

  const extCommands = commands.filter((c) => c.source !== "builtin");
  const extTools = tools.filter((t) => t.source !== "builtin");
  const extEntries = [];
  if (extTools.length) extEntries.push(`Tools added: ${extTools.map((t) => `<code>${esc(t.name)}</code>`).join(", ")}`);
  if (extCommands.length) extEntries.push(`Commands added: ${extCommands.map((c) => `<code>/${esc(c.name)}</code>`).join(", ")}`);
  for (const e of events) {
    const ext = extFor(e, pairOf(e), DESCRIPTORS[e.event]);
    if (ext) extEntries.push(`<code>${esc(e.event)}</code> — ${esc(ext.short)}`);
  }
  const extSummary = extEntries.length
    ? `<ul>${extEntries.map((x) => `<li>${x}</li>`).join("")}</ul>`
    : `<p>No extension changes captured — this run is vanilla pi plus the tracer.</p>`;
  const extHoodList = extEntries.length
    ? `<ul class="hood-ext-list">${extEntries.map((x) => `<li>${x}</li>`).join("")}</ul>`
    : `<p class="trace-mono">No extension changes captured — this run is vanilla pi plus the tracer.</p>`;

  const gapItems = [
    gaps.noLast && "No <code>last</code> phase: the extension layer can't be computed. Record with <code>-e tracer/first.ts ... -e tracer/last.ts</code>.",
    Object.keys(gaps.unmapped).length && `Events not in <code>catalog/events.json</code>: ${Object.entries(gaps.unmapped).map(([k, n]) => `<code>${esc(k)}</code> ×${n}`).join(", ")}.`,
    Object.keys(gaps.noSite).length && `Events with no pi ${esc(SITES.pi)} source citation: ${Object.entries(gaps.noSite).map(([k, n]) => `<code>${esc(k)}</code> ×${n}`).join(", ")}.`,
    gaps.unpaired.length && `First and last counts differ (an extension stopped or added events): ${gaps.unpaired.map(esc).join(", ")}.`,
    gaps.viewErrors && `${gaps.viewErrors} row(s) fell back to raw data because a view failed.`,
  ].filter(Boolean);
  const banner = gaps.noLast ? `<p class="banner">Extension layer unavailable: this trace has no <code>last</code> phase.</p>` : "";
  const versionWarning = meta.piVersion && meta.piVersion !== SITES.pi
    ? `<p class="banner version-warning">This trace was recorded with pi <code>${esc(meta.piVersion)}</code>, but this page cites pi <code>${esc(SITES.pi)}</code> source. Cited lines may not match this run.</p>`
    : "";
  const gapsView = gapItems.length ? `<div class="gaps"><b>Gaps in this rendering</b><ul>${gapItems.map((g) => `<li>${g}</li>`).join("")}</ul></div>` : "";

  const promptEv = first.find((e) => e.event === "input");
  const userMsgEv = events.find((e) => e.event === "message_end" && e.data?.message?.role === "user");
  const promptRaw = promptEv?.data?.text ?? promptEv?.data?.prompt ?? (userMsgEv ? textOf(userMsgEv.data.message) : meta.record?.prompt ?? "One prompt through pi");
  const promptText = clip(promptRaw, 260);
  const lead = meta.description ?? "An agent is a small program around a large language model: it gathers context, calls the model, runs the tools the model asks for, and loops until the job is done.";
  const cwd = meta.record?.cwd ?? first.find((e) => e.event === "resources_discover")?.data?.cwd;
  const model = meta.record?.model ?? events.find((e) => e.event === "before_provider_request")?.data?.payload?.model;
  const msgCount = events.filter((e) => e.event === "message_end").length;
  const stat = (fig, cap) => `<div class="stat-item"><span class="stat-fig">${fig}</span><span class="stat-cap">${cap}</span></div>`;
  const intro = `<section class="intro-strip" aria-label="Recorded prompt and run summary">
    <div class="prompt-line-wrap">
      <div class="prompt-top-meta">
        <span class="badge badge-prompt">PROMPT</span>
        ${cwd ? `<span class="meta-chip">WORKDIR <strong>${esc(cwd)}</strong></span>` : ""}
        ${model ? `<span class="meta-chip">MODEL <strong>${esc(model)}</strong></span>` : ""}
        <span class="mono-note">${esc(meta.name ?? `pi ${SITES.pi}`)} · ${num(duration)} ms · ${num(tokens)} tokens · $${cost.toFixed(6)}</span>
      </div>
      <h1 class="prompt-sentence">${esc(promptText)}</h1>
      <p class="prompt-lead">${esc(lead)}</p>
    </div>
    <div class="summary-strip" aria-label="Run totals">
      ${stat(String(Math.max(1, events.filter((e) => e.event === "input").length)), "Prompt")}
      ${stat(String(reqCount), "Requests")}
      ${stat(String(callIds.size), "Tools")}
      ${stat(String(msgCount), "Messages")}
    </div>
  </section>`;
  const timeline = `<nav class="timeline-nav" aria-label="Harness loop stages">
    <div class="timeline-nav-head"><span class="timeline-nav-title">Harness loop · ${cards.length} stages</span><span class="mono-note">Click any stage to inspect</span></div>
    <ol class="timeline-list">
${cards.map((c, i) => `${c.loopStart ? '<li class="loop-divider" aria-hidden="true">while (true) agent loop</li>' : ""}
      <li class="tl-item"><button type="button" class="tl-btn${i === 0 ? " active" : ""}" data-panel="${i}" aria-current="${i === 0 ? "step" : "false"}">
        <span class="tl-node-col"><span class="tl-dot dot-${esc(c.stageKey)}"></span></span>
        <span class="tl-main"><span class="tl-row-top"><span class="tl-num">${String(i + 1).padStart(2, "0")}</span><span class="tl-title">${esc(c.title)}</span></span><div class="tl-signal">${esc(c.signal)}</div></span>
        <span class="tl-right">${c.ext ? '<span class="ext-dot" title="Extension hook active"></span>' : ""}<span class="badge ${c.badgeClass}">${c.badge}</span></span>
      </button></li>`).join("\n")}
    </ol>
  </nav>`;
  const hood = `<section class="hood-drawer" aria-label="Under the hood reference">
  <div class="hood-bar">
    <div class="hood-tabs" role="tablist" aria-label="Deep dive reference branches">
      <button type="button" class="hood-tab" data-hood="loop" role="tab" aria-selected="false"><span class="badge badge-run">LOOP</span><span>while (true) architecture</span></button>
      <button type="button" class="hood-tab" data-hood="context" role="tab" aria-selected="false"><span class="badge badge-plum">CONTEXT</span><span>Stateless rebuild</span></button>
      <button type="button" class="hood-tab" data-hood="extensions" role="tab" aria-selected="false"><span class="badge badge-ext">EXT</span><span>Extension hooks</span></button>
    </div>
    <a href="${esc(PI_SOURCE_URL)}" class="explore-link" target="_blank" rel="noopener noreferrer">${SOURCE_ICON}<span>Explore pi source</span></a>
  </div>
  <div class="hood-panel" data-hood-panel="loop" hidden>
    <div class="hood-copy"><h3>The agent loop</h3><p>The whole run is one <code>while</code> loop. Each pass sends the conversation to the model and inspects what came back. An answer with no tool call ends the loop; a tool call adds a message and runs again. There is no fixed limit in the harness; the model decides when the job is done.</p><div class="mono-note" style="margin-top:10px;color:var(--trace-source)">SOURCE · agent-loop.ts:188</div></div>
    <div class="trace-panel" style="--panel-accent: var(--stage-run)"><div class="trace-mono">while (true) {</div><div class="trace-mono" style="padding-left:14px">const reply = await provider.send(assembleContext(session));</div><div class="trace-mono" style="padding-left:14px">if (reply.stop_reason !== "tool_use") return reply;</div><div class="trace-mono" style="padding-left:14px">const result = await runTool(reply.tool_call);</div><div class="trace-mono" style="padding-left:14px">session.messages.push(reply, result);</div><div class="trace-mono">}</div></div>
  </div>
  <div class="hood-panel" data-hood-panel="context" hidden>
    <div class="hood-copy"><h3>Context is rebuilt from scratch</h3><p>Nothing persists on the provider's side between requests. Before the next request, pi puts the system prompt first, then the entire conversation in order (user prompt, assistant tool call, tool result), then the tool schemas.</p><div class="mono-note" style="margin-top:10px;color:var(--trace-source)">SOURCE · runner.ts:1318</div></div>
    <div class="trace-panel" style="--panel-accent: var(--stage-plum)"><div class="trace-mono">1 · SYSTEM · RESENT · system prompt</div><div class="trace-mono">2 · USER · RESENT · original prompt</div><div class="trace-mono">3 · ASSISTANT · TURN 1 · tool call</div><div class="trace-mono">4 · TOOL RESULT · TURN 1 · tool output</div><div class="trace-mono">5 · ASSISTANT · TURN 2 · final answer</div></div>
  </div>
  <div class="hood-panel" data-hood-panel="extensions" hidden>
    <div class="hood-copy"><h3>Extension hooks into the loop</h3><p>An extension is a small package of hooks that runs inside the harness around the loop: when a prompt arrives, when a tool result comes back, and when the session ends. Each hook receives the event and may pass it on, change it, or stop it.</p><div class="mono-note" style="margin-top:10px;color:var(--trace-source)">SOURCE · runner.ts:1322</div></div>
    <div class="trace-panel" style="--panel-accent: var(--stage-plum)">${extHoodList}</div>
  </div>
</section>`;
  const inner = `<article class="scenario">
  ${versionWarning}${banner}
  ${intro}
  <section class="main-grid" aria-label="Agent harness loop">
    ${timeline}
    <div class="inspector-card" aria-live="polite">${stageBlocks.join("\n")}</div>
  </section>
  ${gapsView}
  ${hood}
  <p class="meta foot">Recorded by <code>tracer/first.ts</code> and <code>tracer/last.ts</code>. Extensions run between the two in load order, so a difference between them is what those extensions changed. The tracer can't see handlers that only observe, or state an extension keeps to itself.</p>
</article>`;

  return { inner, gaps, events: first.length, stats, extSummary };
}

const CSS = `
  :root{
    --bg-page:#0c0b0d;--bg-card:#191719;--bg-panel:#211f22;--bg-scenario-selected:#2c292d;--border-scenario-selected:#939393;
    --bg-scenario-idle:#2a272b;--border-scenario-idle:#383338;--bg-replay:#2a272b;--border-replay:#3b353b;--bg-replay-hover:#332f33;
    --bg-msg:#211e22;--bg-meta:#211e21;--bg-tool:#211e20;--rule-index:#211e21;--border-card:#211e21;
    --ink-heading:#ecebea;--ink-card-title:#e6e4e4;--ink-strong:#eeeeee;--ink-body:#969196;--ink-timeline:#8e898e;
    --ink-concept:#979197;--ink-trace:#928c92;--ink-muted:#89838b;--ink-secondary:#858085;--ink-time:#888;--ink-linenum:#4b454d;
    --rust-brand:#b14d35;--rust-active:#b55339;--rust-run:#b14b35;--rust-badge:#a14a35;--bg-rust-badge:#241919;
    --rust-figure:#b6533c;--rust-provider:#b6533d;--rust-ext:#b2533d;--rust-ext-chip:#b2533c;--bg-ext-chip:#251b1b;
    --rust-bar:#b5533c;--rust-bar-hover:#a94b36;--rust-rule:#8f402d;
    --stage-session:#858085;--stage-prompt:#718c75;--stage-system:#6888a0;--stage-run:#b14b35;--stage-plum:#a06b94;
    --bg-ext-layer:#221a24;--border-ext-layer:#a06b94;
    --trace-code:#c5b5ad;--trace-msg:#d6d0d6;--trace-tool:#c9b8ae;--trace-source:#c6b5aa;--trace-json-str:#c7b6ac;
    --trace-send:#7fa877;--trace-provider-mark:#c9a227;--trace-agreed:#7d9f82;--bg-agreed:#1b2620;
    --font-sans:'Inter',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
    --font-mono:'Roboto Mono',ui-monospace,SFMono-Regular,Menlo,monospace;
  }
  *{box-sizing:border-box;margin:0;padding:0}
  html{background:var(--bg-page);color:var(--ink-body);font-family:var(--font-sans);-webkit-font-smoothing:antialiased}
  body{background:var(--bg-page);color:var(--ink-body);min-height:100vh;overflow-x:hidden;display:flex;flex-direction:column}
  /* The mockup sets no body line-height; prose blocks that have no explicit one in the mockup get a readable default here. */
  .banner,.gaps,.ext-summary,.conv-notes,.section,.loadout,.why,.tool-flow,.decision,.sys-meta,.req,.meta,.ev,.cite{line-height:1.5}
  code,pre{font-family:var(--font-mono)}
  a{color:inherit;text-decoration:none}
  button,select{font-family:inherit;background:none;border:none;color:inherit;cursor:pointer}
  button:focus-visible,select:focus-visible,a:focus-visible,summary:focus-visible{outline:1px solid var(--border-scenario-selected);outline-offset:2px}
  [hidden]{display:none !important}

  /* Top header bar */
  .top-header{position:sticky;top:0;z-index:40;background:rgba(12,11,13,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--border-card)}
  .top-header-inner{max-width:1360px;margin:0 auto;padding:12px 28px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
  .header-left{display:flex;align-items:center;gap:14px;min-width:0}
  .brand{display:inline-flex;align-items:center;gap:10px;flex-shrink:0}
  .brand-name{font-size:15px;line-height:20px;font-weight:700;color:var(--ink-heading)}
  .header-sep{width:1px;height:18px;background:var(--border-scenario-idle);flex-shrink:0}
  .header-title{font-size:14px;line-height:20px;font-weight:700;color:var(--ink-heading);letter-spacing:-.2px}
  .header-version{font-family:var(--font-mono);font-size:11.5px;line-height:16px;color:var(--ink-muted)}
  .header-right{display:flex;align-items:center;gap:12px}
  .scenario-select-wrap{position:relative;display:inline-flex;align-items:center;gap:8px}
  .scenario-select-label{font-family:var(--font-mono);font-size:11px;line-height:14px;letter-spacing:.4px;text-transform:uppercase;color:var(--ink-muted)}
  .scenario-select{appearance:none;-webkit-appearance:none;background:var(--bg-scenario-idle);border:1px solid var(--border-scenario-idle);border-radius:6px;padding:7px 32px 7px 12px;font-size:13px;line-height:18px;color:var(--ink-heading);transition:border-color 150ms ease,background-color 150ms ease}
  .scenario-select:hover{background:var(--bg-scenario-selected);border-color:var(--border-scenario-selected)}
  .scenario-select option{background:var(--bg-card);color:var(--ink-heading)}
  .select-caret{position:absolute;right:10px;pointer-events:none;color:var(--ink-muted);display:inline-flex}

  .workspace{width:100%;max-width:1360px;margin:0 auto;padding:20px 28px 20px;flex:1;min-height:0;display:flex;flex-direction:column}
  article.scenario{display:flex;flex-direction:column;flex:1;min-height:0}
  article.scenario[hidden]{display:none}

  /* Intro strip */
  .intro-strip{display:grid;grid-template-columns:1fr auto;gap:16px 24px;align-items:center;padding:14px 18px;background:var(--bg-card);border:1px solid var(--border-card);border-radius:8px}
  .prompt-line-wrap{min-width:0}
  .prompt-top-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px}
  .prompt-sentence{font-size:16px;line-height:22px;font-weight:700;color:var(--ink-card-title)}
  .prompt-lead{margin-top:4px;font-size:13px;line-height:19px;color:var(--ink-concept)}
  .summary-strip{display:flex;align-items:center;gap:18px;padding-left:20px;border-left:1px solid var(--rule-index);flex-shrink:0}
  .stat-item{display:flex;flex-direction:column;align-items:flex-start}
  .stat-fig{font-size:18px;line-height:22px;font-weight:700;color:var(--rust-figure)}
  .stat-cap{font-family:var(--font-mono);font-size:10.5px;line-height:14px;color:var(--ink-muted);text-transform:uppercase;letter-spacing:.3px}

  .badge{display:inline-flex;align-items:center;padding:2px 6px;border-radius:3px;font-size:10.5px;line-height:14px;font-weight:700;letter-spacing:.45px;text-transform:uppercase;flex-shrink:0;white-space:nowrap;color:var(--ink-body)}
  .badge-prompt{color:var(--ink-muted);background:var(--bg-meta)}
  .badge-session{color:var(--stage-session);background:var(--bg-meta)}
  .badge-user{color:var(--stage-prompt);background:#1b221c}
  .badge-system{color:var(--stage-system);background:#1a2026}
  .badge-run{color:var(--rust-badge);background:var(--bg-rust-badge)}
  .badge-plum{color:var(--stage-plum);background:var(--bg-ext-layer)}
  .badge-ext{color:var(--rust-ext-chip);background:var(--bg-ext-chip)}
  .badge.ext-badge{color:var(--stage-plum);background:var(--bg-ext-layer)}
  .mono-note{font-family:var(--font-mono);font-size:11px;line-height:15px;color:var(--ink-muted)}
  .meta-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:4px;background:var(--bg-meta);font-family:var(--font-mono);font-size:11px;line-height:15px;color:var(--ink-muted);max-width:100%;overflow:hidden;text-overflow:ellipsis}
  .meta-chip strong{font-weight:400;color:var(--trace-code)}

  /* Master-detail grid */
  .main-grid{margin-top:16px;display:grid;grid-template-columns:minmax(360px,440px) 1fr;grid-template-rows:minmax(0,1fr);gap:18px;align-items:stretch;flex:1;min-height:0;max-height:640px}
  .timeline-nav{background:var(--bg-card);border:1px solid var(--border-card);border-radius:8px;padding:12px 12px 14px;display:flex;flex-direction:column;height:100%;min-height:0}
  .timeline-nav-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 6px 10px;margin-bottom:6px;border-bottom:1px solid var(--rule-index)}
  .timeline-nav-title{font-family:var(--font-mono);font-size:11px;line-height:14px;letter-spacing:.4px;text-transform:uppercase;color:var(--ink-body)}
  .timeline-list{position:relative;list-style:none;display:flex;flex-direction:column;gap:3px;flex:1;min-height:0;overflow-y:auto;padding-right:4px;scrollbar-width:thin;scrollbar-color:var(--border-scenario-idle) transparent}
  .timeline-list::-webkit-scrollbar{width:6px;height:6px}
  .timeline-list::-webkit-scrollbar-thumb{background:var(--border-scenario-idle);border-radius:3px}
  .timeline-list::-webkit-scrollbar-track{background:transparent}
  .timeline-list::before{content:'';position:absolute;left:20px;top:18px;bottom:18px;width:1px;background:var(--border-scenario-idle);pointer-events:none}
  .loop-divider{display:flex;align-items:center;gap:8px;padding:5px 8px 3px 34px;font-family:var(--font-mono);font-size:10px;line-height:13px;letter-spacing:.5px;text-transform:uppercase;color:var(--rust-run)}
  .loop-divider::after{content:'';flex:1;height:1px;background:rgba(177,75,53,.35)}
  .tl-item{position:relative}
  .tl-btn{width:100%;text-align:left;display:grid;grid-template-columns:28px minmax(0,1fr) 80px;align-items:center;gap:10px;padding:8px 10px 8px 6px;border-radius:6px;border:1px solid transparent;transition:background-color 140ms ease,border-color 140ms ease}
  .tl-btn:hover{background:var(--bg-panel)}
  .tl-btn.active{background:var(--bg-scenario-selected);border-color:var(--border-scenario-selected)}
  .tl-node-col{display:flex;align-items:center;justify-content:center;position:relative;z-index:2}
  .tl-dot{width:12px;height:12px;border-radius:50%;background:var(--bg-card);border:2px solid var(--dot-color,var(--stage-session));display:flex;align-items:center;justify-content:center;transition:transform 140ms ease}
  .tl-dot::after{content:'';width:4px;height:4px;border-radius:50%;background:var(--dot-color,var(--stage-session))}
  .dot-session,.dot-settle,.dot-shutdown,.dot-other{--dot-color:var(--stage-session)}
  .dot-input{--dot-color:var(--stage-prompt)}
  .dot-system{--dot-color:var(--stage-system)}
  .dot-agent_start{--dot-color:var(--stage-run)}
  .dot-context,.dot-request,.dot-model,.dot-tools,.dot-loop{--dot-color:var(--stage-plum)}
  .tl-btn.active .tl-dot{transform:scale(1.15)}
  .tl-main{min-width:0}
  .tl-row-top{display:grid;grid-template-columns:18px minmax(0,1fr);align-items:center;gap:7px}
  .tl-num{font-family:var(--font-mono);font-size:10.5px;line-height:14px;color:var(--ink-muted)}
  .tl-title{font-size:13px;line-height:17px;font-weight:700;color:var(--ink-card-title);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tl-btn.active .tl-title{color:var(--ink-heading)}
  .tl-signal{margin-top:2px;font-family:var(--font-mono);font-size:11px;line-height:15px;color:var(--ink-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tl-btn.active .tl-signal{color:var(--trace-code)}
  .tl-right{display:flex;align-items:center;justify-content:flex-end;gap:6px;width:80px;flex-shrink:0}
  .ext-dot{width:7px;height:7px;border-radius:50%;background:var(--stage-plum);box-shadow:0 0 0 2px rgba(160,107,148,.25)}

  /* Inspector */
  .inspector-card{background:var(--bg-card);border:1px solid var(--border-card);border-radius:8px;padding:20px 22px;height:100%;min-height:0;overflow-y:auto;display:flex;flex-direction:column;scrollbar-width:thin;scrollbar-color:var(--border-scenario-idle) transparent}
  .inspector-card::-webkit-scrollbar{width:6px;height:6px}
  .inspector-card::-webkit-scrollbar-thumb{background:var(--border-scenario-idle);border-radius:3px}
  .inspector-card::-webkit-scrollbar-track{background:transparent}
  .stage{display:flex;flex-direction:column;flex:1}
  .stage[hidden]{display:none !important}
  .inspector-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding-bottom:14px;border-bottom:1px solid var(--rule-index)}
  .inspector-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
  .inspector-title{font-size:22px;line-height:27px;font-weight:700;letter-spacing:-.4px;color:var(--ink-heading)}
  .inspector-title.s-agent_start{color:var(--rust-run)}
  .step-nav{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
  .step-btn{display:inline-flex;align-items:center;gap:5px;padding:6px 10px;border-radius:5px;background:var(--bg-replay);border:1px solid var(--border-replay);font-family:var(--font-mono);font-size:11px;line-height:14px;color:var(--ink-body);transition:border-color 140ms ease,color 140ms ease,background-color 140ms ease}
  .step-btn:hover:not(:disabled){background:var(--bg-replay-hover);border-color:var(--border-scenario-selected);color:var(--ink-heading)}
  .step-btn:disabled{opacity:.35;cursor:default}
  .hooks{margin-left:0;margin-top:8px;display:inline-flex;gap:5px;flex-wrap:wrap;color:var(--stage-plum);font-size:11px}
  .hooks code{background:var(--bg-ext-layer);border-radius:3px;padding:1px 4px;color:var(--stage-plum)}
  .stem{margin-top:6px}
  .layer-section{margin-top:16px}
  .layer-label{font-family:var(--font-mono);font-size:10.5px;line-height:14px;letter-spacing:.45px;text-transform:uppercase;color:var(--ink-muted);margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .concept-prose{padding:12px 14px;border-radius:6px;background:rgba(33,31,34,.45);border:1px solid var(--rule-index)}
  .concept-heading{font-size:15px;line-height:21px;font-weight:700;color:var(--ink-heading)}
  .concept-body{margin-top:6px;font-size:13.5px;line-height:20px;color:var(--ink-concept)}

  /* Trace content: one .trace-panel per stage (mockup), holding msg-row style blocks */
  .trace-panel{display:flex;flex-direction:column;gap:10px;background:var(--bg-panel);border-radius:6px;padding:14px 16px;border-left:2px solid var(--panel-accent,var(--stage-session));min-width:0}
  .request-block,.reply,.toolcall,.decision,.sys-meta,.loadout,.ctx-row,.prompt{background:var(--bg-msg);border-radius:5px;padding:11px 13px;margin:0;min-width:0}
  .prompt{color:var(--trace-msg);white-space:pre-wrap;font-size:13px;line-height:19px}
  .req{font-weight:700;margin:0 0 8px;color:var(--ink-heading);font-size:13px}
  .meta{color:var(--ink-muted);font-size:12px}
  .mchips,.tchips,.chip-row{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}
  .mchip,.tchip{display:inline-block;padding:3px 8px;border-radius:4px;background:var(--bg-tool);font-family:var(--font-mono);font-size:11.5px;line-height:16px;color:var(--trace-tool);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .mchip.new{background:var(--bg-ext-layer);color:var(--stage-plum)}
  .mchip .mprev{color:var(--ink-muted)}
  .mchip.new .mprev{color:var(--stage-plum)}
  .mchip b{color:var(--ink-heading);margin-right:.15rem;font-weight:400}
  .tchip.ext{background:var(--bg-ext-layer);color:var(--stage-plum)}
  .ctx-grid{display:flex;flex-direction:column;gap:10px}
  .ctx-row .meta{margin-left:.35rem}
  .conv-notes{margin:8px 0 0;padding-left:1.2rem;font-size:12.5px;color:var(--ink-body)}
  .decision{font-size:13px;line-height:19px;color:var(--trace-msg)}
  .reply-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}
  .reply-text,.tool-result,.msg-content{margin:6px 0 0;white-space:pre-wrap;max-height:18rem;overflow:auto;color:var(--trace-msg);font-size:12px;line-height:19px}
  .toolcall.blocked{background:var(--bg-ext-layer)}
  .tool-head{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
  .tool-head .args{color:var(--trace-code);font-size:12px}
  .tool-name{color:var(--trace-tool);font-size:12.5px}
  .tool-flow{font-size:12px;color:var(--ink-muted);margin:.35rem 0}
  .tool-result{background:var(--bg-panel);border-radius:5px;padding:11px 13px;margin:8px 0 0;font-size:12px}
  .status-ok{border-color:var(--trace-agreed);color:var(--trace-agreed);background:var(--bg-agreed)}
  .status-error,.status-blocked{border-color:var(--stage-plum);color:var(--stage-plum);background:var(--bg-ext-layer)}
  .stop-toolUse{border-color:var(--rust-badge);color:var(--rust-badge);background:var(--bg-rust-badge)}
  .stop-stop{border-color:var(--trace-agreed);color:var(--trace-agreed);background:var(--bg-agreed)}
  .msg{border:1px solid var(--border-card);margin:.4rem 0;padding:.45rem .6rem;border-radius:5px;background:var(--bg-msg)}
  .msg.new{border-color:var(--stage-plum);background:var(--bg-ext-layer)}
  .msg pre,.section pre{white-space:pre-wrap;margin:.25rem 0;max-height:16rem;overflow:auto;font-size:11.5px;line-height:18px;color:var(--trace-msg)}
  .role{font-weight:600;color:var(--ink-heading);font-size:12px}
  .section{margin:.3rem 0 .3rem .2rem;font-size:12.5px}
  .section summary{cursor:pointer;color:var(--ink-body)}
  .section.ext>summary{color:var(--stage-plum);font-weight:600}
  .sys-meta{font-size:13px;color:var(--ink-body)}
  .ext-text{color:var(--stage-plum);font-weight:600}
  .loadout{border-collapse:separate;border-spacing:0;font-size:12.5px;color:var(--ink-body);width:100%}
  .loadout th{text-align:left;padding:3px 12px 3px 0;color:var(--ink-muted);font-weight:700;vertical-align:top;white-space:nowrap}
  .loadout td{padding:3px 0;overflow-wrap:anywhere}
  .hood-drawer{margin-top:16px;background:var(--bg-card);border:1px solid var(--border-card);border-radius:8px;padding:12px 16px;flex-shrink:0}
  .hood-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .hood-tabs{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .hood-tab{display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:5px;background:var(--bg-panel);border:1px solid var(--border-scenario-idle);font-size:12.5px;line-height:17px;color:var(--ink-body);transition:border-color 140ms ease,color 140ms ease,background-color 140ms ease}
  .hood-tab:hover{border-color:var(--border-scenario-selected);color:var(--ink-heading)}
  .hood-tab.active{background:var(--bg-scenario-selected);border-color:var(--border-scenario-selected);color:var(--ink-heading)}
  .explore-link{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:5px;background:var(--rust-bar);color:var(--bg-page);font-size:12.5px;line-height:17px;font-weight:700;transition:background-color 140ms ease}
  .explore-link:hover{background:var(--rust-bar-hover)}
  .hood-panel{margin-top:14px;padding-top:14px;border-top:1px solid var(--rule-index);display:grid;grid-template-columns:320px 1fr;gap:20px;align-items:start}
  .hood-copy{font-size:13px;line-height:20px;color:var(--ink-body)}
  .hood-copy h3{font-size:15px;line-height:20px;font-weight:700;color:var(--ink-heading);margin-bottom:6px}
  .trace-mono{font-family:var(--font-mono);font-size:11.5px;line-height:18px;color:var(--trace-code);overflow-wrap:anywhere}
  .hood-ext-list{margin:0;padding-left:1.1rem;font-family:var(--font-mono);font-size:11.5px;line-height:18px;color:var(--trace-code)}
  .hood-ext-list li+li{margin-top:6px}
  .hood-ext-list code{color:var(--stage-plum)}
  .hood-ext-list p{margin:0}
  .ext-layer{margin-top:14px;padding:12px 14px;border-radius:6px;background:var(--bg-ext-layer);border:1px solid rgba(160,107,148,.35);border-left:2px solid var(--stage-plum)}
  .ext-layer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px}
  .ext-layer-tag{font-family:var(--font-mono);font-size:10.5px;line-height:14px;letter-spacing:.4px;text-transform:uppercase;color:var(--stage-plum);min-width:0;overflow-wrap:anywhere}
  .ext-layer-body{font-family:var(--font-mono);font-size:12px;line-height:18px;color:var(--trace-msg)}
  .ext-layer-body ul{margin:4px 0 0;padding-left:1.2rem}
  .source-branch{margin-top:auto;padding-top:16px}
  .evs{margin:0}
  .evs>summary::-webkit-details-marker{display:none}
  .source-toggle-left{display:inline-flex;align-items:center;gap:8px;min-width:0}
  .evs:not([open]) .when-open,.evs[open] .when-closed{display:none}
  .evs[open]>summary{margin-bottom:8px}
  .evs>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:6px;background:var(--bg-meta);border:1px solid var(--border-card);font-family:var(--font-mono);font-size:12px;line-height:16px;color:var(--trace-source);transition:border-color 140ms ease,background-color 140ms ease}
  .evs>summary:hover{border-color:var(--border-scenario-idle);background:var(--bg-panel)}
  .ev{border-left:2px solid var(--border-scenario-idle);margin:.4rem 0;padding:.25rem .65rem}
  .ev>summary{cursor:pointer;display:flex;gap:.55rem;align-items:baseline;flex-wrap:wrap}
  .seq{color:var(--ink-muted);width:4.5rem;text-align:right;font-size:11px;flex:none}
  .sum{color:var(--ink-body);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
  .why{margin:.4rem 0;color:var(--ink-muted);font-size:12.5px}
  .cite>summary{cursor:pointer;font-size:11.5px;color:var(--ink-body);margin:.3rem 0}
  pre.src{background:#131114;border:1px solid var(--rule-index);border-radius:6px;padding:12px 14px;overflow:auto;white-space:pre;font-size:11.5px;line-height:18px;color:var(--trace-code);max-height:22rem}
  .code-ln{display:inline-block;min-width:4ch;text-align:right;color:var(--ink-linenum);user-select:none;margin-right:12px}
  .hit{background:rgba(201,162,39,.28);color:var(--ink-heading);display:inline-block;min-width:100%}
  .raw pre{max-height:20rem;overflow:auto;background:#131114;border:1px solid var(--rule-index);padding:.5rem;font-size:11px;line-height:17px;color:var(--trace-code)}
  .banner,.gaps{border:1px solid var(--border-scenario-idle);background:var(--bg-card);padding:.6rem .8rem;margin:.75rem 0;border-radius:6px;font-size:12.5px;color:var(--ink-body)}
  .banner{border-color:var(--rust-rule)}
  .gaps ul{margin:.3rem 0 0;padding-left:1.2rem}
  .foot{margin-top:12px;font-family:var(--font-mono);font-size:11px;line-height:17px;color:var(--ink-muted);flex-shrink:0}

  @media (min-width:981px){
    html,body{height:100%}
    body{height:100vh;min-height:0;overflow-y:auto;overflow-x:hidden}
    .workspace{overflow:visible}
    .main-grid{min-height:max(340px,min(540px,calc(100vh - 360px)))}
  }
  @media (max-width:980px){
    .intro-strip{grid-template-columns:1fr}
    .summary-strip{padding-left:0;padding-top:12px;border-left:none;border-top:1px solid var(--rule-index)}
    .main-grid{grid-template-columns:1fr;grid-template-rows:auto;max-height:none;flex:none}
    .timeline-nav,.inspector-card{height:auto;min-height:0;overflow:visible}
    .timeline-list{overflow:visible;padding-right:0}
    .hood-panel{grid-template-columns:1fr}
  }
  @media (max-width:600px){
    .top-header-inner{padding:10px 16px}
    .workspace{padding:14px 16px 36px}
    .header-sep,.header-version{display:none}
  }
`;

const selectHtml = (options) => `<div class="scenario-select-wrap">
  <label for="scenarioSelect" class="scenario-select-label">Scenario</label>
  <select id="scenarioSelect" class="scenario-select" aria-label="Select recorded scenario">${options}</select>
  <span class="select-caret" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
</div>`;

const topHeader = (select = "") => `<header class="top-header">
  <div class="top-header-inner">
    <div class="header-left">
      <a href="#top" class="brand">
        <svg width="26" height="26" viewBox="0 0 30 30" fill="none" aria-hidden="true"><circle cx="15" cy="15" r="15" fill="#b14d35"/><path d="M5 9.5L24 15L5 20.5" stroke="#191719" stroke-width="1.6"/><line x1="4" y1="15" x2="24" y2="15" stroke="#191719" stroke-width="1.6"/></svg>
        <span class="brand-name">pi-slices</span>
      </a>
      <span class="header-sep" aria-hidden="true"></span>
      <span class="header-title">How a coding agent works</span>
      <span class="header-version">pi ${esc(SITES.pi)}</span>
    </div>
    <div class="header-right">${select}</div>
  </div>
</header>`;

const shell = (body, script = "", select = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>How a coding agent works — pi ${esc(SITES.pi)} interactive trace</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Roboto+Mono:wght@400&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
${topHeader(select)}
<main class="workspace" id="top">
${body}
</main>
${script ? `<script>${script}</script>` : ""}</body></html>`;

const APP_SCRIPT = `
(() => {
  const articles = [...document.querySelectorAll("article.scenario")];
  const select = document.getElementById("scenarioSelect");
  function activate(article, idx) {
    if (!article) return;
    const buttons = [...article.querySelectorAll(".tl-btn")];
    const panels = [...article.querySelectorAll(".stage[data-panel]")];
    if (!buttons.length) return;
    const i = Math.max(0, Math.min(idx, buttons.length - 1));
    buttons.forEach((b, n) => {
      b.classList.toggle("active", n === i);
      b.setAttribute("aria-current", n === i ? "step" : "false");
    });
    panels.forEach((p, n) => { p.hidden = n !== i; });
  }
  function activeArticle() { return articles.find((a) => !a.hidden) || articles[0]; }
  function showScenario(id) {
    const match = articles.find((a) => a.dataset.scenario === id);
    if (!match) return;
    articles.forEach((a) => { a.hidden = a !== match; });
    if (select) select.value = match.dataset.scenario;
    try { history.replaceState(null, "", "#" + match.dataset.scenario); } catch (_) {}
    activate(match, 0);
  }
  if (select) select.addEventListener("change", () => showScenario(select.value));
  document.addEventListener("click", (ev) => {
    const hoodTab = ev.target.closest(".hood-tab");
    if (hoodTab) {
      const article = hoodTab.closest("article.scenario");
      const target = hoodTab.dataset.hood;
      const wasActive = hoodTab.classList.contains("active");
      article.querySelectorAll(".hood-tab").forEach((t) => {
        const match = !wasActive && t === hoodTab;
        t.classList.toggle("active", match);
        t.setAttribute("aria-selected", String(match));
      });
      article.querySelectorAll(".hood-panel").forEach((p) => {
        p.hidden = wasActive || p.dataset.hoodPanel !== target;
      });
      return;
    }
    const tl = ev.target.closest(".tl-btn");
    if (tl) { activate(tl.closest("article.scenario"), Number(tl.dataset.panel)); return; }
    const step = ev.target.closest(".step-btn");
    if (step) {
      const article = step.closest("article.scenario");
      const cur = [...article.querySelectorAll(".tl-btn")].findIndex((b) => b.classList.contains("active"));
      activate(article, cur + Number(step.dataset.step));
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(ev.target.tagName)) return;
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(ev.key)) return;
    const article = activeArticle();
    if (!article) return;
    const cur = [...article.querySelectorAll(".tl-btn")].findIndex((b) => b.classList.contains("active"));
    activate(article, cur + (ev.key === "ArrowDown" || ev.key === "ArrowRight" ? 1 : -1));
  });
  if (select) {
    const h = location.hash.slice(1);
    const initial = articles.find((a) => a.dataset.scenario === h);
    if (initial) showScenario(initial.dataset.scenario);
    else activate(activeArticle(), 0);
  } else {
    activate(activeArticle(), 0);
  }
})();
`;

export function render(records, meta = {}) {
  const { inner, gaps, events } = scenarioBody(records, meta);
  const article = inner.replace('<article class="scenario">', '<article class="scenario" data-scenario="single">');
  const html = shell(article, APP_SCRIPT);
  return { html, gaps, events };
}

export function renderExplorer(scenarios) {
  const rendered = scenarios.map((s, i) => {
    const { inner, gaps, events } = scenarioBody(s.records, s);
    return { id: s.id ?? `s${i}`, name: s.name ?? s.id ?? `Run ${i + 1}`, inner, gaps, events };
  });
  const options = rendered.map((s, i) => `<option value="${esc(s.id)}"${i === 0 ? " selected" : ""}>${esc(s.name)}</option>`).join("");
  const articles = rendered.map((s, i) =>
    s.inner.replace('<article class="scenario">', `<article class="scenario" data-scenario="${esc(s.id)}"${i ? " hidden" : ""}>`)).join("\n");
  const html = shell(articles, APP_SCRIPT, selectHtml(options));
  return { html, gaps: rendered.map(({ id, gaps, events }) => ({ id, gaps, events })) };
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
const load = (p) => {
  const { records, meta } = parseTrace(readFileSync(p, "utf8"));
  return { records, meta };
};
if (isMain()) {
  const args = process.argv.slice(2);
  const gapCount = (g) => (Object.values(g.unmapped).reduce((a, b) => a + b, 0)) + Object.keys(g.noSite).length + g.unpaired.length + g.viewErrors + (g.noLast ? 1 : 0);
  if (args[0] === "--explorer") {
    const [, manifestPath, outPath] = args;
    if (!manifestPath || !outPath) throw new Error("usage: node render/trace-to-html.mjs --explorer <scenarios.json> <out.html>");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const base = dirname(resolve(manifestPath));
    const scenarios = manifest.map((s) => {
      const { records, meta } = load(resolve(base, s.trace));
      return { ...s, records, piVersion: meta.piVersion };
    });
    const { html, gaps } = renderExplorer(scenarios);
    writeFileSync(outPath, html);
    for (const g of gaps) if (gapCount(g.gaps)) console.warn(`${g.id}: gaps: ${gapCount(g.gaps)}`);
    console.log(`wrote ${outPath} (${scenarios.length} scenarios)`);
  } else {
    const [inPath, outPath] = args;
    if (!inPath || !outPath) throw new Error("usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>");
    const { records, meta } = load(inPath);
    const { html, gaps, events } = render(records, meta);
    writeFileSync(outPath, html);
    if (gapCount(gaps)) console.warn(`gaps: ${gapCount(gaps)}`);
    console.log(`wrote ${outPath} (${events} events)`);
  }
}
