// Run: node --test render/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EVENTS } from "../tracer/core.ts";
import { parseTrace } from "../tracer/format.mjs";
import { DESCRIPTORS, SITES, render, renderExplorer, siteFor } from "./trace-to-html.mjs";

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const load = (p) => parseTrace(readFileSync(root(p), "utf8")).records;
const KEYS = new Set(["origin", "group", "summary", "view", "compare", "open"]);

test("every traced pi event has a descriptor and a pi source citation", () => {
  assert.ok(EVENTS.length > 0);
  for (const name of EVENTS) {
    assert.ok(DESCRIPTORS[name], `no descriptor for ${name}`);
    assert.ok(SITES.sites[name]?.some((r) => !r.when), `no default site for ${name}`);
  }
});

test("descriptors use only known keys, and cited files exist", () => {
  for (const [name, d] of Object.entries(DESCRIPTORS)) {
    for (const k of Object.keys(d)) assert.ok(KEYS.has(k), `${name}: unknown key ${k}`);
  }
  for (const rules of Object.values(SITES.sites)) {
    for (const r of rules) assert.ok(existsSync(root(`${SITES.snapshot}/${r.file}`)), r.file);
  }
});

test("site rules pick the variant from event data", () => {
  assert.equal(siteFor({ event: "turn_start", data: { turnIndex: 0 } }).line, 127);
  assert.equal(siteFor({ event: "turn_start", data: { turnIndex: 1 } }).line, 216);
  assert.equal(siteFor({ event: "message_end", data: { message: { role: "assistant" } } }).line, 464);
  assert.equal(siteFor({ event: "message_end", data: { message: { role: "toolResult" } } }).line, 951);
  assert.equal(siteFor({ event: "message_end", data: { message: { role: "user" } } }).line, 130);
});

for (const lab of ["01-the-loop", "case-ponytail"]) {
  test(`committed lab ${lab} renders with no gaps`, () => {
    const { gaps } = render(load(`labs/${lab}/trace.jsonl`));
    assert.deepEqual(gaps, { unmapped: {}, noSite: {}, unpaired: [], viewErrors: 0, noLast: false });
  });
}

test("ponytail's system prompt section shows as an extension layer", () => {
  const { html } = render(load("labs/case-ponytail/trace.jsonl"));
  assert.match(html, /Added system prompt section\(s\): <code>ponytail<\/code>/);
});

test("an unknown event, a broken view and a missing last phase degrade instead of throwing", () => {
  const records = [
    { phase: "first", seq: 0, t: 0, event: "session_start", data: { reason: "startup" } },
    { phase: "first", seq: 1, t: 1, event: "brand_new_event", data: { x: "<b>" } },
    { phase: "first", seq: 2, t: 2, event: "message_end", data: {} },
  ];
  const { html, gaps } = render(records);
  assert.deepEqual(gaps.unmapped, { brand_new_event: 1 });
  assert.equal(gaps.viewErrors, 1);
  assert.ok(gaps.noLast);
  assert.match(html, /<span class="badge">unmapped<\/span>/);
  assert.match(html, /Extension layer unavailable/);
  assert.match(html, /&lt;b&gt;/);
  assert.doesNotMatch(html, /class="ext-layer"/);
});

test("a descriptor naming a view that doesn't exist is caught", () => {
  DESCRIPTORS.agent_start.view = "mesage";
  try {
    const { html, gaps } = render([{ phase: "first", seq: 0, t: 0, event: "agent_start", data: {} }]);
    assert.equal(gaps.viewErrors, 1);
    assert.match(html, /no view named &quot;mesage&quot;/);
  } finally { delete DESCRIPTORS.agent_start.view; }
});

test("an extension rewriting a message or asking to continue shows a layer", () => {
  const msg = (text) => ({ message: { role: "assistant", content: [{ type: "text", text }] }, streamedUpdates: 0 });
  const settle = (c) => ({ outcome: "completed", entries: [], continue: c });
  const { html } = render([
    { phase: "first", seq: 0, t: 0, event: "message_end", data: msg("secret 123") },
    { phase: "last", seq: 0, t: 0, event: "message_end", data: msg("[redacted]") },
    { phase: "first", seq: 1, t: 1, event: "agent_before_settle", data: settle(false) },
    { phase: "last", seq: 1, t: 1, event: "agent_before_settle", data: settle(true) },
  ]);
  assert.equal(html.match(/class="ext-layer"/g).length, 2);
});

