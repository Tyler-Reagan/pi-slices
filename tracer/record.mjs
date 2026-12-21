#!/usr/bin/env node
// Record one pi run between the two tracers, then optionally render it.
// Usage: node tracer/record.mjs --scenario <id|all> [--manifest <path>] [--ext <path>]... [--tools bash] [--pi pi] [-- <extra pi args>]
//        node tracer/record.mjs <trace.jsonl> "<prompt>" [--ext <path>]... [--html <page.html>] [--tools bash] [-- <extra pi args>]
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tracerDir = dirname(fileURLToPath(import.meta.url));
const renderScript = join(tracerDir, "../render/trace-to-html.mjs");
const DEFAULT_MANIFEST = join(tracerDir, "../labs/scenarios.json");
const USAGE = "usage: node tracer/record.mjs --scenario <id|all> [--manifest <path>] [--ext <path>]... [--tools bash] [--pi pi] [-- <extra pi args>]\n" +
  "       node tracer/record.mjs <trace.jsonl> \"<prompt>\" [--ext <path>]... [--html <page.html>] [--tools bash] [-- <extra pi args>]";

const expandHome = (p) => p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : p;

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
    else if (a === "--manifest") opts.manifest = valueFor(a, argv[++i]);
    else if (a === "--") { opts.extra = argv.slice(i + 1); break; }
    else positional.push(a);
  }
  if (opts.help) return opts;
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
  return {
    id,
    prompt: rec.prompt,
    cwd: resolve(base, rec.cwd ?? "."),
    tools: rec.tools ?? "bash",
    extensions: exts.map((e) => resolve(base, expandHome(e))),
    trace,
    html: trace.endsWith(".jsonl") ? `${trace.slice(0, -6)}.html` : `${trace}.html`,
    raw,
  };
}

export function buildCommand({ outPath, prompt, extensions = [], extra = [], tools = "bash", pi = "pi", dir = tracerDir }) {
  const args = ["-ne", "-ns", "-np", "--no-session"];
  if (tools) args.push("--tools", tools);
  args.push("-e", join(dir, "first.ts"));
  for (const ext of extensions) args.push("-e", resolve(ext));
  args.push("-e", join(dir, "last.ts"));
  if (extra.length) args.push(...extra);
  else args.push("-p", prompt);
  return { cmd: pi, args, env: { PI_TRACE: resolve(outPath) } };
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

function recordRun(opts, outPath, prompt, extensions, cwd) {
  mkdirSync(dirname(outPath), { recursive: true });
  const command = buildCommand({ ...opts, outPath, prompt, extensions });
  const version = piVersionOf(command.cmd);
  if (version) command.env.PI_TRACE_PI_VERSION = version;
  const cited = citedVersion();
  if (version && cited && version !== cited) {
    console.error(`[pi-slices] recorded with pi ${version}, but source citations are for pi ${cited}; cited lines may not match this run`);
  }
  const result = spawnSync(command.cmd, command.args, { stdio: "inherit", env: { ...process.env, ...command.env }, ...(cwd ? { cwd } : {}) });
  if (result.error) { console.error(`cannot run ${command.cmd}: ${result.error.message}`); process.exit(1); }
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log(`trace: ${outPath}`);
}

function renderPage(tracePath, htmlPath) {
  mkdirSync(dirname(htmlPath), { recursive: true });
  const render = spawnSync(process.execPath, [renderScript, tracePath, htmlPath], { stdio: "inherit" });
  if (render.status !== 0) process.exit(render.status ?? 1);
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exit(2);
  }
  if (opts.help) return console.log(USAGE);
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
    for (const sc of scenarios) {
      const tools = opts.tools !== undefined ? opts.tools : sc.tools;
      recordRun({ ...opts, tools }, sc.trace, sc.prompt, [...sc.extensions, ...opts.extensions], sc.cwd);
      renderPage(sc.trace, sc.html);
    }
    const explorer = join(dirname(manifestPath), "index.html");
    const render = spawnSync(process.execPath, [renderScript, "--explorer", manifestPath, explorer], { stdio: "inherit" });
    if (render.status !== 0) process.exit(render.status ?? 1);
    return;
  }
  const outPath = resolve(opts.outPath);
  recordRun(opts, outPath, opts.prompt, opts.extensions);
  if (opts.html) renderPage(outPath, resolve(opts.html));
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) main();
