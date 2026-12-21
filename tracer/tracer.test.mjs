// Run: node --test render/render.test.mjs tracer/tracer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrace, createTraceWriter } from "./format.mjs";
import { buildCommand, parseArgs } from "./record.mjs";
import { trace } from "./core.ts";

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const linesToText = (lines) => lines.join("\n") + "\n";

test("format v1 round-trips values, dedupes repeats, and escapes reserved shapes", () => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0 });
  w.header();
  const big = "x".repeat(1000);
  const data = {
    text: big,
    nested: { a: big, ref: { $ref: "literal" }, lit: { $lit: 1 }, list: [{ text: big }, { text: big }] },
  };
  w.record("first", "tool_result", data);
  w.record("last", "tool_result", data);

  const events = lines.map(JSON.parse).filter((l) => l.type === "event");
  assert.equal(events.length, 2);
  assert.equal(events[1].same, true);
  assert.ok(lines.map(JSON.parse).filter((l) => l.type === "blob").length < 5, "repeated subtree stored once");

  const parsed = parseTrace(linesToText(lines));
  assert.deepEqual(parsed.records.map((r) => r.data), [data, data]);
});

test("format v1 truncates pathological strings with a loss marker", () => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0, maxString: 10 });
  w.header();
  w.record("first", "input", { text: "0123456789abcdef" });
  const data = parseTrace(linesToText(lines)).records[0].data;
  assert.equal(data.text.$truncated, true);
  assert.equal(data.text.len, 16);
  assert.equal(data.text.head, "0123456789");
  assert.equal(data.text.sha.length, 16);
});

test("blocked events do not borrow the next event's last record", () => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0 });
  w.header();
  w.record("first", "tool_call", { toolCallId: "blocked" });
  w.record("first", "tool_call", { toolCallId: "allowed" });
  w.record("last", "tool_call", { toolCallId: "allowed" });
  const events = lines.map(JSON.parse).filter((l) => l.type === "event");
  assert.equal(events[0].pair, 1);
  assert.equal(events[1].pair, 2);
  assert.equal(events[2].pair, 2);
  const parsed = parseTrace(linesToText(lines));
  assert.deepEqual(parsed.records.map((r) => [r.phase, r.data.toolCallId]), [["first", "blocked"], ["first", "allowed"], ["last", "allowed"]]);
});

test("blocked nested tool calls do not steal the outer call's last record", () => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0 });
  w.header();
  w.record("first", "tool_call", { toolCallId: "outer" });
  w.record("first", "tool_call", { toolCallId: "inner" });
  w.record("last", "tool_call", { toolCallId: "outer" });
  const events = lines.map(JSON.parse).filter((l) => l.type === "event");
  assert.deepEqual(events.map((e) => e.pair), [1, 2, 1]);
  const parsed = parseTrace(linesToText(lines));
  assert.deepEqual(parsed.records.map((r) => [r.phase, r.pair, r.data.toolCallId]), [["first", 1, "outer"], ["first", 2, "inner"], ["last", 1, "outer"]]);
});

test("parseTrace rejects traces without a v1 header", () => {
  assert.throws(() => parseTrace('{"phase":"first","seq":0,"event":"input","data":{}}\n'), /missing trace header/);
  assert.throws(() => parseTrace('{"type":"header","v":2}\n'), /unsupported trace format v2/);
});

test("record CLI builds a sandwich command with absolute trace and extension paths", () => {
  const command = buildCommand({ outPath: "out/trace.jsonl", prompt: "hello", extensions: ["ext.ts"], dir: "/repo/tracer" });
  assert.equal(command.cmd, "pi");
  assert.deepEqual(command.args, [
    "-ne", "-ns", "-np", "--no-session", "--tools", "bash",
    "-e", "/repo/tracer/first.ts", "-e", root("ext.ts"), "-e", "/repo/tracer/last.ts", "-p", "hello",
  ]);
  assert.equal(command.env.PI_TRACE, root("out/trace.jsonl"));
});

test("record CLI passes extra pi args through unchanged", () => {
  const command = buildCommand({ outPath: "trace.jsonl", extensions: [], extra: ["-p", "prompt", "--model", "x"], dir: "/repo/tracer" });
  assert.deepEqual(command.args.slice(-4), ["-p", "prompt", "--model", "x"]);
  assert.ok(command.args.includes("--tools"));
});