test("a blocked tool call doesn't borrow the next call's last record", () => {
  const call = (phase, seq, id, command) => ({ phase, seq, t: seq, event: "tool_call", data: { toolName: "bash", toolCallId: id, input: { command } } });
  const { html, gaps } = render([call("first", 0, "a", "rm -rf /"), call("first", 1, "b", "ls"), call("last", 0, "b", "ls")]);
  assert.equal(html.match(/class="ext-layer"/g).length, 1);
  assert.match(html, /an extension stopped it here/);
  assert.deepEqual(gaps.unpaired, ["tool_call a (1 first, 0 last)"]);
});

test("a handled input doesn't borrow the next prompt's last record", () => {
  const input = (phase, seq, text) => ({ phase, seq, t: seq, event: "input", data: { text } });
  const { html } = render([input("first", 0, "!status"), input("first", 1, "hello"), input("last", 0, "hello")]);
  assert.equal(html.match(/class="ext-layer"/g).length, 1);
  // The "stopped" layer follows the !status row, before the hello row.
  const beforeLayer = html.split("an extension stopped it here")[0];
  assert.match(beforeLayer, /!status/);
  assert.doesNotMatch(beforeLayer, /hello/);
});

test("a section an extension adds only on a later prompt is credited to the extension", () => {
  const bas = (phase, seq, sections) => ({ phase, seq, t: seq, event: "before_agent_start", data: { systemPrompt: "x", systemPromptOptions: { sections } } });
  const cws = (phase, seq) => ({ phase, seq, t: seq, event: "context_with_system", data: { messages: [{ role: "system", sections: { preamble: "p", memory: "m" } }] } });
  const req = (phase, seq) => ({ phase, seq, t: seq, event: "before_provider_request", data: { payload: { messages: [{ role: "system", content: "x" }] } } });
  const { html } = render([
    bas("first", 0, {}), bas("last", 0, {}),
    bas("first", 1, {}), bas("last", 1, { memory: "m" }),
    cws("first", 2), cws("last", 2), req("first", 3), req("last", 3),
  ]);
  assert.match(html, /<code>memory<\/code> · added by an extension/);
  assert.match(html, /<code>preamble<\/code> · pi/);
});

test("a count mismatch between first and last is reported", () => {
  const { gaps } = render([
    { phase: "first", seq: 0, t: 0, event: "tool_call", data: { toolName: "bash", input: {} } },
    { phase: "last", seq: 0, t: 0, event: "tool_result", data: { toolName: "bash" } },
  ]);
  assert.deepEqual(gaps.unpaired, ["tool_call (1 first, 0 last)", "tool_result (0 first, 1 last)"]);
});

test("a pi version mismatch shows a banner, matching or missing versions do not", () => {
  const records = [
    { phase: "first", seq: 0, t: 0, event: "session_start", data: { reason: "startup" } },
    { phase: "last", seq: 0, t: 0, event: "session_start", data: { reason: "startup" } },
  ];
  const mismatch = render(records, { piVersion: "1.11.0" }).html;
  assert.match(mismatch, /class="banner version-warning"/);
  assert.match(mismatch, /1\.11\.0/);
  assert.match(mismatch, /1\.10\.0/);
  assert.doesNotMatch(render(records, { piVersion: SITES.pi }).html, /version-warning/);
  assert.doesNotMatch(render(records).html, /version-warning/);
  const explorer = renderExplorer([
    { id: "a", name: "A", records, piVersion: "1.11.0" },
    { id: "b", name: "B", records },
  ]).html;
  assert.equal(explorer.match(/version-warning/g).length, 1);
});

test("scenario manifest lists real traces and builds an explorer with tabs and panels", () => {
  const manifest = JSON.parse(readFileSync(root("labs/scenarios.json"), "utf8"));
  assert.ok(manifest.length >= 2);
  for (const s of manifest) assert.ok(existsSync(root(`labs/${s.trace}`)), s.trace);
  const { html, gaps } = renderExplorer(manifest.map((s) => ({ ...s, records: load(`labs/${s.trace}`) })));
  assert.equal(html.match(/class="scenario-tab/g).length, manifest.length);
  assert.equal(html.match(/<article class="scenario"/g).length, manifest.length);
  assert.ok(html.includes('history.replaceState'));
  assert.equal(gaps.filter((g) => Object.keys(g.gaps.unmapped).length).length, 0);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate element ids across scenarios");
  for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), `missing anchor ${target}`);
});
