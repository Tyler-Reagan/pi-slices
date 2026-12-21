#!/usr/bin/env node
// Diff two traces (or a baseline-vs-extension scenario pair) into a plain-text report.
// Usage: node tracer/diff.mjs <a> <b> [--manifest <path>]
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrace } from "./format.mjs";
import { resolveScenario } from "./record.mjs";

const tracerDir = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MANIFEST = join(tracerDir, "../labs/scenarios.json");
const USAGE = "usage: node tracer/diff.mjs <a> <b> [--manifest <path>]";
const SUMMARY_CAP = 80;

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  if (ak.length !== bk.length) return false;
  return ak.every((k, i) => k === bk[i] && deepEqual(a[k], b[k]));
}

// Drop any object key named `timestamp`, recursively. Header run/startedAt/cwd/argv
// and record `t` are volatile too, but compareTraces never reads them.
export function stripVolatile(value) {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (isPlain(value)) {
    const out = {};
    for (const k of Object.keys(value)) if (k !== "timestamp") out[k] = stripVolatile(value[k]);
    return out;
  }
  return value;
}

// One-line truncated summary for a diff value.
export function summarize(value, cap = SUMMARY_CAP) {
  let s;
  if (typeof value === "string") s = JSON.stringify(value.replace(/\s+/g, " ").trim());
  else if (value === undefined) return "undefined";
  else { try { s = JSON.stringify(value); } catch { s = String(value); } }
  if (typeof s !== "string") s = String(s);
  if (s.length > cap) s = s.slice(0, cap - 1) + "…";
  return s;
}

// Deterministic JSON-path differ. Returns { path, kind: "added"|"removed"|"changed", a?, b? }
// entries with keys sorted and array indices in order.
export function diffPaths(a, b, root = "", out = []) {
  if (Array.isArray(a) && Array.isArray(b)) {
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const p = `${root}[${i}]`;
      if (i < a.length && i < b.length) diffPaths(a[i], b[i], p, out);
      else if (i >= a.length) out.push({ path: p, kind: "added", b: b[i] });
      else out.push({ path: p, kind: "removed", a: a[i] });
    }
    return out;
  }
  if (isPlain(a) && isPlain(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) {
      const p = root ? `${root}.${k}` : k;
      const inA = Object.prototype.hasOwnProperty.call(a, k);
      const inB = Object.prototype.hasOwnProperty.call(b, k);
      if (inA && inB) diffPaths(a[k], b[k], p, out);
      else if (!inA) out.push({ path: p, kind: "added", b: b[k] });
      else out.push({ path: p, kind: "removed", a: a[k] });
    }
    return out;
  }
  if (!deepEqual(a, b)) out.push({ path: root, kind: "changed", a, b });
  return out;
}

// The last record of each phase pair (else the first), ordered by earliest seq,
// excluding the synthetic loadout record.
export function effectiveRecords(parsed) {
  const byPair = new Map();
  for (const r of parsed.records) {
    if (r.event === "loadout") continue;
    byPair.set(r.pair, r);
  }
  return [...byPair.values()].sort((a, b) => a.seq - b.seq);
}

const formatEntry = (e, indent) => {
  const pad = "  ".repeat(indent);
  if (e.kind === "added") return `${pad}${e.path} added: ${summarize(e.b)}`;
  if (e.kind === "removed") return `${pad}${e.path} removed: ${summarize(e.a)}`;
  return `${pad}${e.path} changed: ${summarize(e.a)} -> ${summarize(e.b)}`;
};

function diffProviderRequests(effA, effB) {
  const a = effA.filter((r) => r.event === "before_provider_request");
  const b = effB.filter((r) => r.event === "before_provider_request");
  const lines = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (i < a.length && i < b.length) {
      const entries = diffPaths(stripVolatile(a[i].data?.payload), stripVolatile(b[i].data?.payload), "payload");
      if (entries.length) {
        lines.push(`turn ${i}:`);
        lines.push(...entries.map((e) => formatEntry(e, 1)));
      }
    } else if (i >= a.length) {
      lines.push(`turn ${i} only in second trace`);
    } else {
      lines.push(`turn ${i} only in first trace`);
    }
  }
  return lines;
}

const loopView = (rec) => {
  const d = rec.data ?? {};
  const m = d.message ?? {};
  return {
    "message.stopReason": m.stopReason,
    "message.usage": m.usage,
    continue: d.continue,
    outcome: d.outcome,
  };
};

function diffLoop(effA, effB) {
  const byTurn = (recs) => {
    const map = new Map();
    for (const r of recs) if (r.event === "turn_end") map.set(r.data?.turnIndex, r);
    return map;
  };
  const a = byTurn(effA);
  const b = byTurn(effB);
  const turns = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y);
  const lines = [];
  for (const turn of turns) {
    if (a.has(turn) && b.has(turn)) {
      const entries = diffPaths(stripVolatile(loopView(a.get(turn))), stripVolatile(loopView(b.get(turn))));
      if (entries.length) {
        lines.push(`turn ${turn}:`);
        lines.push(...entries.map((e) => formatEntry(e, 1)));
      }
    } else if (!a.has(turn)) {
      lines.push(`turn ${turn} only in second trace`);
    } else {
      lines.push(`turn ${turn} only in first trace`);
    }
  }
  return lines;
}

