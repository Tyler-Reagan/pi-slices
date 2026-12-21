// Run: node --test render/render.test.mjs tracer/tracer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrace, createTraceWriter } from "./format.mjs";
import { buildCommand, parseArgs, readReplayFixture, resolveScenario } from "./record.mjs";
import { compareTraces, diffPaths, effectiveRecords, loadScenarios, parseArgs as parseDiffArgs, resolveInputs, stripVolatile } from "./diff.mjs";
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
    "-ne", "-ns", "-np", "-nc", "--no-session", "--tools", "bash",
    "-e", "/repo/tracer/first.ts", "-e", root("ext.ts"), "-e", "/repo/tracer/last.ts", "-p", "hello",
  ]);
  assert.equal(command.env.PI_TRACE, root("out/trace.jsonl"));
});

test("discovery buildCommand drops isolation flags and adds -a", () => {
  const command = buildCommand({ outPath: "trace.jsonl", prompt: "/brief", extensions: ["ext.ts"], dir: "/repo/tracer", discovery: true });
  assert.equal(command.cmd, "pi");
  assert.deepEqual(command.args.slice(0, 3), ["-ne", "-a", "--no-session"]);
  assert.ok(!command.args.includes("-ns"));
  assert.ok(!command.args.includes("-np"));
  assert.ok(!command.args.includes("-nc"));
  assert.deepEqual(command.args.slice(-2), ["-p", "/brief"]);
  assert.ok(command.args.indexOf("/repo/tracer/first.ts") < command.args.indexOf(root("ext.ts")));
  assert.ok(command.args.indexOf(root("ext.ts")) < command.args.indexOf("/repo/tracer/last.ts"));
  assert.equal(command.env.PI_TRACE, root("trace.jsonl"));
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

test("scenario CLI parses flags and resolves committed lab metadata", () => {
  assert.equal(parseArgs(["out.jsonl", "hi"]).tools, undefined);
  assert.equal(parseArgs(["out.jsonl", "hi", "--tools", "read"]).tools, "read");
  const all = parseArgs(["--scenario", "all"]);
  assert.equal(all.scenario, "all");
  assert.equal(all.manifest, root("labs/scenarios.json"));
  assert.throws(() => parseArgs(["--scenario", "all", "--manifest"]), /--manifest needs a value/);
  assert.throws(() => parseArgs(["--scenario"]), /--scenario needs a value/);
  assert.throws(() => parseArgs(["--scenario", "all", "out.jsonl"]), /unexpected argument: out\.jsonl/);
  assert.throws(() => parseArgs(["--scenario", "all", "--html", "p.html"]), /--html cannot be used with --scenario/);
  assert.throws(() => parseArgs(["--manifest", "m.json", "out.jsonl", "hi"]), /--manifest requires --scenario/);

  const manifest = JSON.parse(readFileSync(root("labs/scenarios.json"), "utf8"));
  const base = root("labs");
  const loop = resolveScenario(manifest, "01-the-loop", base);
  assert.equal(loop.cwd, root("labs/01-the-loop/fixture"));
  assert.equal(loop.trace, root("labs/01-the-loop/trace.jsonl"));
  assert.equal(loop.html, root("labs/01-the-loop/trace.html"));
  assert.equal(loop.tools, "bash");
  assert.deepEqual(loop.extensions, []);
  assert.match(loop.prompt, /^List the files in this directory/);

  const pony = resolveScenario(manifest, "case-ponytail", base);
  assert.equal(pony.cwd, loop.cwd);
  assert.equal(pony.prompt, loop.prompt);
  assert.deepEqual(pony.extensions, [join(homedir(), ".pi/agent/npm/node_modules/@dietrichgebert/ponytail/pi-extension/index.js")]);
});

test("scaffold CLI parses --new-lab flags and rejects conflicts", () => {
  const basic = parseArgs(["--new-lab", "my-lab", "--prompt", "hi"]);
  assert.equal(basic.newLab, "my-lab");
  assert.equal(basic.prompt, "hi");
  assert.equal(basic.manifest, root("labs/scenarios.json"));
  assert.equal(basic.tools, "bash");
  assert.deepEqual(basic.extensions, []);

  const full = parseArgs(["--new-lab", "a-b", "--prompt", "p", "--fixture", "f", "--ext", "e.js", "--tools", "read"]);
  assert.equal(full.fixture, "f");
  assert.equal(full.tools, "read");
  assert.deepEqual(full.extensions, ["e.js"]);

  assert.throws(() => parseArgs(["--new-lab"]), /--new-lab needs a value/);
  assert.throws(() => parseArgs(["--new-lab", "x"]), /--new-lab requires --prompt/);
  assert.throws(() => parseArgs(["--new-lab", "Bad_Name", "--prompt", "p"]), /invalid lab id: Bad_Name/);
  assert.throws(() => parseArgs(["--new-lab", "a--b", "--prompt", "p"]), /invalid lab id/);
  assert.throws(() => parseArgs(["--new-lab", "-a", "--prompt", "p"]), /invalid lab id/);
  assert.throws(() => parseArgs(["--new-lab", "a-", "--prompt", "p"]), /invalid lab id/);
  assert.throws(() => parseArgs(["--new-lab", "a", "--scenario", "all", "--prompt", "p"]), /--new-lab cannot be used with --scenario/);
  assert.throws(() => parseArgs(["--new-lab", "a", "--prompt", "p", "positional"]), /unexpected argument: positional/);
  assert.throws(() => parseArgs(["--new-lab", "a", "--prompt", "p", "--html", "h.html"]), /--html cannot be used with --new-lab/);
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--prompt", "p"]), /--prompt requires --new-lab/);
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--fixture", "f"]), /--fixture requires --new-lab/);
});

test("resolveScenario applies defaults and rejects bad metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const manifest = [
      { id: "min", trace: "min/t.jsonl", record: { prompt: "hi" } },
      { id: "norecord", trace: "x/trace.jsonl" },
      { id: "noprompt", trace: "x/trace.jsonl", record: { prompt: "  " } },
    ];
    const sc = resolveScenario(manifest, "min", dir);
    assert.equal(sc.cwd, resolve(dir));
    assert.equal(sc.tools, "bash");
    assert.deepEqual(sc.extensions, []);
    assert.equal(sc.trace, join(dir, "min/t.jsonl"));
    assert.equal(sc.html, join(dir, "min/t.html"));
    assert.throws(() => resolveScenario(manifest, "nope", dir), /unknown scenario: nope/);
    assert.throws(() => resolveScenario(manifest, "norecord", dir), /scenario norecord is missing record block/);
    assert.throws(() => resolveScenario(manifest, "noprompt", dir), /scenario noprompt is missing record\.prompt/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveScenario validates record.discovery", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const manifest = [
      { id: "off", trace: "t.jsonl", record: { prompt: "hi" } },
      { id: "on", trace: "t.jsonl", record: { prompt: "hi", discovery: true } },
      { id: "bad1", trace: "t.jsonl", record: { prompt: "hi", discovery: "yes" } },
      { id: "bad2", trace: "t.jsonl", record: { prompt: "hi", discovery: 1 } },
      { id: "bad3", trace: "t.jsonl", record: { prompt: "hi", discovery: null } },
    ];
    assert.equal(resolveScenario(manifest, "off", dir).discovery, false);
    assert.equal(resolveScenario(manifest, "on", dir).discovery, true);
    assert.throws(() => resolveScenario(manifest, "bad1", dir), /record\.discovery/);
    assert.throws(() => resolveScenario(manifest, "bad2", dir), /record\.discovery/);
    assert.throws(() => resolveScenario(manifest, "bad3", dir), /record\.discovery/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveScenario validates record.model", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const manifest = [
      { id: "ok", trace: "t.jsonl", record: { prompt: "hi", model: "opencode-go/claude-haiku-5-5" } },
      { id: "none", trace: "t.jsonl", record: { prompt: "hi" } },
      { id: "empty", trace: "t.jsonl", record: { prompt: "hi", model: "" } },
      { id: "blank", trace: "t.jsonl", record: { prompt: "hi", model: "  " } },
      { id: "num", trace: "t.jsonl", record: { prompt: "hi", model: 7 } },
    ];
    assert.equal(resolveScenario(manifest, "ok", dir).model, "opencode-go/claude-haiku-5-5");
    assert.equal(resolveScenario(manifest, "none", dir).model, undefined);
    assert.throws(() => resolveScenario(manifest, "empty", dir), /record\.model/);
    assert.throws(() => resolveScenario(manifest, "blank", dir), /record\.model/);
    assert.throws(() => resolveScenario(manifest, "num", dir), /record\.model/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildCommand passes live --model before extensions and lets replay own the model", () => {
  const live = buildCommand({ outPath: "trace.jsonl", prompt: "hi", dir: "/repo/tracer", model: "opencode-go/claude-haiku-5-5" });
  const mi = live.args.indexOf("--model");
  assert.equal(live.args[mi + 1], "opencode-go/claude-haiku-5-5");
  assert.ok(mi < live.args.indexOf("/repo/tracer/first.ts"));
  const replay = { path: "/fx.json", provider: "deepseek", model: "deepseek-flash", api: "openai-completions" };
  const replayed = buildCommand({ outPath: "trace.jsonl", prompt: "hi", dir: "/repo/tracer", model: "opencode-go/claude-haiku-5-5", replay });
  assert.equal(replayed.args.filter((a) => a === "--model").length, 1);
  assert.equal(replayed.args[replayed.args.indexOf("--model") + 1], "deepseek/deepseek-flash");
});

test("record CLI creates the HTML parent directory and renders", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.sh");
    writeFileSync(fakePi, "#!/bin/sh\n[ \"$1\" = \"--version\" ] && exit 0\ncp \"$FAKE_TRACE\" \"$PI_TRACE\"\n");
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

test("trace header records piVersion only when provided, and old traces still parse", () => {
  const lines = [];
  createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0, piVersion: " 1.11.0 " }).header();
  assert.equal(parseTrace(linesToText(lines)).meta.piVersion, "1.11.0");

  const bare = [];
  createTraceWriter({ append: (l) => bare.push(l), run: "r", startedAt: 0, piVersion: "  " }).header();
  assert.equal("piVersion" in parseTrace(linesToText(bare)).meta, false);

  const old = linesToText([JSON.stringify({ type: "header", v: 1, run: "old", cwd: "/x", argv: [], startedAt: 0 })]);
  const parsed = parseTrace(old);
  assert.equal(parsed.meta.piVersion, undefined);
  assert.deepEqual(parsed.records, []);
});

