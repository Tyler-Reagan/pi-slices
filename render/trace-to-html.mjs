// Render a tracer JSONL file as one static HTML page.
// The timeline is vanilla pi: the events pi emits and the source that emits them.
// Anything an extension changed is drawn as a separate layer on top, never folded into pi's rows.
// What to show per event lives in events.json; where pi emits it lives in sites/pi-<version>.json.
// Unknown events still render, as raw rows marked "unmapped".
// Usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const DESCRIPTORS = JSON.parse(readFileSync(here("./events.json"), "utf8"));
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
  ? m.content.map((c) => c.type === "text" ? c.text : c.type === "thinking" ? `[thinking] ${c.thinking}` : c.type === "toolCall" ? `→ ${c.name}(${JSON.stringify(c.arguments)})` : `[${c.type}]`).join(" ")
  : String(m.content ?? "");

const fmt = (v) => typeof v === "string" ? v : JSON.stringify(v);
const pathSummary = (d, paths) => esc(paths.map((p) => `${p}=${fmt(get(d, p))}`).join(" · "));

export function render(records) {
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
  const pairs = new Map(), open = {};
  for (const e of records) {
    if (e.phase === "first") (open[keyOf(e)] ??= []).push(e);
    else if (e.phase === "last") { const f = open[keyOf(e)]?.pop(); if (f) pairs.set(f, e); }
  }
  const pairOf = (e) => pairs.get(e);

  const loadout = first.find((e) => e.event === "loadout")?.data ?? {};
  const tools = loadout.tools ?? [], commands = loadout.commands ?? [];
  const extensionPaths = [...new Set([...tools, ...commands].filter((x) => x.source !== "builtin").map((x) => x.path))];
  const t0 = first[0].t;

  // System prompt sections an extension added at before_agent_start (first = as pi built it, last = after extensions).
  // Collected across every prompt, since an extension may add a section only on some of them.
  const extSections = new Set(last.filter((e) => e.event === "before_agent_start")
    .flatMap((e) => Object.keys(e.data.systemPromptOptions?.sections ?? {})));

  // The system message, split into sections and labelled by who wrote each one.
  const sectionsView = (sections) => Object.entries(sections ?? {}).map(([k, v]) => {
    const ext = extSections.has(k);
    return `<details class="section ${ext ? "ext" : ""}"><summary><code>${esc(k)}</code> · ${ext ? "added by an extension" : "pi"} · ${v.length} chars</summary><pre>${esc(v)}</pre></details>`;
  }).join("");

  let prevCount = 0, requestNo = 0, lastCws = null;
  const payloadView = (p) => {
    requestNo++;
    const msgs = p.messages ?? [];
    const rows = msgs.map((m, i) => {
      const isNew = i >= prevCount;
      const head = `<span class="role">${esc(m.role)}${isNew ? " · new" : ""}</span>`;
      if (m.role === "system" && lastCws?.messages[0]?.sections) {
        return `<div class="msg ${isNew ? "new" : ""}">${head} — sections:${sectionsView(lastCws.messages[0].sections)}</div>`;
      }
      const body = typeof m.content === "string" ? m.content : JSON.stringify(m.content, null, 1);
      const calls = m.tool_calls ? m.tool_calls.map((c) => `tool_call ${c.function.name}(${c.function.arguments})`).join("\n") : "";
      return `<div class="msg ${isNew ? "new" : ""}">${head}<pre>${esc((body ?? "").slice(0, 1500))}${esc(calls)}</pre></div>`;
    }).join("");
    const toolSource = (n) => tools.find((t) => t.name === n)?.source ?? "?";
    const toolRows = (p.tools ?? []).map((t) => {
      const name = t.function?.name ?? t.name, src = toolSource(name);
      return `<details class="section ${src === "builtin" ? "" : "ext"}"><summary><code>${esc(name)}</code> · ${src === "builtin" ? "pi built-in" : "extension: " + esc(src)}</summary><pre>${esc(JSON.stringify(t, null, 2))}</pre></details>`;
    }).join("");
    const { messages, tools: _t, ...settings } = p;
    const roles = lastCws ? `<p class="meta">Extensions at <code>context</code> saw: ${lastCws.messages.filter((m) => m.role !== "system").map((m) => m.role).join(", ")}.
    The provider gets: ${msgs.map((m) => m.role).join(", ")}. Pi adds the system message back and converts roles for the provider.</p>` : "";
    const out = `<p class="req">Request #${requestNo}: ${msgs.length} messages (${msgs.length - prevCount} new)</p>${roles}
    ${rows}<p class="req">Tools sent</p>${toolRows}<details class="section"><summary>Request settings</summary><pre>${esc(JSON.stringify(settings, null, 2))}</pre></details>`;
    prevCount = msgs.length;
    return out;
  };

  // Named views: `summary` is the one-line row text, `body` goes under the source excerpt,
  // `layer` details an extension's change. Descriptors pick a view by name.
  const VIEWS = {
    message: {
      summary: (d) => {
        const m = d.message, t = textOf(m);
        const meta = m.role === "assistant"
          ? ` <span class="meta">stopReason=${esc(m.stopReason)} · ${m.usage?.totalTokens} tokens (${m.usage?.cacheRead} cached) · $${(m.usage?.cost?.total ?? 0).toFixed(6)} · ${d.streamedUpdates} streamed updates</span>`
          : "";
        return `<b>${esc(m.role)}</b> ${esc(t.slice(0, 140))}${t.length > 140 ? "…" : ""}${meta}`;
      },
    },
    messages: {
      summary: (d) => `${d.messages.length} messages: ${d.messages.map((m) => m.role).join(", ")}`,
    },
    payload: {
      // The payload actually sent is the one after every extension had its turn.
      body: (e, pair) => payloadView((pair ?? e).data.payload),
    },
    system_prompt: {
      summary: (d) => `${d.systemPrompt.length} chars`,
      layer: (before, after) => {
        const added = Object.keys(after["systemPromptOptions.sections"] ?? {}).filter((k) => !(k in (before["systemPromptOptions.sections"] ?? {})));
        return `<li>Added system prompt section(s): ${added.map((k) => `<code>${esc(k)}</code>`).join(", ") || "none"}</li>
      <li>System prompt: ${before.systemPrompt.length} → ${after.systemPrompt.length} chars</li>`;
      },
    },
  };

  // The extension layer for one hook: what changed between the first and last tracer, on the descriptor's compare paths.
  const extLayer = (e, pair, desc) => {
    if (!desc?.compare || !last.length) return "";
    if (!pair) return `<div class="ext-layer"><b>Extension layer</b> — the last tracer never saw this event, so an extension stopped it here (blocked the call or handled the input).</div>`;
    const pick = (d) => Object.fromEntries(desc.compare.map((p) => [p, get(d, p)]));
    const before = pick(e.data), after = pick(pair.data);
    const paths = diffPaths(before, after);
    if (!paths.length) return "";
    const detail = VIEWS[desc.view]?.layer?.(before, after) ?? paths.map((p) => `<li><code>${esc(p)}</code></li>`).join("");
    return `<div class="ext-layer"><b>Extension layer</b> — changed at this hook:<ul>${detail}</ul></div>`;
  };

  let turns = 0;
  const rows = first.filter((e) => DESCRIPTORS[e.event]?.origin !== "tracer").map((e) => {
    const desc = DESCRIPTORS[e.event];
    const pair = pairOf(e);
    if (e.event === "turn_start") turns++;
    if (e.event === "context_with_system") lastCws = pair?.data ?? e.data;
    const head = (cls, badge, sum) => `<details class="ev g-${cls}" ${desc?.open ? "open" : ""}>
  <summary><span class="seq">+${e.t - t0}ms</span><span class="turn">${turns ? "turn " + turns : ""}</span><code>${esc(e.event)}</code>${badge}<span class="sum">${sum}</span></summary>`;

    let row;
    if (!desc) {
      gaps.unmapped[e.event] = (gaps.unmapped[e.event] ?? 0) + 1;
      row = `${head("unmapped", ` <span class="badge">unmapped</span>`, "")}
  <p class="why">Not described in <code>render/events.json</code> yet, so pi's source isn't cited. Raw data below.</p>
  ${raw(e.data)}
</details>`;
    } else {
      try {
        const view = desc.view ? VIEWS[desc.view] : {};
        if (!view) throw new Error(`no view named "${desc.view}"`);
        const site = siteFor(e);
        if (!site) gaps.noSite[e.event] = (gaps.noSite[e.event] ?? 0) + 1;
        const sum = view.summary ? view.summary(e.data) : desc.summary ? pathSummary(e.data, desc.summary) : "";
        const cite = site
          ? `<p class="why">${esc(site.why)} — <code>${esc(site.file)}:${site.line}</code></p>\n  <pre class="src">${excerpt(site.file, site.line)}</pre>`
          : `<p class="why">No pi ${esc(SITES.pi)} source cited for this event.</p>`;
        row = `${head(desc.group ?? "other", "", sum)}
  ${cite}
  ${view.body ? view.body(e, pair) : ""}
  ${raw(e.data)}
</details>`;
      } catch (err) {
        gaps.viewErrors++;
        row = `${head(desc.group ?? "other", ` <span class="badge">view failed</span>`, "")}
  <p class="why">The view for this event failed: <code>${esc(err.message)}</code>. Raw data below.</p>
  ${raw(e.data)}
</details>`;
      }
    }
    let layer = "";
    try { layer = extLayer(e, pair, desc); } catch (err) {
      gaps.viewErrors++;
      layer = `<div class="ext-layer"><b>Extension layer</b> — couldn't compare first and last: <code>${esc(err.message)}</code></div>`;
    }
    return row + layer;
  }).join("\n");

  const loadoutView = `<table>
<tr><th>Tools</th><td>${tools.map((t) => `<code>${esc(t.name)}</code> (${t.source === "builtin" ? "pi" : "ext"}${loadout.activeTools?.includes(t.name) ? ", active" : ""})`).join(", ")}</td></tr>
<tr><th>Commands</th><td>${commands.map((c) => `<code>/${esc(c.name)}</code> (${esc(c.source)})`).join(", ") || "none"}</td></tr>
<tr><th>Extensions with tools or commands</th><td>${extensionPaths.map((p) => `<code>${esc(p)}</code>`).join("<br>") || "none besides the tracer"}</td></tr>
</table>`;

  const list = (o) => Object.entries(o).map(([k, n]) => `<code>${esc(k)}</code> ×${n}`).join(", ");
  const gapItems = [
    gaps.noLast && "No <code>last</code> phase: the extension layer can't be computed. Record with <code>-e tracer/first.ts ... -e tracer/last.ts</code>.",
    Object.keys(gaps.unmapped).length && `Events not in <code>render/events.json</code>: ${list(gaps.unmapped)}.`,
    Object.keys(gaps.noSite).length && `Events with no pi ${esc(SITES.pi)} source citation: ${list(gaps.noSite)}.`,
    gaps.unpaired.length && `First and last counts differ (an extension stopped or added events): ${gaps.unpaired.map(esc).join(", ")}.`,
    gaps.viewErrors && `${gaps.viewErrors} row(s) fell back to raw data because a view failed.`,
  ].filter(Boolean);
  const banner = gaps.noLast ? `<p class="banner">Extension layer unavailable: this trace has no <code>last</code> phase.</p>` : "";
  const gapsView = gapItems.length ? `<div class="gaps"><b>Gaps in this rendering</b><ul>${gapItems.map((g) => `<li>${g}</li>`).join("")}</ul></div>` : "";

  const html = `<!doctype html><meta charset="utf-8"><title>pi turn trace</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#222}
code,pre{font:12px/1.35 ui-monospace,monospace}
table{border-collapse:collapse;margin-bottom:1rem}th{text-align:left;padding-right:1rem;vertical-align:top}
.ev{border-left:3px solid #ccc;margin:.25rem 0;padding:.2rem .6rem}
.ev>summary{cursor:pointer;display:flex;gap:.6rem;align-items:baseline}
.seq{color:#999;width:4rem;text-align:right}.turn{color:#888;width:3.5rem}
.sum{color:#555;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.meta{color:#777;font-size:12px}
.g-request{border-color:#c60}.g-tool{border-color:#36a}
.g-turn{border-color:#999;background:#f6f6f6}
.g-unmapped{border-color:#777;border-left-style:dashed}
.badge{font-size:11px;border:1px solid #777;border-radius:3px;padding:0 .3rem;color:#444}
.banner,.gaps{border:1px solid #bbb;background:#fafafa;padding:.4rem .6rem;margin:.6rem 0}
.why{margin:.4rem 0;color:#444}
pre.src{background:#f4f4f4;padding:.5rem;overflow:auto}.hit{background:#fe9;display:inline-block;width:100%}
.msg{border:1px solid #ddd;margin:.3rem 0;padding:.3rem}.msg.new{border-color:#c60;background:#fff8f0}
.msg pre,.section pre{white-space:pre-wrap;margin:.2rem 0;max-height:16rem;overflow:auto}.role{font-weight:600}
.section{margin:.15rem 0 .15rem 1rem}.section.ext>summary{color:#7a2ca0;font-weight:600}
.ext-layer{margin:.1rem 0 .4rem 2.5rem;padding:.3rem .6rem;border-left:3px solid #7a2ca0;background:#f7f0fb}
.ext-layer ul{margin:.2rem 0}
.req{font-weight:600;margin:.6rem 0 .2rem}.raw pre{max-height:20rem;overflow:auto;background:#fafafa}
</style>
<h1>One prompt through pi ${esc(SITES.pi)}</h1>
<p>Grey rows are <b>vanilla pi</b>: the events pi emits, in order, with the source line that emits each one.
<span style="color:#7a2ca0;font-weight:600">Purple</span> marks the <b>extension layer</b>: anything an extension changed at a hook, or added to the prompt or tool list.
No purple means this run's extensions changed nothing that pi sends.
Orange messages are new since the previous model request.
Dashed rows marked <span class="badge">unmapped</span> are events this page doesn't describe yet; they are not attributed to pi or an extension.</p>
${banner}
${loadoutView}
${rows}
${gapsView}
<p class="meta">Recorded by <code>tracer/first.ts</code> and <code>tracer/last.ts</code>. Extensions run between the two in load order, so a difference between them is what those extensions changed.
The tracer can't see handlers that only observe, or state an extension keeps to itself.</p>
`;
  return { html, gaps, events: first.length };
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) {
  const [, , inPath, outPath] = process.argv;
  if (!inPath || !outPath) throw new Error("usage: node render/trace-to-html.mjs <trace.jsonl> <out.html>");
  const records = readFileSync(inPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const { html, gaps, events } = render(records);
  writeFileSync(outPath, html);
  const n = Object.values(gaps.unmapped).reduce((a, b) => a + b, 0);
  if (gaps.noLast || n || Object.keys(gaps.noSite).length || gaps.unpaired.length || gaps.viewErrors) {
    console.warn(`gaps: ${n} unmapped, ${Object.keys(gaps.noSite).length} event(s) without a site, ${gaps.unpaired.length} unpaired, ${gaps.viewErrors} view error(s)${gaps.noLast ? ", no last phase" : ""}`);
  }
  console.log(`wrote ${outPath} (${events} events)`);
}
