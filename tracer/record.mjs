#!/usr/bin/env node
// Record one pi run between the two tracers, then optionally render it.
// Usage: node tracer/record.mjs --scenario <id|all> [--manifest <path>] [--ext <path>]... [--tools bash] [--pi pi] [-- <extra pi args>]
//        node tracer/record.mjs <trace.jsonl> "<prompt>" [--ext <path>]... [--html <page.html>] [--tools bash] [-- <extra pi args>]
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tracerDir = dirname(fileURLToPath(import.meta.url));
const renderScript = join(tracerDir, "../render/trace-to-html.mjs");
const DEFAULT_MANIFEST = join(tracerDir, "../labs/scenarios.json");
const USAGE = "usage: node tracer/record.mjs --scenario <id|all> [--manifest <path>] [--ext <path>]... [--tools bash] [--pi pi] [--live] [--replay <fixture.json>] [-- <extra pi args>]\n" +
  "       node tracer/record.mjs <trace.jsonl> \"<prompt>\" [--ext <path>]... [--html <page.html>] [--tools bash] [--live] [--replay <fixture.json>] [-- <extra pi args>]\n" +
  "       node tracer/record.mjs --new-lab <id> --prompt \"<text>\" [--manifest <path>] [--fixture <dir>] [--ext <path>]... [--tools bash] [--pi pi]";

const expandHome = (p) => p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : p;

const fail = (message, exitCode) => {
  const err = new Error(message);
  err.exitCode = exitCode;
  return err;
};

export function parseArgs(argv) {
  const opts = { extensions: [], extra: [] };
  const positional = [];
  const valueFor = (flag, value) => {
    if (value === undefined) throw new Error(`${flag} needs a value`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--ext") opts.extensions.push(valueFor(a, argv[++i]));
    else if (a === "--html") opts.html = valueFor(a, argv[++i]);
    else if (a === "--tools") opts.tools = valueFor(a, argv[++i]);
    else if (a === "--pi") opts.pi = valueFor(a, argv[++i]);
    else if (a === "--scenario") opts.scenario = valueFor(a, argv[++i]);
    else if (a === "--new-lab") opts.newLab = valueFor(a, argv[++i]);
    else if (a === "--prompt") opts.prompt = valueFor(a, argv[++i]);
    else if (a === "--fixture") opts.fixture = valueFor(a, argv[++i]);
    else if (a === "--manifest") opts.manifest = valueFor(a, argv[++i]);
    else if (a === "--live") opts.live = true;
    else if (a === "--replay") opts.replay = valueFor(a, argv[++i]);
    else if (a === "--") { opts.extra = argv.slice(i + 1); break; }
    else positional.push(a);
  }
  if (opts.help) return opts;
  if (opts.live && opts.replay !== undefined) throw new Error("--live and --replay cannot be used together");
  if (opts.newLab === undefined) {
    if (opts.prompt !== undefined) throw new Error("--prompt requires --new-lab");
    if (opts.fixture !== undefined) throw new Error("--fixture requires --new-lab");
  }
  if (opts.newLab !== undefined) {
    if (!opts.newLab) throw new Error("--new-lab needs a value");
    if (opts.scenario !== undefined) throw new Error("--new-lab cannot be used with --scenario");
    if (positional.length) throw new Error(`unexpected argument: ${positional[0]}`);
    if (opts.html !== undefined) throw new Error("--html cannot be used with --new-lab");
    if (opts.live) throw new Error("--live cannot be used with --new-lab");
    if (opts.replay !== undefined) throw new Error("--replay cannot be used with --new-lab");
    if (opts.prompt === undefined) throw new Error("--new-lab requires --prompt");
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(opts.newLab)) throw new Error(`invalid lab id: ${opts.newLab}`);
    opts.manifest ??= DEFAULT_MANIFEST;
    opts.tools ??= "bash";
    return opts;
  }
  if (opts.scenario !== undefined) {
    if (!opts.scenario) throw new Error("--scenario needs a value");
    if (positional.length) throw new Error(`unexpected argument: ${positional[0]}`);
    if (opts.html !== undefined) throw new Error("--html cannot be used with --scenario");
    opts.manifest ??= DEFAULT_MANIFEST;
    return opts;
  }
  if (opts.manifest !== undefined) throw new Error("--manifest requires --scenario");
  if (positional.length > 2) throw new Error(`unexpected argument: ${positional[2]}`);
  [opts.outPath, opts.prompt] = positional;
  if (!opts.outPath) throw new Error("missing trace path");
  if (opts.prompt === undefined && !opts.extra.length) throw new Error("missing prompt (or pass pi args after --)");
  return opts;
}