test("tracer reads PI_TRACE_PI_VERSION into the header and omits it when unset", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  const outA = join(dir, "a.jsonl");
  const outB = join(dir, "b.jsonl");
  const prevTrace = process.env.PI_TRACE;
  const prevVersion = process.env.PI_TRACE_PI_VERSION;
  try {
    const run = (out, version) => {
      process.env.PI_TRACE = out;
      if (version === undefined) delete process.env.PI_TRACE_PI_VERSION; else process.env.PI_TRACE_PI_VERSION = version;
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
      return parseTrace(readFileSync(out, "utf8")).meta;
    };
    assert.equal(run(outA, "1.11.0\n").piVersion, "1.11.0");
    assert.equal(run(outB, undefined).piVersion, undefined);
  } finally {
    if (prevTrace === undefined) delete process.env.PI_TRACE; else process.env.PI_TRACE = prevTrace;
    if (prevVersion === undefined) delete process.env.PI_TRACE_PI_VERSION; else process.env.PI_TRACE_PI_VERSION = prevVersion;
    rmSync(dir, { recursive: true, force: true });
  }
});

const writeFakePi = (path, versionLine) => {
  writeFileSync(path, `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
if (process.argv[2] === "--version") { ${versionLine ? `console.log(${JSON.stringify(versionLine)});` : ""} process.exit(0); }
writeFileSync(process.env.PI_TRACE, JSON.stringify({ type: "header", v: 1, run: "r", cwd: "/", argv: [], startedAt: 0, ...(process.env.PI_TRACE_PI_VERSION ? { piVersion: process.env.PI_TRACE_PI_VERSION } : {}) }) + "\\n");
`);
  chmodSync(path, 0o755);
};

const writeLoggingFakePi = (path) => {
  writeFileSync(path, `#!/usr/bin/env node
import { appendFileSync, copyFileSync } from "node:fs";
if (process.argv[2] === "--version") { console.log("1.10.0"); process.exit(0); }
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(2) }) + "\\n");
copyFileSync(process.env.FAKE_TRACE, process.env.PI_TRACE);
`);
  chmodSync(path, 0o755);
};

