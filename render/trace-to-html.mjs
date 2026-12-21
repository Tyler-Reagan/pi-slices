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
    `<span class="${from + i === line ? "hit" : ""}">${String(from + i).padStart(5)}  ${esc(t)}</span>`).join("\n");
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
    concept: "Pi starts the session and loads its loadout: built-in tools, commands, skills, and any extensions. It discovers AGENTS.md context files, skills, and prompt templates, then asks extensions for more through resources_discover." },
  input: { n: 2, title: "Your prompt arrives", hooks: ["input"],
    concept: "This is the first hook. An extension can rewrite your text or handle it itself. What pi runs on is the text after this hook." },
  system: { n: 3, title: "System prompt is built", hooks: ["before_agent_start"],
    concept: "Pi assembles the system message from parts: preamble, tool docs, rules, model info, cwd. Every request carries it. Extensions can add sections or replace it at before_agent_start." },
  agent_start: { n: 4, title: "Agent run begins", hooks: ["agent_start"],
    concept: "Pi starts one agent run. The turn loop below repeats until a reply has no tool calls and nothing is queued." },
  context: { n: 5, title: "Context assembly", hooks: ["context", "context_with_system"],
    concept: "The model has no memory between requests: pi rebuilds the conversation list every turn. context sees all messages except system; context_with_system sees the full transcript. Extensions can add, remove, or rewrite messages." },
  request: { n: 6, title: "Provider request", hooks: ["before_provider_request"],
    concept: "Pi converts its internal messages into the provider's format and builds the payload: system message, whole history, tool schemas, request settings. before_provider_request can replace the payload." },
  model: { n: 7, title: "Model replies", hooks: [],
    concept: "The model reads only this payload and has no state of its own. Its reply is a message plus a stop reason. If it asks for tool calls, the loop continues." },
  tools: { n: 8, title: "Tools run", hooks: ["tool_call", "tool_result"],
    concept: "Pi runs each tool call. tool_call can patch or block a call before it runs; tool_result can rewrite the result. Results become messages for the next request." },
  loop: { n: 9, title: "Turn ends · loop decision", hooks: ["turn_end", "agent_before_settle"],
    concept: "A tool call makes pi run another turn, resending the whole history plus the new messages. turn_end and agent_before_settle let extensions add entries or ask pi to continue." },
  settle: { n: 10, title: "Pi settles", hooks: [],
    concept: "No tool calls and no queued messages: the loop exits and pi goes idle. Nothing continues until the next prompt." },
  shutdown: { n: 11, title: "Session ends", hooks: ["session_shutdown"],
    concept: "The session shuts down; extensions get a last event to clean up." },
};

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

  const noteHtml = (e, ext) => `<div class="ext-layer"><b>Extension layer</b> at <code>${esc(e.event)}</code> — ${
    ext.stopped
      ? "the last tracer never saw this event, so an extension stopped it here (blocked the call or handled the input)."
      : `changed this hook:<ul>${ext.detail}</ul>`}</div>`;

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

  const anchored = new Set();
  const stageCard = (stageKey, evs, opts = {}) => {
    const meta = STAGE_META[stageKey] ?? { title: stageKey === "other" ? "Other events" : stageKey, hooks: [], concept: "" };
    const stageEvs = stageKey === "system" ? [...evs, ...bakedSystemMsgs(evs.find((x) => x.event === "before_agent_start"))] : evs;
    const notes = stageEvs.map((e) => ({ e, ext: extFor(e, pairOf(e), DESCRIPTORS[e.event]) })).filter((x) => x.ext);
    let visual = "";
    try { visual = opts.visual ?? stageVisual(stageKey, stageEvs); }
    catch (err) { visual = `<p class="why">Couldn't draw this step: <code>${esc(err.message)}</code>.</p>`; }
    // A request row's source block should not print the payload a second time.
    const eventHtml = stageEvs.map((e) => eventBlock(e, e.event === "before_provider_request" ? { body: "" } : {})).join("");
    const anchorId = opts.anchor && !anchored.has(stageKey) ? (anchored.add(stageKey), `stage-${stageKey}`) : null;
    return `<section class="stage s-${stageKey}"${anchorId ? ` id="${anchorId}"` : ""}>
  <header class="stage-head">
    <span class="step">${meta.n ?? "·"}</span>
    <h3>${meta.title}</h3>
    ${meta.hooks.length ? `<span class="hooks">${meta.hooks.map((h) => `<code>${esc(h)}</code>`).join(" ")}</span>` : ""}
    ${notes.length ? '<span class="badge ext-badge">extension changed this</span>' : ""}
  </header>
  <p class="concept">${esc(meta.concept)}</p>
  ${visual}
  ${notes.map(({ e, ext }) => noteHtml(e, ext)).join("\n  ")}
  ${stageEvs.length ? `<details class="evs"><summary>Events &amp; pi source (${stageEvs.length})</summary>${eventHtml}</details>` : ""}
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
  for (const r of runs(pre)) stageBlocks.push(stageCard(r.stage, r.evs, { anchor: true }));

  for (const t of turns) {
    const byStage = {};
    for (const e of t.evs) (byStage[eventStage(e)] ??= []).push(e);
    const parts = [];
    for (const s of STAGE_ORDER) {
      if (s === "loop") {
        const evs = [t.start, ...(byStage.loop ?? [])];
        parts.push(stageCard("loop", evs, { anchor: true }));
      } else if (byStage[s]?.length) {
        parts.push(stageCard(s, byStage[s], { anchor: true }));
      }
    }
    // Any event the fixed order missed still renders.
    for (const [s, evs] of Object.entries(byStage)) if (!STAGE_ORDER.includes(s)) parts.push(stageCard(s, evs, { anchor: true }));
    stageBlocks.push(`<div class="turn"><h2 class="turn-head"><span class="turn-no">Turn ${t.index}</span></h2>${parts.join("\n")}</div>`);
  }

  for (const r of runs(post)) stageBlocks.push(stageCard(r.stage, r.evs, { anchor: true }));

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

  // ---- The interactive harness map ----
  const extStages = new Set();
  for (const e of events) if (extFor(e, pairOf(e), DESCRIPTORS[e.event])) extStages.add(eventStage(e));
  const mapSvg = (() => {
    const boxW = 136, boxH = 54, y1 = 30, y2 = 170;
    const box = (x, y, title, lines, stage) => {
      const ext = extStages.has(stage);
      const cx = x + boxW / 2;
      const hookText = lines.map((l, i) => `<text class="map-hook" x="${cx}" y="${y + boxH + 16 + i * 12}" text-anchor="middle">${esc(l)}</text>`).join("");
      const inner = `<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="9" class="map-box${ext ? " map-ext" : ""}"/>
  <text class="map-title" x="${cx}" y="${y + 32}" text-anchor="middle">${esc(title)}</text>
  ${ext ? `<circle cx="${x + boxW - 8}" cy="${y + 8}" r="6" class="map-dot"><title>An extension changed this step in this run</title></circle>` : ""}
  ${hookText}`;
      // A box whose stage has no card in this run (e.g. no tool calls) must not leave a dead anchor.
      return anchored.has(stage) ? `<a href="#stage-${stage}">${inner}</a>` : inner;
    };
    const arrow = (x1, y1a, x2, y2a) => `<line x1="${x1}" y1="${y1a}" x2="${x2}" y2="${y2a}" class="map-arrow" marker-end="url(#arr)"/>`;
    return `<svg class="harness-map" viewBox="0 0 920 290" role="img" aria-label="Pi harness flow">
<defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#64748b"/></marker></defs>
${box(8, y1, "Your prompt", ["input"], "input")}
${box(172, y1, "System prompt", ["before_agent_start"], "system")}
${box(336, y1, "Context", ["context", "context_with_system"], "context")}
${box(500, y1, "Provider request", ["before_provider_request"], "request")}
${box(664, y1, "Model", ["no rewrite hook"], "model")}
${arrow(144, y1 + 27, 172, y1 + 27)}${arrow(308, y1 + 27, 336, y1 + 27)}${arrow(472, y1 + 27, 500, y1 + 27)}${arrow(636, y1 + 27, 664, y1 + 27)}
${box(664, y2, "Run tools", ["tool_call", "tool_result"], "tools")}
${box(480, y2, "Turn end · loop", ["turn_end", "agent_before_settle"], "loop")}
${box(300, y2, "Pi settles", ["agent_settled", "session_shutdown"], "settle")}

<line x1="732" y1="${y1 + boxH}" x2="732" y2="${y2}" class="map-arrow" marker-end="url(#arr)"/>
<text class="map-label" x="742" y="130">tool calls</text>
<path d="M668,84 C668,132 598,132 584,168" class="map-arrow" marker-end="url(#arr)"/>
<text class="map-label" x="570" y="128" text-anchor="end">no tool calls</text>
<line x1="664" y1="197" x2="618" y2="197" class="map-arrow" marker-end="url(#arr)"/>
<text class="map-label" x="642" y="188" text-anchor="middle">results</text>
<line x1="480" y1="197" x2="438" y2="197" class="map-arrow" marker-end="url(#arr)"/>
<text class="map-label" x="442" y="188">done</text>
<path d="M548,170 V140 H468 V90" class="map-arrow" marker-end="url(#arr)"/>
<text class="map-label" x="464" y="132" text-anchor="end">↻ next turn: the whole history is resent, plus new messages</text>
</svg>`;
  })();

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

  const inner = `<article class="scenario">
  <header class="scenario-head">
    <h2>${esc(meta.name ?? "One prompt through pi " + SITES.pi)}</h2>
    ${meta.description ? `<p class="desc">${esc(meta.description)}</p>` : ""}
    ${versionWarning ? `${versionWarning}\n    ` : ""}${stats}
    <div class="ext-summary"><b>Extension layer</b>${extSummary}</div>
  </header>
  ${banner}
  <section class="map-wrap">
    <div class="map-head"><b>The harness map</b> <span class="meta">Click a step to jump to it in the run. Purple labels are extension hooks; a purple step is one an extension changed in this run.</span></div>
    ${mapSvg}
    <p class="map-caption">Before the loop, <code>session_start</code> loads tools, commands, skills, and extensions. After it, pi settles and <code>session_shutdown</code> fires. <code>agent_start</code> starts the run.</p>
  </section>
  <div class="run">${stageBlocks.join("\n")}</div>
  ${gapsView}
  <p class="meta foot">Recorded by <code>tracer/first.ts</code> and <code>tracer/last.ts</code>. Extensions run between the two in load order, so a difference between them is what those extensions changed. The tracer can't see handlers that only observe, or state an extension keeps to itself.</p>
</article>`;

  return { inner, gaps, events: first.length, stats, extSummary };
}

const CSS = `
*{box-sizing:border-box}
body{font:15px/1.5 system-ui,-apple-system,sans-serif;max-width:1120px;margin:0 auto;padding:1.5rem 1rem 4rem;color:#1e293b;background:#fff}
code,pre{font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
h1{font-size:1.7rem;margin:.2rem 0 .3rem}
a{color:#2563eb}
.page-head{border-bottom:1px solid #e2e8f0;padding-bottom:1rem;margin-bottom:1rem}
.lede{max-width:760px;color:#475569;margin:.3rem 0 .7rem}
.legend{display:flex;flex-wrap:wrap;gap:.8rem;font-size:12px;color:#475569;margin:.5rem 0}
.legend span{display:inline-flex;align-items:center;gap:.35rem}
.sw{display:inline-block;width:12px;height:12px;border-radius:3px;border:1px solid #cbd5e1;background:#f8fafc}
.sw.ext{background:#f7f0fb;border-color:#7a2ca0}
.sw.hook{background:none;border:none;color:#7a2ca0;font-weight:700;width:auto;height:auto;font-size:11px;font-style:normal}
.tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin:.8rem 0 0}
.scenario-tab{border:1px solid #cbd5e1;background:#f8fafc;color:#1e293b;padding:.4rem .85rem;border-radius:999px;cursor:pointer;font:inherit;font-size:13px}
.scenario-tab.active{background:#7a2ca0;border-color:#7a2ca0;color:#fff}
.scenario[hidden]{display:none}
.scenario-head h2{margin:.2rem 0 .2rem;font-size:1.35rem}
.scenario-head .desc{color:#475569;margin:.2rem 0 .5rem;max-width:780px}
.stats{display:flex;flex-wrap:wrap;gap:.35rem .9rem;font-size:12.5px;color:#475569;margin:.4rem 0}
.stats b{color:#0f172a}
.ext-summary{border-left:4px solid #7a2ca0;background:#f7f0fb;border-radius:0 8px 8px 0;padding:.5rem .75rem;margin:.6rem 0;font-size:13px}
.ext-summary p{margin:.25rem 0}
.ext-summary ul{margin:.3rem 0 0;padding-left:1.2rem}
.map-wrap{border:1px solid #e2e8f0;border-radius:12px;padding:.75rem 1rem;margin:1rem 0 1.5rem;background:#fbfcfe}
.map-head{font-size:13px;margin-bottom:.25rem}
.harness-map{width:100%;height:auto;display:block}
.map-box{fill:#f8fafc;stroke:#cbd5e1;stroke-width:1.5}
.map-box.map-ext{fill:#f7f0fb;stroke:#7a2ca0}
.map-title{font:600 13px system-ui,sans-serif;fill:#1e293b}
.map-hook{font:10.5px ui-monospace,monospace;fill:#7a2ca0}
.map-arrow{stroke:#64748b;stroke-width:1.6;fill:none}
.map-label{font:11px system-ui,sans-serif;fill:#64748b}
.map-dot{fill:#7a2ca0}
.map-caption{font-size:12.5px;color:#64748b;margin:.2rem 0 0}
.run{display:flex;flex-direction:column;gap:.9rem}
.turn{display:flex;flex-direction:column;gap:.65rem}
.turn-head{margin:.7rem 0 0;font-size:1rem}
.turn-no{display:inline-block;background:#0f172a;color:#fff;border-radius:999px;padding:.15rem .7rem;font-size:12px;letter-spacing:.03em}
.stage{border:1px solid #e2e8f0;border-left:4px solid #94a3b8;border-radius:0 10px 10px 0;padding:.6rem .85rem;background:#fff}
.s-input{border-left-color:#0ea5e9}.s-system{border-left-color:#6366f1}.s-context{border-left-color:#0d9488}
.s-request{border-left-color:#ea580c}.s-model{border-left-color:#2563eb}.s-tools{border-left-color:#0369a1}
.s-loop{border-left-color:#475569}.s-session,.s-settle,.s-shutdown{border-left-color:#94a3b8}
.stage-head{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
.stage-head h3{margin:0;font-size:15px}
.step{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#e2e8f0;color:#334155;font-size:12px;font-weight:600}
.hooks{margin-left:auto;color:#7a2ca0;font-size:11px}
.hooks code{background:#f7f0fb;border-radius:3px;padding:0 .2rem}
.concept{color:#475569;margin:.35rem 0 .5rem;font-size:13.5px}
.badge{font-size:11px;border:1px solid #94a3b8;border-radius:999px;padding:.05rem .45rem;color:#334155;white-space:nowrap}
.ext-badge{border-color:#7a2ca0;color:#7a2ca0;background:#f7f0fb}
.ext-text{color:#7a2ca0;font-weight:600}
.prompt{border-left:3px solid #0ea5e9;background:#f0f9ff;margin:.3rem 0;padding:.45rem .65rem;border-radius:0 6px 6px 0;white-space:pre-wrap}
.mchips,.tchips{display:flex;flex-wrap:wrap;gap:.35rem;margin:.35rem 0}
.mchip{font-size:12px;border:1px solid #cbd5e1;border-radius:6px;padding:.15rem .45rem;background:#f8fafc;max-width:100%}
.mchip.new{border-color:#ea580c;background:#fff7ed;box-shadow:inset 0 0 0 1px #fed7aa}
.mchip .mprev{color:#64748b}
.mchip b{color:#0f172a;margin-right:.15rem}
.tchip{font-size:12px;border:1px solid #cbd5e1;border-radius:6px;padding:.15rem .45rem;background:#f8fafc}
.tchip.ext{border-color:#7a2ca0;background:#f7f0fb}
.ctx-grid{display:flex;flex-direction:column;gap:.4rem}
.ctx-row{border:1px solid #e2e8f0;border-radius:8px;padding:.4rem .55rem;background:#f8fafc}
.ctx-row .meta{margin-left:.35rem}
.conv-notes{margin:.3rem 0 0;padding-left:1.2rem;font-size:13px;color:#334155}
.decision{margin:.3rem 0;padding:.4rem .6rem;background:#f1f5f9;border-radius:6px;font-size:13.5px}
.reply{border:1px solid #e2e8f0;border-radius:8px;padding:.45rem .6rem;background:#f8fafc}
.reply-head{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
.reply-text,.tool-result,.msg-content{margin:.35rem 0 0;white-space:pre-wrap;max-height:18rem;overflow:auto}
.toolcall{border:1px solid #e2e8f0;border-radius:8px;padding:.45rem .6rem;margin:.4rem 0;background:#f8fafc}
.toolcall.blocked{border-color:#7a2ca0;background:#faf6fd}
.tool-head{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
.tool-head .args{color:#334155}
.tool-flow{font-size:12px;color:#64748b;margin:.25rem 0}
.tool-result{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:.4rem;margin:.2rem 0 0;font-size:12px}
.status-ok{border-color:#16a34a;color:#166534}
.status-error,.status-blocked{border-color:#7a2ca0;color:#7a2ca0}
.stop-toolUse{border-color:#ea580c;color:#c2410c}
.stop-stop{border-color:#16a34a;color:#166534}
.msg{border:1px solid #e2e8f0;margin:.3rem 0;padding:.35rem .5rem;border-radius:6px}
.msg.new{border-color:#ea580c;background:#fff8f0}
.msg pre,.section pre{white-space:pre-wrap;margin:.2rem 0;max-height:16rem;overflow:auto}
.role{font-weight:600}
.section{margin:.2rem 0 .2rem .4rem}
.section.ext>summary{color:#7a2ca0;font-weight:600}
.section summary{cursor:pointer}
.sys-meta{margin:.2rem 0 .4rem;font-size:13.5px}
.loadout{border-collapse:collapse;font-size:12.5px;margin:.2rem 0}
.loadout th{text-align:left;padding:.15rem .7rem .15rem 0;color:#64748b;font-weight:600;vertical-align:top;white-space:nowrap}
.ext-layer{margin:.35rem 0;padding:.4rem .65rem;border-left:3px solid #7a2ca0;background:#f7f0fb;border-radius:0 6px 6px 0;font-size:13px}
.ext-layer ul{margin:.25rem 0 0;padding-left:1.2rem}
.evs{margin-top:.4rem}
.evs>summary{cursor:pointer;font-size:12px;color:#64748b}
.ev{border-left:3px solid #cbd5e1;margin:.25rem 0;padding:.15rem .55rem}
.ev>summary{cursor:pointer;display:flex;gap:.55rem;align-items:baseline;flex-wrap:wrap}
.seq{color:#94a3b8;width:4.5rem;text-align:right;font-size:11px;flex:none}
.sum{color:#475569;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
.meta{color:#64748b;font-size:12px}
.why{margin:.35rem 0;color:#475569}
.cite>summary{cursor:pointer;font-size:12px;color:#475569;margin:.25rem 0}
pre.src{background:#f4f4f4;padding:.5rem;overflow:auto;font-size:11.5px}.hit{background:#fe9;display:inline-block;width:100%}
.req{font-weight:600;margin:.5rem 0 .2rem}
.raw pre{max-height:20rem;overflow:auto;background:#fafafa;padding:.4rem;font-size:11px}
.banner,.gaps{border:1px solid #cbd5e1;background:#fafafa;padding:.45rem .65rem;margin:.7rem 0;border-radius:6px;font-size:13px}
.gaps ul{margin:.25rem 0 0}
.foot{margin-top:1.2rem}
`;

const INTRO = `<header class="page-head">
  <h1>How the pi harness runs one prompt</h1>
  <p class="lede">A map of what pi does with one prompt. Follow it in order: pi builds a system prompt, assembles the conversation, sends a request to the model, runs any tool calls, and loops until the model stops. Each step shows what the recorded run actually did, cites the pi ${esc(SITES.pi)} source line that does it, and explains the harness concept behind it. Extension hooks are marked in purple: load an extension and the same map shows what it changed.</p>
  <div class="legend">
    <span><i class="sw"></i> pi's own step</span>
    <span><i class="sw ext"></i> extension layer / changed step</span>
    <span><i class="sw hook">hook</i> extension hook point</span>
    <span><i class="mchip new" style="display:inline-block">new</i> message added since the previous request</span>
  </div>
`;

const shell = (body, script = "") => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>How the pi harness runs one prompt</title>
<style>${CSS}</style>
${body}
${script ? `<script>${script}</script>` : ""}`;

export function render(records, meta = {}) {
  const { inner, gaps, events } = scenarioBody(records, meta);
  const html = shell(`${INTRO}</header>\n${inner}`);
  return { html, gaps, events };
}

export function renderExplorer(scenarios) {
  const rendered = scenarios.map((s, i) => {
    const { inner, gaps, events } = scenarioBody(s.records, s);
    return { id: s.id ?? `s${i}`, name: s.name ?? s.id ?? `Run ${i + 1}`, inner, gaps, events };
  });
  const tabs = rendered.map((s, i) => `<button class="scenario-tab${i === 0 ? " active" : ""}" data-scenario="${esc(s.id)}">${esc(s.name)}</button>`).join("");
  const articles = rendered.map((s, i) => {
    // Anchor ids are shared by every map in the page, so scope them per scenario.
    const prefix = `sc-${s.id}-`;
    const scoped = s.inner.replaceAll('id="stage-', `id="${prefix}stage-`).replaceAll('href="#stage-', `href="#${prefix}stage-`)
      .replaceAll('id="arr"', `id="${prefix}arr"`).replaceAll('url(#arr)', `url(#${prefix}arr)`);
    // First scenario renders as a full article; mark the rest hidden.
    return scoped.replace('<article class="scenario">', `<article class="scenario" data-scenario="${esc(s.id)}"${i ? " hidden" : ""}>`);
  }).join("\n");
  const script = `
const tabs=[...document.querySelectorAll(".scenario-tab")],panels=[...document.querySelectorAll("article.scenario[data-scenario]")];
function select(id){tabs.forEach(b=>b.classList.toggle("active",b.dataset.scenario===id));panels.forEach(p=>p.hidden=p.dataset.scenario!==id);}
tabs.forEach(b=>b.addEventListener("click",()=>{select(b.dataset.scenario);history.replaceState(null,"","#"+b.dataset.scenario);}));
if(location.hash){const h=location.hash.slice(1);const id=tabs.map(b=>b.dataset.scenario).find(s=>h===s||h.startsWith(s+"-stage-"));if(id)select(id);}`;
  const html = shell(`${INTRO}<nav class="tabs">${tabs}</nav></header>\n${articles}`, script);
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