export function resolveScenario(manifest, id, manifestDir) {
  const raw = manifest.find((s) => s.id === id);
  if (!raw) throw new Error(`unknown scenario: ${id}`);
  const rec = raw.record;
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) throw new Error(`scenario ${id} is missing record block`);
  if (typeof rec.prompt !== "string" || !rec.prompt.trim()) throw new Error(`scenario ${id} is missing record.prompt`);
  if (typeof raw.trace !== "string" || !raw.trace) throw new Error(`scenario ${id} is missing trace`);
  const base = resolve(manifestDir);
  const exts = rec.extensions ?? [];
  if (!Array.isArray(exts) || exts.some((e) => typeof e !== "string" || !e)) throw new Error(`scenario ${id} has invalid record.extensions`);
  const trace = resolve(base, raw.trace);
  if (rec.discovery !== undefined && typeof rec.discovery !== "boolean") {
    throw new Error(`scenario ${id} has non-boolean record.discovery`);
  }
  if (rec.replay !== undefined && (typeof rec.replay !== "string" || !rec.replay)) {
    throw new Error(`scenario ${id} has invalid record.replay`);
  }
  if (rec.model !== undefined && (typeof rec.model !== "string" || !rec.model.trim())) {
    throw new Error(`scenario ${id} has invalid record.model`);
  }
  return {
    id,
    prompt: rec.prompt,
    cwd: resolve(base, rec.cwd ?? "."),
    tools: rec.tools ?? "bash",
    model: rec.model,
    discovery: rec.discovery === true,
    extensions: exts.map((e) => resolve(base, expandHome(e))),
    trace,
    html: trace.endsWith(".jsonl") ? `${trace.slice(0, -6)}.html` : `${trace}.html`,
    replay: rec.replay ? resolve(base, rec.replay) : undefined,
    raw,
  };
}

export function buildCommand({ outPath, prompt, extensions = [], extra = [], tools = "bash", model, pi = "pi", dir = tracerDir, discovery = false, replay }) {
  const args = discovery ? ["-ne", "-a", "--no-session"] : ["-ne", "-ns", "-np", "-nc", "--no-session"];
  if (tools) args.push("--tools", tools);
  if (!replay && model) args.push("--model", model);
  args.push("-e", join(dir, "first.ts"));
  if (replay) args.push("-e", join(dir, "replay.ts"));
  for (const ext of extensions) args.push("-e", resolve(ext));
  args.push("-e", join(dir, "last.ts"));
  if (extra.length) args.push(...extra);
  else args.push("-p", prompt);
  if (replay) args.push("--offline", "--model", `${replay.provider}/${replay.model}`);
  const env = { PI_TRACE: resolve(outPath) };
  if (replay) env.PI_REPLAY = replay.path;
  return { cmd: pi, args, env };
}

export function readReplayFixture(replayPath) {
  let text;
  try {
    text = readFileSync(replayPath, "utf8");
  } catch (err) {
    throw fail(`cannot read replay fixture ${replayPath}: ${err.message}`, 1);
  }
  let fixture;
  try {
    fixture = JSON.parse(text);
  } catch (err) {
    throw fail(`cannot parse replay fixture ${replayPath}: ${err.message}`, 1);
  }
  if (!fixture || typeof fixture !== "object" || Array.isArray(fixture)) throw fail(`replay fixture ${replayPath} is not an object`, 1);
  if (typeof fixture.provider !== "string" || !fixture.provider) throw fail(`replay fixture ${replayPath} is missing provider`, 1);
  if (typeof fixture.model !== "string" || !fixture.model) throw fail(`replay fixture ${replayPath} is missing model`, 1);
  if (typeof fixture.api !== "string" || !fixture.api) throw fail(`replay fixture ${replayPath} is missing api`, 1);
  if (!Array.isArray(fixture.turns) || !fixture.turns.length) throw fail(`replay fixture ${replayPath} has no turns`, 1);
  return { path: resolve(replayPath), provider: fixture.provider, model: fixture.model, api: fixture.api };
}