test("record CLI runs scenarios from the manifest, renders pages, and rebuilds the explorer", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fixture = join(dir, "fixture");
    mkdirSync(fixture);
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const manifest = [
      { id: "a", trace: "a/trace.jsonl", record: { cwd: "fixture", tools: "bash", prompt: "hello a", extensions: ["ext.js"] } },
      { id: "b", trace: "b/trace.jsonl", record: { cwd: "fixture", tools: "read", prompt: "hello b", extensions: [] } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const oneManifest = join(dir, "one.json");
    writeFileSync(oneManifest, JSON.stringify([manifest[0]]));
    const logPath = join(dir, "log.jsonl");
    const env = { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") };
    const run = (args, extraEnv = {}) => spawnSync(process.execPath, [root("tracer/record.mjs"), ...args], { encoding: "utf8", env: { ...env, ...extraEnv } });

    const one = run(["--scenario", "a", "--manifest", oneManifest, "--pi", fakePi, "--ext", "extra.js"]);
    assert.equal(one.status, 0, one.stderr);
    for (const f of ["a/trace.jsonl", "a/trace.html", "index.html"]) assert.equal(existsSync(join(dir, f)), true, f);
    const [call] = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(call.cwd, realpathSync(fixture));
    assert.equal(call.argv[call.argv.indexOf("-p") + 1], "hello a");
    assert.equal(call.argv[call.argv.indexOf("--tools") + 1], "bash");
    const extIdx = call.argv.indexOf(join(dir, "ext.js"));
    const extraIdx = call.argv.indexOf(root("extra.js"));
    assert.equal(call.argv[extIdx - 1], "-e");
    assert.equal(call.argv[extraIdx - 1], "-e");
    assert.ok(call.argv.indexOf(root("tracer/first.ts")) < extIdx && extIdx < extraIdx && extraIdx < call.argv.indexOf(root("tracer/last.ts")));

    const log2 = join(dir, "log2.jsonl");
    const all = run(["--scenario", "all", "--manifest", manifestPath, "--pi", fakePi, "--tools", "read"], { FAKE_LOG: log2 });
    assert.equal(all.status, 0, all.stderr);
    for (const f of ["b/trace.jsonl", "b/trace.html"]) assert.equal(existsSync(join(dir, f)), true, f);
    const calls = readFileSync(log2, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map((c) => c.argv[c.argv.indexOf("-p") + 1]), ["hello a", "hello b"]);
    for (const c of calls) {
      assert.equal(c.cwd, realpathSync(fixture));
      assert.equal(c.argv[c.argv.indexOf("--tools") + 1], "read");
    }

    const badDir = join(dir, "bad");
    mkdirSync(badDir);
    const badManifest = join(badDir, "scenarios.json");
    writeFileSync(badManifest, JSON.stringify([{ id: "x", trace: "t/trace.jsonl", record: { prompt: "hi" } }]));
    const bad = run(["--scenario", "nope", "--manifest", badManifest, "--pi", fakePi]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /nope/);
    assert.equal(existsSync(join(badDir, "t")), false);
    assert.equal(existsSync(join(badDir, "index.html")), false);

    const failPi = join(badDir, "fail-pi.mjs");
    writeFileSync(failPi, "#!/usr/bin/env node\nif (process.argv[2] === '--version') process.exit(0);\nprocess.exit(4);\n");
    chmodSync(failPi, 0o755);
    const failed = run(["--scenario", "x", "--manifest", badManifest, "--pi", failPi]);
    assert.equal(failed.status, 4);
    assert.equal(existsSync(join(badDir, "index.html")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scaffold creates a lab, records, appends manifest entry, and rebuilds explorer", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    mkdirSync(join(dir, "existing"));
    writeFileSync(join(dir, "existing", "trace.jsonl"), readFileSync(root("labs/01-the-loop/trace.jsonl"), "utf8"));
    const manifest = [
      { id: "existing", name: "Existing", description: "d", trace: "existing/trace.jsonl", record: { cwd: "existing/fixture", tools: "bash", prompt: "p", extensions: [] } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    const ext = join(dir, "ext.js");
    writeFileSync(ext, "// ext");
    const logPath = join(dir, "log.jsonl");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), "--new-lab", "my-lab", "--prompt", "hello lab", "--manifest", manifestPath, "--pi", fakePi, "--ext", ext], {
      encoding: "utf8",
      env: { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") },
    });
    assert.equal(r.status, 0, r.stderr);
    const labDir = join(dir, "my-lab");
    for (const f of ["trace.jsonl", "trace.html", "fixture"]) assert.equal(existsSync(join(labDir, f)), true, f);
    assert.equal(existsSync(join(dir, "index.html")), true);

    const updated = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(updated.length, 2);
    assert.deepEqual(updated[0], manifest[0]);
    const entry = updated[1];
    assert.equal(entry.id, "my-lab");
    assert.equal(entry.name, "my-lab");
    assert.equal(entry.description, "hello lab");
    assert.equal(entry.trace, "my-lab/trace.jsonl");
    assert.deepEqual(entry.record, { cwd: "my-lab/fixture", tools: "bash", prompt: "hello lab", extensions: ["ext.js"] });

    const [call] = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(call.cwd, realpathSync(join(labDir, "fixture")));
    assert.equal(call.argv[call.argv.indexOf("-p") + 1], "hello lab");
    assert.equal(call.argv[call.argv.indexOf("--tools") + 1], "bash");
    const extIdx = call.argv.indexOf(realpathSync(ext));
    assert.equal(call.argv[extIdx - 1], "-e");
    assert.ok(call.argv.indexOf(root("tracer/first.ts")) < extIdx && extIdx < call.argv.indexOf(root("tracer/last.ts")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scaffold reuses an existing fixture and stores portable ext paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const fixture = join(dir, "shared-fixture");
    mkdirSync(fixture);
    const extA = join(dir, "ext-a.js");
    const extB = join(dir, "ext-b.js");
    writeFileSync(extA, "// a");
    writeFileSync(extB, "// b");
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, "[]\n");
    const logPath = join(dir, "log.jsonl");
    const r = spawnSync(process.execPath, [
      root("tracer/record.mjs"), "--new-lab", "with-fixture", "--prompt", "hi", "--fixture", fixture,
      "--ext", extA, "--ext", extB, "--manifest", manifestPath, "--pi", fakePi,
    ], { encoding: "utf8", env: { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") } });
    assert.equal(r.status, 0, r.stderr);
    const labDir = join(dir, "with-fixture");
    assert.equal(existsSync(join(labDir, "fixture")), false);
    assert.equal(existsSync(join(labDir, "trace.jsonl")), true);

    const updated = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(updated.length, 1);
    const entry = updated[0];
    assert.equal(entry.record.cwd, "shared-fixture");
    assert.deepEqual(entry.record.extensions, ["ext-a.js", "ext-b.js"]);

    const [call] = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(call.cwd, realpathSync(fixture));
    const extIdxA = call.argv.indexOf(realpathSync(extA));
    const extIdxB = call.argv.indexOf(realpathSync(extB));
    assert.equal(call.argv[extIdxA - 1], "-e");
    assert.equal(call.argv[extIdxB - 1], "-e");
    assert.ok(call.argv.indexOf(root("tracer/first.ts")) < extIdxA && extIdxA < extIdxB && extIdxB < call.argv.indexOf(root("tracer/last.ts")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scaffold validation failures leave manifest and filesystem unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const manifestPath = join(dir, "scenarios.json");
    const original = JSON.stringify([{ id: "dup", name: "Dup", trace: "dup/trace.jsonl", record: { cwd: ".", tools: "bash", prompt: "p", extensions: [] } }], null, 2) + "\n";
    writeFileSync(manifestPath, original);
    const env = { ...process.env, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") };
    const run = (args) => spawnSync(process.execPath, [root("tracer/record.mjs"), ...args], { encoding: "utf8", env });

    const dup = run(["--new-lab", "dup", "--prompt", "p", "--manifest", manifestPath, "--pi", fakePi]);
    assert.equal(dup.status, 2);
    assert.match(dup.stderr, /already exists in manifest/);
    assert.equal(readFileSync(manifestPath, "utf8"), original);

    const labDir = join(dir, "existing-dir");
    mkdirSync(labDir);
    const existing = run(["--new-lab", "existing-dir", "--prompt", "p", "--manifest", manifestPath, "--pi", fakePi]);
    assert.equal(existing.status, 2);
    assert.match(existing.stderr, /lab directory already exists/);
    assert.equal(readFileSync(manifestPath, "utf8"), original);

    const missingFixture = run(["--new-lab", "m1", "--prompt", "p", "--fixture", join(dir, "nope"), "--manifest", manifestPath, "--pi", fakePi]);
    assert.equal(missingFixture.status, 2);
    assert.match(missingFixture.stderr, /fixture not found/);
    assert.equal(existsSync(join(dir, "m1")), false);

    const missingExt = run(["--new-lab", "m2", "--prompt", "p", "--ext", join(dir, "nope.js"), "--manifest", manifestPath, "--pi", fakePi]);
    assert.equal(missingExt.status, 2);
    assert.match(missingExt.stderr, /extension not found/);
    assert.equal(existsSync(join(dir, "m2")), false);

    const badName = run(["--new-lab", "Bad_Name", "--prompt", "p", "--manifest", manifestPath, "--pi", fakePi]);
    assert.equal(badName.status, 2);
    assert.match(badName.stderr, /invalid lab id/);
    assert.equal(readFileSync(manifestPath, "utf8"), original);

    const notArrayPath = join(dir, "notarray.json");
    writeFileSync(notArrayPath, "{}");
    const notArray = run(["--new-lab", "m3", "--prompt", "p", "--manifest", notArrayPath, "--pi", fakePi]);
    assert.equal(notArray.status, 2);
    assert.match(notArray.stderr, /not a JSON array/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scaffold failure cleanup removes created dirs, restores manifest, preserves pre-existing fixture", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const failPi = join(dir, "fail-pi.mjs");
    writeFileSync(failPi, "#!/usr/bin/env node\nif (process.argv[2] === '--version') process.exit(0);\nprocess.exit(4);\n");
    chmodSync(failPi, 0o755);
    const manifestPath = join(dir, "scenarios.json");
    const original = "[]\n";
    const run = (args) => {
      writeFileSync(manifestPath, original);
      return spawnSync(process.execPath, [root("tracer/record.mjs"), ...args], { encoding: "utf8", env: { ...process.env } });
    };

    const doomed = run(["--new-lab", "doomed", "--prompt", "p", "--manifest", manifestPath, "--pi", failPi]);
    assert.equal(doomed.status, 4);
    assert.equal(existsSync(join(dir, "doomed")), false);
    assert.equal(readFileSync(manifestPath, "utf8"), original);

    const fixture = join(dir, "shared-fixture");
    mkdirSync(fixture);
    writeFileSync(join(fixture, "keep.txt"), "keep");
    const withFixture = run(["--new-lab", "doomed2", "--prompt", "p", "--fixture", fixture, "--manifest", manifestPath, "--pi", failPi]);
    assert.equal(withFixture.status, 4);
    assert.equal(existsSync(join(dir, "doomed2")), false);
    assert.equal(existsSync(join(fixture, "keep.txt")), true);
    assert.equal(readFileSync(manifestPath, "utf8"), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record CLI passes the binary's version into the trace and warns on cited-version mismatch", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeFakePi(fakePi, "1.11.0");
    const out = join(dir, "trace.jsonl");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), out, "hi", "--pi", fakePi], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(parseTrace(readFileSync(out, "utf8")).meta.piVersion, "1.11.0");
    assert.match(r.stderr, /1\.11\.0/);
    assert.match(r.stderr, /1\.10\.0/);
    assert.equal(r.stderr.trim().split("\n").length, 1);

    const silentPi = join(dir, "silent-pi.mjs");
    writeFakePi(silentPi, "");
    const silentOut = join(dir, "silent.jsonl");
    const s = spawnSync(process.execPath, [root("tracer/record.mjs"), silentOut, "hi", "--pi", silentPi], { encoding: "utf8" });
    assert.equal(s.status, 0, s.stderr);
    assert.equal(s.stderr.trim(), "");
    assert.equal("piVersion" in parseTrace(readFileSync(silentOut, "utf8")).meta, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const buildDiffTrace = ({ piVersion, loadout, events = [] }) => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", cwd: "/cwd", argv: [], startedAt: 0, piVersion });
  w.header(loadout);
  for (const [event, firstData, lastData] of events) {
    w.record("first", event, firstData);
    w.record("last", event, lastData ?? firstData);
  }
  return linesToText(lines);
};

test("diff effective view uses last per pair else first and excludes loadout", () => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0 });
  w.header({ tools: [], activeTools: [], commands: [] });
  w.record("first", "input", { type: "input", text: "first-only" });
  w.record("first", "context", { type: "context", v: 1 });
  w.record("last", "context", { type: "context", v: 2 });
  const eff = effectiveRecords(parseTrace(linesToText(lines)));
  assert.deepEqual(eff.map((r) => r.event), ["input", "context"]);
  assert.equal(eff[0].data.text, "first-only");
  assert.equal(eff[1].data.v, 2);
});

test("stripVolatile drops timestamp keys recursively", () => {
  assert.deepEqual(
    stripVolatile({ a: 1, timestamp: 9, nested: { timestamp: 8, b: 2 }, list: [{ timestamp: 7, c: 3 }] }),
    { a: 1, nested: { b: 2 }, list: [{ c: 3 }] },
  );
});

test("diffPaths reports added, removed, and changed paths deterministically", () => {
  const out = diffPaths(
    { z: 1, nested: { x: 2 }, list: [1, 2] },
    { z: 2, nested: { y: 3 }, list: [1, 2, 3], extra: 4 },
    "root",
  );
  assert.deepEqual(out.map((e) => `${e.path}:${e.kind}`), [
    "root.extra:added",
    "root.list[2]:added",
    "root.nested.x:removed",
    "root.nested.y:added",
    "root.z:changed",
  ]);
});

test("diff ignores header run/cwd/argv/startedAt and record t and timestamp keys", () => {
  const make = ({ run, cwd, argv, startedAt, ts }) => {
    const lines = [];
    const w = createTraceWriter({ append: (l) => lines.push(l), run, cwd, argv, startedAt });
    w.header({ tools: [{ name: "bash" }], activeTools: ["bash"], commands: [] });
    w.record("first", "before_provider_request", { type: "before_provider_request", payload: { model: "m", timestamp: ts } });
    w.record("last", "before_provider_request", { type: "before_provider_request", payload: { model: "m", timestamp: ts + 1 } });
    return linesToText(lines);
  };
  const a = make({ run: "r1", cwd: "/a", argv: ["-x"], startedAt: 1, ts: 1000 });
  const b = make({ run: "r2", cwd: "/b", argv: ["-y"], startedAt: 2, ts: 2000 });
  const res = compareTraces(parseTrace(a), parseTrace(b), "a", "b");
  assert.equal(res.different, false);
  assert.ok(res.lines.includes("traces match"));
});

test("diff reports provider payload path changes with value summaries", () => {
  const make = (content) => buildDiffTrace({
    loadout: { tools: [], activeTools: [], commands: [] },
    events: [["before_provider_request", { type: "before_provider_request", payload: { model: "m", messages: [{ role: "system", content }] } }]],
  });
  const res = compareTraces(parseTrace(make("vanilla")), parseTrace(make("ponytail")), "a", "b");
  assert.equal(res.different, true);
  const text = res.lines.join("\n");
  assert.match(text, /payload\.messages\[0\]\.content changed/);
  assert.match(text, /vanilla/);
  assert.match(text, /ponytail/);
});

test("diff reports loadout command changes", () => {
  const make = (commands) => buildDiffTrace({ loadout: { tools: [], activeTools: [], commands }, events: [] });
  const res = compareTraces(parseTrace(make([])), parseTrace(make([{ name: "ponytail" }])), "a", "b");
  assert.equal(res.different, true);
  const text = res.lines.join("\n");
  assert.match(text, /commands\[0\] added/);
  assert.match(text, /ponytail/);
});

test("diff reports loop stop reason and token changes", () => {
  const make = (stopReason, totalTokens) => buildDiffTrace({
    loadout: { tools: [], activeTools: [], commands: [] },
    events: [["turn_end", { type: "turn_end", turnIndex: 0, message: { stopReason, usage: { totalTokens } }, continue: false, outcome: "completed" }]],
  });
  const res = compareTraces(parseTrace(make("toolUse", 976)), parseTrace(make("stop", 1166)), "a", "b");
  assert.equal(res.different, true);
  const text = res.lines.join("\n");
  assert.match(text, /message\.stopReason changed: "toolUse" -> "stop"/);
  assert.match(text, /message\.usage\.totalTokens changed: 976 -> 1166/);
});

test("diff reports event order changes at the first divergence", () => {
  const make = (events) => buildDiffTrace({ loadout: { tools: [], activeTools: [], commands: [] }, events });
  const a = make([
    ["input", { type: "input" }],
    ["context", { type: "context" }],
    ["turn_end", { type: "turn_end", turnIndex: 0 }],
  ]);
  const b = make([
    ["input", { type: "input" }],
    ["turn_end", { type: "turn_end", turnIndex: 0 }],
    ["context", { type: "context" }],
  ]);
  const res = compareTraces(parseTrace(a), parseTrace(b), "a", "b");
  assert.equal(res.different, true);
  assert.match(res.lines.join("\n"), /first divergence at index 1: context vs turn_end/);
});

test("diff reports missing and extra event names", () => {
  const make = (events) => buildDiffTrace({ loadout: { tools: [], activeTools: [], commands: [] }, events });
  const a = make([["input", { type: "input" }], ["context", { type: "context" }]]);
  const b = make([["input", { type: "input" }], ["turn_end", { type: "turn_end", turnIndex: 0 }]]);
  const res = compareTraces(parseTrace(a), parseTrace(b), "a", "b");
  assert.equal(res.different, true);
  const text = res.lines.join("\n");
  assert.match(text, /missing events \(first trace only\): context/);
  assert.match(text, /extra events \(second trace only\): turn_end/);
});

test("diff reports added and removed provider request turns", () => {
  const pr = (n) => ({ type: "before_provider_request", payload: { model: "m", messages: [{ role: "user", content: `turn ${n}` }] } });
  const make = (turns) => buildDiffTrace({
    loadout: { tools: [], activeTools: [], commands: [] },
    events: turns.map((t) => ["before_provider_request", pr(t)]),
  });
  const res = compareTraces(parseTrace(make([1])), parseTrace(make([1, 2])), "a", "b");
  assert.equal(res.different, true);
  assert.match(res.lines.join("\n"), /turn 1 only in second trace/);
});

test("diff warns on differing piVersion and shows absent without warning otherwise", () => {
  const make = (piVersion) => buildDiffTrace({ piVersion, loadout: { tools: [], activeTools: [], commands: [] }, events: [] });

  const differing = compareTraces(parseTrace(make("1.10.0")), parseTrace(make("1.11.0")), "a", "b");
  assert.equal(differing.different, false);
  assert.match(differing.lines.join("\n"), /pi versions differ \(1\.10\.0 vs 1\.11\.0\)/);
  assert.ok(differing.lines.includes("traces match"));

  const absent = compareTraces(parseTrace(make(undefined)), parseTrace(make(undefined)), "a", "b");
  assert.match(absent.lines.join("\n"), /a piVersion: absent/);
  assert.match(absent.lines.join("\n"), /b piVersion: absent/);
  assert.doesNotMatch(absent.lines.join("\n"), /pi versions differ/);

  const oneSided = compareTraces(parseTrace(make("1.10.0")), parseTrace(make(undefined)), "a", "b");
  assert.match(oneSided.lines.join("\n"), /a piVersion: 1\.10\.0/);
  assert.match(oneSided.lines.join("\n"), /b piVersion: absent/);
  assert.doesNotMatch(oneSided.lines.join("\n"), /pi versions differ/);
});

test("diff of committed vanilla vs ponytail names loadout command and payload/loop changes", () => {
  const a = parseTrace(readFileSync(root("labs/01-the-loop/trace.jsonl"), "utf8"));
  const b = parseTrace(readFileSync(root("labs/case-ponytail/trace.jsonl"), "utf8"));
  const res = compareTraces(a, b, "01-the-loop", "case-ponytail");
  assert.equal(res.different, true);
  const text = res.lines.join("\n");
  assert.match(text, /commands\[0\] added/);
  assert.match(text, /ponytail/);
  assert.match(text, /payload\.messages\[0\]\.content changed/);
  assert.match(text, /message\.usage\.totalTokens changed/);
  assert.match(text, /\(no differences\)/);
  assert.doesNotMatch(text, /traces match/);
});

test("diff parseArgs accepts two positionals plus --manifest and --help", () => {
  assert.deepEqual(parseDiffArgs(["a", "b"]), { a: "a", b: "b" });
  assert.deepEqual(parseDiffArgs(["a", "b", "--manifest", "m.json"]), { a: "a", b: "b", manifest: "m.json" });
  assert.equal(parseDiffArgs(["--help"]).help, true);
  assert.throws(() => parseDiffArgs([]), /expected two traces/);
  assert.throws(() => parseDiffArgs(["a"]), /expected two traces/);
  assert.throws(() => parseDiffArgs(["a", "b", "c"]), /unexpected argument: c/);
  assert.throws(() => parseDiffArgs(["a", "b", "--manifest"]), /--manifest needs a value/);
  assert.throws(() => parseDiffArgs(["a", "b", "--bogus"]), /unknown flag: --bogus/);
});

test("diff loadScenarios treats a missing default as empty and rejects explicit bad manifests", () => {
  assert.deepEqual(loadScenarios("/nonexistent/scenarios.json", false), []);
  assert.throws(() => loadScenarios("/nonexistent/scenarios.json", true), /cannot read manifest/);
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-diff-"));
  try {
    const notArray = join(dir, "notarray.json");
    writeFileSync(notArray, "{}");
    assert.throws(() => loadScenarios(notArray, true), /expected a JSON array/);
    const badJson = join(dir, "bad.json");
    writeFileSync(badJson, "{");
    assert.throws(() => loadScenarios(badJson, true), /invalid manifest/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diff resolveInputs resolves scenario ids via the manifest and paths otherwise", () => {
  const inputs = resolveInputs({ a: "01-the-loop", b: "labs/case-ponytail/trace.jsonl" }, root("."));
  assert.equal(inputs.a.label, "01-the-loop");
  assert.equal(inputs.a.path, root("labs/01-the-loop/trace.jsonl"));
  assert.equal(inputs.b.label, "labs/case-ponytail/trace.jsonl");
  assert.equal(inputs.b.path, root("labs/case-ponytail/trace.jsonl"));
});

test("diff CLI compares committed scenarios and exits 1 with the report", () => {
  const r = spawnSync(process.execPath, [root("tracer/diff.mjs"), "01-the-loop", "case-ponytail"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, "");
  for (const section of ["metadata:", "loadout:", "provider requests:", "loop:", "events:"]) {
    assert.match(r.stdout, new RegExp(section));
  }
  assert.match(r.stdout, /ponytail/);
  assert.match(r.stdout, /payload\.messages\[0\]\.content changed/);
  assert.doesNotMatch(r.stdout, /traces match/);
});

test("diff CLI reports traces match for a trace compared to itself", () => {
  const trace = root("labs/01-the-loop/trace.jsonl");
  const r = spawnSync(process.execPath, [root("tracer/diff.mjs"), trace, trace], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.match(r.stdout, /traces match/);
});

test("diff CLI exits 2 on a missing trace with no stdout report", () => {
  const r = spawnSync(process.execPath, [root("tracer/diff.mjs"), "missing.jsonl", root("labs/01-the-loop/trace.jsonl")], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /missing\.jsonl/);
  assert.equal(r.stdout, "");
});

test("diff CLI exits 2 on an unparseable trace with no stdout report", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-diff-"));
  try {
    const bad = join(dir, "bad.jsonl");
    writeFileSync(bad, "not json\n");
    const r = spawnSync(process.execPath, [root("tracer/diff.mjs"), bad, root("labs/01-the-loop/trace.jsonl")], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /bad\.jsonl/);
    assert.equal(r.stdout, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diff CLI exits 2 on bad arguments", () => {
  const run = (args) => spawnSync(process.execPath, [root("tracer/diff.mjs"), ...args], { encoding: "utf8" });
  for (const args of [[], ["only-one"]]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /usage:/);
    assert.equal(r.stdout, "");
  }
  const extra = run(["a", "b", "c"]);
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /unexpected argument: c/);
  assert.equal(extra.stdout, "");
});

test("diff CLI exits 2 on an unreadable explicit manifest", () => {
  const r = spawnSync(process.execPath, [root("tracer/diff.mjs"), "a", "b", "--manifest", "/nonexistent/manifest.json"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot read manifest/);
  assert.equal(r.stdout, "");
});

// ---- offline replay (slice 09) ----

const buildReplayTrace = (events) => {
  const lines = [];
  const w = createTraceWriter({ append: (l) => lines.push(l), run: "r", startedAt: 0 });
  w.header();
  for (const [event, data] of events) w.record("first", event, data);
  return linesToText(lines);
};

test("record CLI parses --live and --replay and rejects conflicts", () => {
  assert.equal(parseArgs(["out.jsonl", "hi", "--live"]).live, true);
  assert.equal(parseArgs(["out.jsonl", "hi", "--replay", "fx.json"]).replay, "fx.json");
  assert.equal(parseArgs(["--scenario", "01-the-loop", "--live"]).live, true);
  assert.equal(parseArgs(["--scenario", "01-the-loop", "--replay", "fx.json"]).replay, "fx.json");
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--replay"]), /--replay needs a value/);
  assert.throws(() => parseArgs(["out.jsonl", "hi", "--live", "--replay", "fx.json"]), /--live and --replay cannot be used together/);
  assert.throws(() => parseArgs(["--new-lab", "x", "--prompt", "p", "--live"]), /--live cannot be used with --new-lab/);
  assert.throws(() => parseArgs(["--new-lab", "x", "--prompt", "p", "--replay", "fx.json"]), /--replay cannot be used with --new-lab/);
});

test("resolveScenario resolves record.replay and rejects bad values", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const manifest = [
      { id: "ok", trace: "t.jsonl", record: { prompt: "hi", replay: "t/replay.json" } },
      { id: "none", trace: "t.jsonl", record: { prompt: "hi" } },
      { id: "bad1", trace: "t.jsonl", record: { prompt: "hi", replay: "" } },
      { id: "bad2", trace: "t.jsonl", record: { prompt: "hi", replay: 1 } },
      { id: "bad3", trace: "t.jsonl", record: { prompt: "hi", replay: null } },
    ];
    assert.equal(resolveScenario(manifest, "ok", dir).replay, join(dir, "t/replay.json"));
    assert.equal(resolveScenario(manifest, "none", dir).replay, undefined);
    assert.throws(() => resolveScenario(manifest, "bad1", dir), /record\.replay/);
    assert.throws(() => resolveScenario(manifest, "bad2", dir), /record\.replay/);
    assert.throws(() => resolveScenario(manifest, "bad3", dir), /record\.replay/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("replay buildCommand inserts replay.ts, --offline/--model, and PI_REPLAY env", () => {
  const replay = { path: "/abs/fx.json", provider: "deepseek", model: "deepseek-flash", api: "openai-completions" };
  const command = buildCommand({ outPath: "out/trace.jsonl", prompt: "hello", extensions: ["ext.ts"], dir: "/repo/tracer", replay });
  assert.deepEqual(command.args, [
    "-ne", "-ns", "-np", "-nc", "--no-session", "--tools", "bash",
    "-e", "/repo/tracer/first.ts", "-e", "/repo/tracer/replay.ts",
    "-e", root("ext.ts"), "-e", "/repo/tracer/last.ts",
    "-p", "hello",
    "--offline", "--model", "deepseek/deepseek-flash",
  ]);
  assert.equal(command.env.PI_TRACE, root("out/trace.jsonl"));
  assert.equal(command.env.PI_REPLAY, "/abs/fx.json");
  assert.ok(command.args.indexOf("/repo/tracer/first.ts") < command.args.indexOf("/repo/tracer/replay.ts"));
  assert.ok(command.args.indexOf("/repo/tracer/replay.ts") < command.args.indexOf(root("ext.ts")));
  assert.ok(command.args.indexOf(root("ext.ts")) < command.args.indexOf("/repo/tracer/last.ts"));
});

test("discovery replay buildCommand keeps -a and appends --offline/--model", () => {
  const replay = { path: "/abs/fx.json", provider: "deepseek", model: "deepseek-flash", api: "openai-completions" };
  const command = buildCommand({ outPath: "trace.jsonl", prompt: "/brief", discovery: true, dir: "/repo/tracer", replay });
  assert.deepEqual(command.args.slice(0, 3), ["-ne", "-a", "--no-session"]);
  assert.deepEqual(command.args.slice(-3), ["--offline", "--model", "deepseek/deepseek-flash"]);
  assert.ok(command.args.includes("/repo/tracer/replay.ts"));
});

test("readReplayFixture validates fixture shape before returning", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const good = join(dir, "good.json");
    writeFileSync(good, JSON.stringify({ provider: "deepseek", model: "deepseek-flash", api: "openai-completions", turns: [{ request: {}, response: {} }] }));
    const fx = readReplayFixture(good);
    assert.equal(fx.provider, "deepseek");
    assert.equal(fx.model, "deepseek-flash");
    assert.equal(fx.api, "openai-completions");
    assert.equal(fx.path, good);

    const missing = join(dir, "missing.json");
    assert.throws(() => readReplayFixture(missing), /cannot read replay fixture/);

    const badJson = join(dir, "bad.json");
    writeFileSync(badJson, "{");
    assert.throws(() => readReplayFixture(badJson), /cannot parse replay fixture/);

    const noProvider = join(dir, "noprovider.json");
    writeFileSync(noProvider, JSON.stringify({ model: "m", api: "a", turns: [{}] }));
    assert.throws(() => readReplayFixture(noProvider), /missing provider/);

    const noTurns = join(dir, "noturns.json");
    writeFileSync(noTurns, JSON.stringify({ provider: "p", model: "m", api: "a", turns: [] }));
    assert.throws(() => readReplayFixture(noTurns), /has no turns/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("extract-replay CLI builds a deterministic fixture from a committed trace", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const out = join(dir, "replay.json");
    const r = spawnSync(process.execPath, [root("tracer/extract-replay.mjs"), root("labs/01-the-loop/trace.jsonl"), "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const fixture = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(fixture.provider, "deepseek");
    assert.equal(fixture.model, "deepseek-flash");
    assert.equal(fixture.api, "openai-completions");
    assert.equal(fixture.turns.length, 2);

    const { records } = parseTrace(readFileSync(root("labs/01-the-loop/trace.jsonl"), "utf8"));
    const firsts = records.filter((rec) => rec.phase === "first");
    const reqs = firsts.filter((rec) => rec.event === "before_provider_request").map((rec) => rec.data.payload);
    const replies = firsts.filter((rec) => rec.event === "message_end" && rec.data?.message?.role === "assistant").map((rec) => rec.data.message);
    assert.equal(reqs.length, 2);
    assert.equal(replies.length, 2);
    assert.deepEqual(fixture.turns.map((t) => t.request), reqs);
    assert.deepEqual(fixture.turns.map((t) => t.response), replies);
    assert.equal(fixture.turns[0].response.stopReason, "toolUse");
    assert.equal(fixture.turns[1].response.stopReason, "stop");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("extract-replay CLI exits 1 with no output file when the trace has no turns", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const trace = join(dir, "trace.jsonl");
    writeFileSync(trace, buildReplayTrace([["input", { type: "input", text: "hi" }]]));
    const out = join(dir, "replay.json");
    const r = spawnSync(process.execPath, [root("tracer/extract-replay.mjs"), trace, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no model turns found in trace/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("extract-replay CLI exits 1 when a request has no assistant reply", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const trace = join(dir, "trace.jsonl");
    writeFileSync(trace, buildReplayTrace([["before_provider_request", { type: "before_provider_request", payload: { model: "deepseek-flash" } }]]));
    const out = join(dir, "replay.json");
    const r = spawnSync(process.execPath, [root("tracer/extract-replay.mjs"), trace, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /without a following assistant reply/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("extract-replay CLI exits 1 when turns disagree on provider/model/api", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const msg = (provider) => ({ type: "message_end", message: { role: "assistant", provider, model: "deepseek-flash", api: "openai-completions" } });
    const trace = join(dir, "trace.jsonl");
    writeFileSync(trace, buildReplayTrace([
      ["before_provider_request", { type: "before_provider_request", payload: { model: "deepseek-flash" } }],
      ["message_end", msg("deepseek")],
      ["before_provider_request", { type: "before_provider_request", payload: { model: "deepseek-flash" } }],
      ["message_end", msg("other")],
    ]));
    const out = join(dir, "replay.json");
    const r = spawnSync(process.execPath, [root("tracer/extract-replay.mjs"), trace, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /turns disagree on provider\/model\/api/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record CLI replays scenarios offline by default and --live records live", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fixture = join(dir, "fixture");
    mkdirSync(fixture);
    const fakePi = join(dir, "fake-pi.mjs");
    writeFileSync(fakePi, `#!/usr/bin/env node
import { appendFileSync, copyFileSync } from "node:fs";
if (process.argv[2] === "--version") { console.log("1.10.0"); process.exit(0); }
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(2), piReplay: process.env.PI_REPLAY ?? null }) + "\\n");
copyFileSync(process.env.FAKE_TRACE, process.env.PI_TRACE);
`);
    chmodSync(fakePi, 0o755);
    const replayFx = join(dir, "replay.json");
    writeFileSync(replayFx, JSON.stringify({ provider: "deepseek", model: "deepseek-flash", api: "openai-completions", turns: [{ request: {}, response: {} }] }));
    const manifest = [
      { id: "a", trace: "a/trace.jsonl", record: { cwd: "fixture", tools: "bash", prompt: "hello a", extensions: [], replay: "replay.json" } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const env = { ...process.env, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") };
    const run = (args, log) => spawnSync(process.execPath, [root("tracer/record.mjs"), ...args], { encoding: "utf8", env: { ...env, FAKE_LOG: log } });

    const log1 = join(dir, "log1.jsonl");
    const replayRun = run(["--scenario", "a", "--manifest", manifestPath, "--pi", fakePi], log1);
    assert.equal(replayRun.status, 0, replayRun.stderr);
    const [replayCall] = readFileSync(log1, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(replayCall.piReplay, replayFx);
    assert.equal(replayCall.argv[replayCall.argv.indexOf("--offline")], "--offline");
    assert.equal(replayCall.argv[replayCall.argv.indexOf("--model") + 1], "deepseek/deepseek-flash");
    assert.equal(replayCall.argv[replayCall.argv.indexOf("-p") + 1], "hello a");
    const rFirst = replayCall.argv.indexOf(root("tracer/first.ts"));
    const rReplay = replayCall.argv.indexOf(root("tracer/replay.ts"));
    const rLast = replayCall.argv.indexOf(root("tracer/last.ts"));
    assert.ok(rFirst < rReplay && rReplay < rLast);

    const log2 = join(dir, "log2.jsonl");
    const liveRun = run(["--scenario", "a", "--manifest", manifestPath, "--pi", fakePi, "--live"], log2);
    assert.equal(liveRun.status, 0, liveRun.stderr);
    const [liveCall] = readFileSync(log2, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(liveCall.piReplay, null);
    assert.ok(!liveCall.argv.includes(root("tracer/replay.ts")));
    assert.ok(!liveCall.argv.includes("--offline"));
    assert.ok(!liveCall.argv.includes("--model"));
    assert.equal(liveCall.argv[liveCall.argv.indexOf("-p") + 1], "hello a");

    const overrideFx = join(dir, "override.json");
    writeFileSync(overrideFx, JSON.stringify({ provider: "p", model: "m", api: "a", turns: [{}] }));
    const log3 = join(dir, "log3.jsonl");
    const overrideRun = run(["--scenario", "a", "--manifest", manifestPath, "--pi", fakePi, "--replay", overrideFx], log3);
    assert.equal(overrideRun.status, 0, overrideRun.stderr);
    const [overrideCall] = readFileSync(log3, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(overrideCall.piReplay, overrideFx);
    assert.equal(overrideCall.argv[overrideCall.argv.indexOf("--model") + 1], "p/m");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record CLI passes record.model to live runs", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const manifest = [
      { id: "a", trace: "a/trace.jsonl", record: { cwd: ".", prompt: "hello", model: "opencode-go/claude-haiku-5-5" } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const logPath = join(dir, "log.jsonl");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), "--scenario", "a", "--manifest", manifestPath, "--pi", fakePi, "--live"], {
      encoding: "utf8",
      env: { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") },
    });
    assert.equal(r.status, 0, r.stderr);
    const [call] = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(call.argv[call.argv.indexOf("--model") + 1], "opencode-go/claude-haiku-5-5");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record CLI rejects a scenario model that disagrees with its replay fixture", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const replayFx = join(dir, "replay.json");
    writeFileSync(replayFx, JSON.stringify({ provider: "deepseek", model: "deepseek-flash", api: "openai-completions", turns: [{}] }));
    const manifest = [
      { id: "a", trace: "a/trace.jsonl", record: { cwd: ".", prompt: "hello", model: "opencode-go/claude-haiku-5-5", replay: "replay.json" } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const logPath = join(dir, "log.jsonl");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), "--scenario", "a", "--manifest", manifestPath, "--pi", fakePi], {
      encoding: "utf8",
      env: { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /does not match replay fixture model deepseek\/deepseek-flash/);
    assert.equal(existsSync(logPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record CLI exits 1 before spawn when a scenario replay fixture is invalid", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-slices-"));
  try {
    const fakePi = join(dir, "fake-pi.mjs");
    writeLoggingFakePi(fakePi);
    const manifest = [
      { id: "a", trace: "a/trace.jsonl", record: { cwd: ".", tools: "bash", prompt: "hello a", extensions: [], replay: "missing.json" } },
    ];
    const manifestPath = join(dir, "scenarios.json");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const logPath = join(dir, "log.jsonl");
    const r = spawnSync(process.execPath, [root("tracer/record.mjs"), "--scenario", "a", "--manifest", manifestPath, "--pi", fakePi], {
      encoding: "utf8",
      env: { ...process.env, FAKE_LOG: logPath, FAKE_TRACE: root("labs/01-the-loop/trace.jsonl") },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /cannot read replay fixture/);
    assert.equal(existsSync(logPath), false); // pi never spawned
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
