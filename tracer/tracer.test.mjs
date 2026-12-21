// Run: node --test render/render.test.mjs tracer/tracer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrace, createTraceWriter } from "./format.mjs";
import { buildCommand, parseArgs, resolveScenario } from "./record.mjs";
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