const SITES_PATH = join(tracerDir, "../render/sites/pi-1.10.0.json");

function citedVersion() {
  try { return JSON.parse(readFileSync(SITES_PATH, "utf8")).pi; } catch { return undefined; }
}

function piVersionOf(cmd) {
  const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
  const version = r.status === 0 ? String(r.stdout ?? "").split("\n")[0].trim() : "";
  return version || undefined;
}

function recordRun(opts, outPath, prompt, extensions, cwd, replay) {
  mkdirSync(dirname(outPath), { recursive: true });
  const command = buildCommand({ ...opts, outPath, prompt, extensions, replay });
  const version = piVersionOf(command.cmd);
  if (version) command.env.PI_TRACE_PI_VERSION = version;
  const cited = citedVersion();
  if (version && cited && version !== cited) {
    console.error(`[pi-slices] recorded with pi ${version}, but source citations are for pi ${cited}; cited lines may not match this run`);
  }
  const result = spawnSync(command.cmd, command.args, { stdio: "inherit", env: { ...process.env, ...command.env }, ...(cwd ? { cwd } : {}) });
  if (result.error) throw fail(`cannot run ${command.cmd}: ${result.error.message}`, 1);
  if (result.status !== 0) throw fail(`pi exited with status ${result.status}`, result.status ?? 1);
  console.log(`trace: ${outPath}`);
}

function renderPage(tracePath, htmlPath) {
  mkdirSync(dirname(htmlPath), { recursive: true });
  const render = spawnSync(process.execPath, [renderScript, tracePath, htmlPath], { stdio: "inherit" });
  if (render.status !== 0) throw fail(`render failed with status ${render.status}`, render.status ?? 1);
}

// Store a path relative to the manifest dir (or home) so the manifest is stable across cwd and machines.
const portablePath = (absPath, manifestDir) => {
  const rel = relative(manifestDir, absPath);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
  const fromHome = relative(homedir(), absPath);
  if (fromHome && !fromHome.startsWith("..") && !isAbsolute(fromHome)) return join("~", fromHome);
  return absPath;
};

