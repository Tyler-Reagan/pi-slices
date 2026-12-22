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

test("resources_discover renders in the session card with raw detail and no gaps", () => {
  const records = [
    { phase: "first", seq: 0, t: 0, event: "session_start", data: { reason: "startup" } },
    { phase: "last", seq: 0, t: 0, event: "session_start", data: { reason: "startup" } },
    { phase: "first", seq: 1, t: 1, event: "resources_discover", data: { type: "resources_discover", cwd: "/repo/fixture", reason: "startup" } },
    { phase: "last", seq: 1, t: 1, event: "resources_discover", data: { type: "resources_discover", cwd: "/repo/fixture", reason: "startup" } },
  ];
  const { html, gaps } = render(records);
  assert.deepEqual(gaps, { unmapped: {}, noSite: {}, unpaired: [], viewErrors: 0, noLast: false });
  assert.match(html, /<code>resources_discover<\/code>/);
  assert.match(html, /reason=startup/);
  assert.match(html, /runner\.ts:1505/);
  assert.match(html, /\/repo\/fixture/); // raw event detail (cwd only appears in the raw JSON)
  assert.doesNotMatch(html, /g-unmapped/);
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

test("scenario manifest lists real traces and builds a master-detail explorer with a scenario dropdown", () => {
  const manifest = JSON.parse(readFileSync(root("labs/scenarios.json"), "utf8"));
  assert.ok(manifest.length >= 2);
  for (const s of manifest) assert.ok(existsSync(root(`labs/${s.trace}`)), s.trace);
  const { html, gaps } = renderExplorer(manifest.map((s) => ({ ...s, records: load(`labs/${s.trace}`) })));
  assert.equal((html.match(/<option value=/g) ?? []).length, manifest.length);
  assert.equal(html.match(/class="scenario-select"/g).length, 1);
  assert.equal(html.match(/<article class="scenario"/g).length, manifest.length);
  assert.equal(html.match(/class="timeline-nav"/g).length, manifest.length);
  assert.equal(html.match(/class="inspector-card"/g).length, manifest.length);
  assert.ok(html.includes("history.replaceState"));
  assert.equal(gaps.filter((g) => Object.keys(g.gaps.unmapped).length).length, 0);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate element ids across scenarios");
  for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), `missing anchor ${target}`);
});

// ---- Loop narration ----

const turn = (seq, turnEnd) => [
  { phase: "first", seq: seq * 2, t: seq * 2, event: "turn_start", data: { turnIndex: 0 } },
  { phase: "first", seq: seq * 2 + 1, t: seq * 2 + 1, event: "turn_end", data: turnEnd },
];

test("loop decision shows tool names, stopReason, and the derived marker", () => {
  const { html } = render(turn(0, {
    message: { stopReason: "toolUse", content: [{ type: "toolCall", name: "bash", arguments: { command: "ls" } }] },
    toolResults: [{ toolName: "bash", toolCallId: "c1" }],
    outcome: "completed",
    continue: false,
  }));
  assert.match(html, /stopReason=toolUse/);
  assert.match(html, /outcome=completed/);
  assert.match(html, /<code>bash<\/code>/);
  assert.match(html, /hasMoreToolCalls/);
  assert.match(html, /\(derived\)/);
  assert.match(html, /resends the full history/);
});

test("loop decision with zero tools but an extension continue note", () => {
  const { html } = render(turn(0, {
    message: { stopReason: "stop" },
    toolResults: [],
    outcome: "completed",
    continue: true,
  }));
  assert.match(html, /an extension asked pi to keep going/);
  assert.match(html, /stopReason=stop/);
});

test("loop decision with no tools and no continue ends the loop", () => {
  const { html } = render(turn(0, {
    message: { stopReason: "stop" },
    toolResults: [],
    outcome: "completed",
    continue: false,
  }));
  assert.match(html, /no tool calls/);
  assert.match(html, /agent loop ends/);
});

test("loop decision with a missing stopReason shows ?", () => {
  const { html } = render(turn(0, { toolResults: [], outcome: "completed", continue: false }));
  assert.match(html, /stopReason=\?/);
});

// ---- Context → wire payload conversion view ----

