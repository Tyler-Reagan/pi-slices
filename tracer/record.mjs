#!/usr/bin/env node
// Record one pi run between the two tracers, then optionally render it.
// Usage: node tracer/record.mjs <trace.jsonl> "<prompt>" [--ext <path>]... [--html <page.html>] [--tools bash] [-- <extra pi args>]
import { mkdirSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tracerDir = dirname(fileURLToPath(import.meta.url));
const renderScript = join(tracerDir, "../render/trace-to-html.mjs");
const USAGE = "usage: node tracer/record.mjs <trace.jsonl> \"<prompt>\" [--ext <path>]... [--html <page.html>] [--tools bash] [-- <extra pi args>]";

export function parseArgs(argv) {
  const opts = { extensions: [], extra: [], tools: "bash" };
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
    else if (a === "--") { opts.extra = argv.slice(i + 1); break; }
    else positional.push(a);
  }
  if (opts.help) return opts;
  if (positional.length > 2) throw new Error(`unexpected argument: ${positional[2]}`);
  [opts.outPath, opts.prompt] = positional;
  if (!opts.outPath) throw new Error("missing trace path");
  if (opts.prompt === undefined && !opts.extra.length) throw new Error("missing prompt (or pass pi args after --)");
  return opts;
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

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exit(2);
  }
  if (opts.help) return console.log(USAGE);
  const outPath = resolve(opts.outPath);
  mkdirSync(dirname(outPath), { recursive: true });
  const command = buildCommand({ ...opts, outPath });
  const result = spawnSync(command.cmd, command.args, { stdio: "inherit", env: { ...process.env, ...command.env } });
  if (result.error) { console.error(`cannot run ${command.cmd}: ${result.error.message}`); process.exit(1); }
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log(`trace: ${outPath}`);
  if (opts.html) {
    const html = resolve(opts.html);
    mkdirSync(dirname(html), { recursive: true });
    const render = spawnSync(process.execPath, [renderScript, outPath, html], { stdio: "inherit" });
    if (render.status !== 0) process.exit(render.status ?? 1);
  }
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) main();