test("record CLI rejects missing option values and extra positionals", () => {
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--ext"]), /--ext needs a value/);
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--html"]), /--html needs a value/);
  assert.throws(() => parseArgs(["out.jsonl", "hi", "extra"]), /unexpected argument: extra/);
  assert.throws(() => parseArgs(["out.jsonl"]), /missing prompt/);
  assert.throws(() => parseArgs([]), /missing trace path/);
});

test("record CLI creates the HTML parent directory and renders", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.sh");
    writeFileSync(fakePi, "#!/bin/sh\ncp \"$FAKE_TRACE\" \"$PI_TRACE\"\n");
    chmodSync(fakePi, 0o755);
    const html = join(dir, "nested", "page.html");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), join(dir, "trace.jsonl"), "hi", "--pi", fakePi, "--html", html], {
      env: { ...process.env, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(html), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("first and last tracer modules share one v1 trace through the pi hook API", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  const out = join(dir, "trace.jsonl");
  const prev = process.env.PI_TRACE;
  process.env.PI_TRACE = out;
  try {
    const handlers = new Map();
    const pi = {
      on: (name, fn) => { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
      getAllTools: () => [{ name: "bash", sourceInfo: { source: "builtin", path: "builtin:bash" } }],
      getActiveTools: () => ["bash"],
      getCommands: () => [],
    };
    trace(pi, "first");
    trace(pi, "last");
    const emit = (name, event) => (handlers.get(name) ?? []).forEach((fn) => fn(event));
    emit("session_start", { type: "session_start", reason: "startup" });
    emit("input", { type: "input", text: "hi" });
    emit("message_update", {});
    emit("message_end", { type: "message_end", message: { role: "assistant", content: [] } });

    const text = readFileSync(out, "utf8");
    const { meta, records } = parseTrace(text);
    assert.equal(meta.v, 1);
    assert.ok(meta.run);
    assert.equal(meta.loadout.tools[0].name, "bash");
    assert.equal(records.filter((r) => r.event === "input").length, 2);
    assert.equal(records.filter((r) => r.event === "message_end").every((r) => r.data.streamedUpdates === 1), true);
    assert.equal(text.split("\n").filter((l) => l.includes('"same":true')).length, 3);
  } finally {
    if (prev === undefined) delete process.env.PI_TRACE; else process.env.PI_TRACE = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a rerun to the same trace path overwrites the old trace", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  const out = join(dir, "trace.jsonl");
  const prev = process.env.PI_TRACE;
  process.env.PI_TRACE = out;
  try {
    writeFileSync(out, "stale trace from an earlier run\n");
    const handlers = new Map();
    const pi = {
      on: (name, fn) => { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
      getAllTools: () => [],
      getActiveTools: () => [],
      getCommands: () => [],
    };
    trace(pi, "first");
    trace(pi, "last");
    (handlers.get("session_start") ?? []).forEach((fn) => fn({ type: "session_start" }));
    const text = readFileSync(out, "utf8");
    assert.equal(text.includes("stale trace"), false);
    assert.equal(parseTrace(text).meta.v, 1);
  } finally {
    if (prev === undefined) delete process.env.PI_TRACE; else process.env.PI_TRACE = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tracer handler failure is reported once and does not break pi", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  const out = join(dir, "trace.jsonl");
  const prev = process.env.PI_TRACE;
  const prevError = console.error;
  const errors = [];
  process.env.PI_TRACE = out;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    const handlers = new Map();
    const pi = {
      on: (name, fn) => { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
      getAllTools: () => { throw new Error("boom"); },
      getActiveTools: () => [],
      getCommands: () => [],
    };
    trace(pi, "first");
    assert.doesNotThrow(() => (handlers.get("session_start") ?? []).forEach((fn) => fn({ type: "session_start" })));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /boom/);
    const { records } = parseTrace(readFileSync(out, "utf8"));
    assert.equal(records.some((r) => r.event === "session_start"), true);
  } finally {
    console.error = prevError;
    if (prev === undefined) delete process.env.PI_TRACE; else process.env.PI_TRACE = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