const ctx = (seq, messages) => ({ phase: "first", seq, t: seq, event: "context", data: { messages } });
const cws = (seq, messages) => ({ phase: "first", seq, t: seq, event: "context_with_system", data: { messages } });
const req = (seq, payload) => ({ phase: "first", seq, t: seq, event: "before_provider_request", data: { payload } });

test("conversion view notes when the system message is added after context", () => {
  const { html } = render([
    ctx(0, [{ role: "user", content: [{ type: "text", text: "hi" }] }]),
    cws(1, [{ role: "system", content: "sys" }, { role: "user", content: "hi" }]),
    req(2, { messages: [{ role: "system", content: "sys" }, { role: "user", content: "hi" }] }),
  ]);
  assert.match(html, /class="section conversion"/);
  assert.match(html, /system message was added after <code>context<\/code>/);
});

test("conversion view annotates toolResult→tool, toolCall→tool_calls, thinking→reasoning_content", () => {
  const { html } = render([
    ctx(0, [
      { role: "user", content: [{ type: "text", text: "hi" }] },
      { role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "out" }] },
    ]),
    cws(1, [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      { role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "out" }] },
    ]),
    req(2, { messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "bash", arguments: "{}" } }], reasoning_content: "thinking here" },
      { role: "tool", tool_call_id: "c1", content: "out" },
    ] }),
  ]);
  assert.match(html, /toolResult<\/code> message became the wire role <code>tool<\/code> \(toolCallId=c1\)/);
  assert.match(html, /toolCall<\/code> content became <code>tool_calls\[\]<\/code> \(<code>bash<\/code>\)/);
  assert.match(html, /thinking<\/code> content became <code>reasoning_content<\/code>/);
});

test("conversion view handles Anthropic payloads with top-level system and content blocks", () => {
  const { html } = render([
    ctx(0, [{ role: "user", content: [{ type: "text", text: "hi" }] }]),
    cws(1, [
      { role: "system", content: "sys" },
      { role: "user", content: [{ type: "text", text: "hi" }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "hmm" }, { type: "toolCall", id: "t1", name: "count_words", arguments: {} }] },
      { role: "toolResult", toolCallId: "t1", toolName: "count_words", content: [{ type: "text", text: "3" }] },
    ]),
    req(2, {
      model: "claude-haiku-5-5",
      max_tokens: 1024,
      system: [{ type: "text", text: "sys" }],
      tools: [{ name: "count_words", description: "count", input_schema: { type: "object" } }],
      messages: [
        { role: "user", content: [{ type: "text", text: "hi" }] },
        { role: "assistant", content: [{ type: "thinking", thinking: "hmm", signature: "sig" }, { type: "tool_use", id: "t1", name: "count_words", input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "3" }] },
      ],
    }),
  ]);
  assert.match(html, /system prompt is sent in top-level <code>payload\.system<\/code>/);
  assert.match(html, /<code>tool_result<\/code> blocks inside a <code>user<\/code> message/);
  assert.match(html, /<code>tool_use<\/code> blocks \(<code>count_words<\/code>\)/);
  assert.match(html, /<code>thinking<\/code> content stayed <code>thinking<\/code> blocks/);
  assert.match(html, /payload\.system \+ messages/);
  assert.match(html, /<code>count_words<\/code> · extension: \?/);
});

test("conversion view renders not-captured notes when context events are absent", () => {
  const { html } = render([req(0, { messages: [{ role: "user", content: "hi" }] })]);
  assert.match(html, /<code>context<\/code> <span class="meta">not captured<\/span>/);
  assert.match(html, /<code>context_with_system<\/code> <span class="meta">not captured<\/span>/);
  assert.doesNotMatch(html, /system message was added after/);
});

test("committed lab pages show conversion views and loop narration", () => {
  const lab1 = render(load("labs/01-the-loop/trace.jsonl")).html;
  const ponytail = render(load("labs/case-ponytail/trace.jsonl")).html;
  for (const html of [lab1, ponytail]) {
    assert.ok(html.match(/class="section conversion"/g).length >= 2, "lab has at least two conversion views");
  }
  assert.match(lab1, /stopReason=toolUse/);
  assert.match(lab1, /stopReason=stop/);
  assert.match(lab1, /toolResult<\/code> message became the wire role <code>tool<\/code> \(toolCallId=/);
  assert.match(lab1, /toolCall<\/code> content became <code>tool_calls\[\]<\/code> \(<code>bash<\/code>\)/);
});