function diffEvents(namesA, namesB) {
  const lines = [];
  const setA = new Set(namesA);
  const setB = new Set(namesB);
  const missing = [...setA].filter((n) => !setB.has(n)).sort();
  const extra = [...setB].filter((n) => !setA.has(n)).sort();
  let divergence = -1;
  const len = Math.max(namesA.length, namesB.length);
  for (let i = 0; i < len; i++) {
    if (namesA[i] !== namesB[i]) { divergence = i; break; }
  }
  if (missing.length === 0 && extra.length === 0 && divergence === -1) return lines;
  if (missing.length) lines.push(`missing events (first trace only): ${missing.join(", ")}`);
  if (extra.length) lines.push(`extra events (second trace only): ${extra.join(", ")}`);
  if (divergence !== -1) lines.push(`first divergence at index ${divergence}: ${namesA[divergence] ?? "(none)"} vs ${namesB[divergence] ?? "(none)"}`);
  return lines;
}

const versionOf = (meta) => {
  const v = meta.piVersion;
  return typeof v === "string" && v.trim() ? v.trim() : "absent";
};

// Compare two parsed traces and return { different, lines }.
export function compareTraces(parsedA, parsedB, labelA = "a", labelB = "b") {
  const effA = effectiveRecords(parsedA);
  const effB = effectiveRecords(parsedB);
  const lines = [];
  let different = false;

  const section = (title, body) => {
    lines.push(`${title}:`);
    lines.push(...(body.length ? body.map((l) => `  ${l}`) : ["  (no differences)"]));
    lines.push("");
    if (body.length) different = true;
  };

  const va = versionOf(parsedA.meta);
  const vb = versionOf(parsedB.meta);
  lines.push("metadata:");
  lines.push(`  ${labelA} piVersion: ${va}`);
  lines.push(`  ${labelB} piVersion: ${vb}`);
  if (va !== "absent" && vb !== "absent" && va !== vb) {
    lines.push(`  warning: pi versions differ (${va} vs ${vb}); differences may be version noise rather than extension effects`);
  }
  lines.push("");

  const la = parsedA.meta.loadout ?? {};
  const lb = parsedB.meta.loadout ?? {};
  const loadoutDiffs = [];
  for (const key of ["tools", "activeTools", "commands"]) {
    diffPaths(stripVolatile(la[key]), stripVolatile(lb[key]), key, loadoutDiffs);
  }
  section("loadout", loadoutDiffs.map((e) => formatEntry(e, 0)));

  section("provider requests", diffProviderRequests(effA, effB));
  section("loop", diffLoop(effA, effB));
  section("events", diffEvents(effA.map((r) => r.event), effB.map((r) => r.event)));

  if (!different) lines.push("traces match");

  return { different, lines };
}

export function parseArgs(argv) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--manifest") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--manifest needs a value");
      opts.manifest = v;
    } else if (a.startsWith("--")) throw new Error(`unknown flag: ${a}`);
    else positional.push(a);
  }
  if (opts.help) return opts;
  if (positional.length < 2) throw new Error(`expected two traces or scenario ids, got ${positional.length}`);
  if (positional.length > 2) throw new Error(`unexpected argument: ${positional[2]}`);
  [opts.a, opts.b] = positional;
  return opts;
}

export function loadScenarios(path, explicit) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if (explicit) throw new Error(`cannot read manifest ${path}: ${err.message}`);
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    if (explicit) throw new Error(`invalid manifest ${path}: ${err.message}`);
    return [];
  }
  if (!Array.isArray(parsed)) {
    if (explicit) throw new Error(`invalid manifest ${path}: expected a JSON array`);
    return [];
  }
  return parsed;
}

const resolveOne = (manifest, arg, manifestDir, cwd) => {
  if (manifest.some((s) => s && s.id === arg)) {
    return { path: resolveScenario(manifest, arg, manifestDir).trace, label: arg };
  }
  return { path: resolve(cwd, arg), label: arg };
};

export function resolveInputs(opts, cwd = process.cwd()) {
  const manifestPath = opts.manifest !== undefined ? resolve(cwd, opts.manifest) : DEFAULT_MANIFEST;
  const manifest = loadScenarios(manifestPath, opts.manifest !== undefined);
  const manifestDir = dirname(manifestPath);
  return {
    a: resolveOne(manifest, opts.a, manifestDir, cwd),
    b: resolveOne(manifest, opts.b, manifestDir, cwd),
  };
}

function readTrace(input) {
  let text;
  try {
    text = readFileSync(input.path, "utf8");
  } catch (err) {
    throw new Error(`cannot read trace ${input.path}: ${err.message}`);
  }
  try {
    return parseTrace(text);
  } catch (err) {
    throw new Error(`cannot parse trace ${input.path}: ${err.message}`);
  }
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (opts.help) { console.log(USAGE); return; }

  let inputs;
  try {
    inputs = resolveInputs(opts);
  } catch (err) {
    console.error(`[pi-slices] ${err.message}`);
    process.exitCode = 2;
    return;
  }

  let parsedA, parsedB;
  try {
    parsedA = readTrace(inputs.a);
    parsedB = readTrace(inputs.b);
  } catch (err) {
    console.error(`[pi-slices] ${err.message}`);
    process.exitCode = 2;
    return;
  }

  const { different, lines } = compareTraces(parsedA, parsedB, inputs.a.label, inputs.b.label);
  console.log(lines.join("\n"));
  process.exitCode = different ? 1 : 0;
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) main();