function scaffoldLab(opts) {
  const id = opts.newLab;
  const manifestPath = resolve(opts.manifest);
  const manifestDir = dirname(manifestPath);
  let manifestText;
  let manifest;
  try {
    manifestText = readFileSync(manifestPath, "utf8");
    manifest = JSON.parse(manifestText);
  } catch (err) {
    throw fail(`cannot read manifest ${manifestPath}: ${err.message}`, 2);
  }
  if (!Array.isArray(manifest)) throw fail(`manifest is not a JSON array: ${manifestPath}`, 2);
  if (manifest.some((s) => s.id === id)) throw fail(`lab ${id} already exists in manifest`, 2);

  const manifestDirReal = realpathSync(manifestDir);
  const labDir = join(manifestDir, id);
  if (existsSync(labDir)) throw fail(`lab directory already exists: ${labDir}`, 2);

  let fixtureAbs;
  let cwdPortable;
  if (opts.fixture !== undefined) {
    const fixturePath = resolve(opts.fixture);
    if (!existsSync(fixturePath)) throw fail(`fixture not found: ${opts.fixture}`, 2);
    fixtureAbs = realpathSync(fixturePath);
    if (!statSync(fixtureAbs).isDirectory()) throw fail(`fixture is not a directory: ${opts.fixture}`, 2);
    cwdPortable = portablePath(fixtureAbs, manifestDirReal);
  } else {
    cwdPortable = `${id}/fixture`;
  }

  const extAbs = opts.extensions.map((e) => {
    const p = resolve(e);
    if (!existsSync(p)) throw fail(`extension not found: ${e}`, 2);
    return realpathSync(p);
  });
  const extPortable = extAbs.map((p) => portablePath(p, manifestDirReal));

  let manifestWritten = false;
  try {
    mkdirSync(labDir, { recursive: true });
    const cwd = opts.fixture !== undefined ? fixtureAbs : join(labDir, "fixture");
    if (opts.fixture === undefined) mkdirSync(cwd, { recursive: true });
    const trace = join(labDir, "trace.jsonl");
    recordRun({ ...opts, tools: opts.tools }, trace, opts.prompt, extAbs, cwd);
    renderPage(trace, join(labDir, "trace.html"));
    manifest.push({ id, name: id, description: opts.prompt, trace: `${id}/trace.jsonl`, record: { cwd: cwdPortable, tools: opts.tools, prompt: opts.prompt, extensions: extPortable } });
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    manifestWritten = true;
    const explorer = join(manifestDir, "index.html");
    const render = spawnSync(process.execPath, [renderScript, "--explorer", manifestPath, explorer], { stdio: "inherit" });
    if (render.status !== 0) throw fail(`explorer render failed (status ${render.status})`, render.status ?? 1);
    console.log(`created lab ${id}`);
  } catch (err) {
    if (manifestWritten) writeFileSync(manifestPath, manifestText);
    rmSync(labDir, { recursive: true, force: true });
    throw err;
  }
}

const exitOnFailure = (err) => {
  if (err && typeof err.exitCode === "number") {
    console.error(err.message);
    process.exit(err.exitCode);
  }
  throw err;
};

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exit(2);
  }
  if (opts.help) return console.log(USAGE);
  if (opts.newLab !== undefined) {
    try {
      scaffoldLab(opts);
    } catch (err) {
      exitOnFailure(err);
    }
    return;
  }
  if (opts.scenario !== undefined) {
    const manifestPath = resolve(opts.manifest);
    let scenarios;
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      const ids = opts.scenario === "all" ? manifest.map((s) => s.id) : [opts.scenario];
      if (!ids.length) throw new Error(`manifest has no scenarios: ${manifestPath}`);
      scenarios = ids.map((id) => resolveScenario(manifest, id, dirname(manifestPath)));
    } catch (err) {
      console.error(`[pi-slices] ${err.message}`);
      process.exit(2);
    }
    try {
      for (const sc of scenarios) {
        const tools = opts.tools !== undefined ? opts.tools : sc.tools;
        const replayPath = opts.live ? undefined : (opts.replay !== undefined ? resolve(opts.replay) : sc.replay);
        const replay = replayPath ? readReplayFixture(replayPath) : undefined;
        if (replay && sc.model && sc.model !== `${replay.provider}/${replay.model}`) {
          throw fail(`scenario ${sc.id} record.model ${sc.model} does not match replay fixture model ${replay.provider}/${replay.model}`, 1);
        }
        recordRun({ ...opts, tools, model: sc.model, discovery: sc.discovery }, sc.trace, sc.prompt, [...sc.extensions, ...opts.extensions], sc.cwd, replay);
        renderPage(sc.trace, sc.html);
      }
      const explorer = join(dirname(manifestPath), "index.html");
      const render = spawnSync(process.execPath, [renderScript, "--explorer", manifestPath, explorer], { stdio: "inherit" });
      if (render.status !== 0) throw fail(`explorer render failed (status ${render.status})`, render.status ?? 1);
    } catch (err) {
      exitOnFailure(err);
    }
    return;
  }
  const outPath = resolve(opts.outPath);
  try {
    const replay = opts.live ? undefined : (opts.replay !== undefined ? readReplayFixture(resolve(opts.replay)) : undefined);
    recordRun(opts, outPath, opts.prompt, opts.extensions, undefined, replay);
    if (opts.html) renderPage(outPath, resolve(opts.html));
  } catch (err) {
    exitOnFailure(err);
  }
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) main();
