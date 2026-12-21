#!/usr/bin/env node
// Extract a deterministic offline replay fixture from a recorded v1 trace.
// Usage: node tracer/extract-replay.mjs <trace.jsonl> [--out <path>]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseTrace } from "./format.mjs";

const USAGE = "usage: node tracer/extract-replay.mjs <trace.jsonl> [--out <path>]";

const deepClone = (value) => JSON.parse(JSON.stringify(value));

function extract(text) {
  const { records } = parseTrace(text);
  const turns = [];
  let provider;
  let model;
  let api;
  let pending = null;

  const takeMeta = (msg) => {
    const p = msg.provider;
    const m = msg.model;
    const a = msg.api;
    if (typeof p !== "string" || !p || typeof m !== "string" || !m || typeof a !== "string" || !a) {
      throw new Error("assistant message_end is missing provider, model, or api");
    }
    if (provider === undefined) {
      provider = p;
      model = m;
      api = a;
    } else if (p !== provider || m !== model || a !== api) {
      throw new Error(`turns disagree on provider/model/api (${provider}/${model}/${api} vs ${p}/${m}/${a})`);
    }
  };

  for (const rec of records) {
    if (rec.phase !== "first") continue;
    if (rec.event === "before_provider_request") {
      if (pending) throw new Error("before_provider_request without a following assistant reply");
      pending = { request: deepClone(rec.data?.payload) };
    } else if (rec.event === "message_end" && pending) {
      const msg = rec.data?.message;
      if (msg?.role === "assistant") {
        takeMeta(msg);
        pending.response = deepClone(msg);
        turns.push(pending);
        pending = null;
      }
    }
  }

  if (pending) throw new Error("before_provider_request without a following assistant reply");
  if (!turns.length) throw new Error("no model turns found in trace");
  return { provider, model, api, turns };
}

function main() {
  const argv = process.argv.slice(2);
  const positional = [];
  let out;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(USAGE);
      return;
    }
    if (a === "--out") {
      const value = argv[++i];
      if (value === undefined) {
        console.error(`--out needs a value\n${USAGE}`);
        process.exit(2);
      }
      out = value;
    } else if (a.startsWith("--")) {
      console.error(`unknown flag: ${a}\n${USAGE}`);
      process.exit(2);
    } else {
      positional.push(a);
    }
  }
  if (positional.length !== 1) {
    console.error(`${positional.length > 1 ? "expected exactly one trace path" : "missing trace path"}\n${USAGE}`);
    process.exit(2);
  }

  const tracePath = resolve(positional[0]);
  const outPath = resolve(out ?? join(dirname(tracePath), "replay.json"));

  let text;
  try {
    text = readFileSync(tracePath, "utf8");
  } catch (err) {
    console.error(`cannot read ${tracePath}: ${err.message}`);
    process.exit(1);
  }

  let fixture;
  try {
    fixture = extract(text);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`replay: ${outPath}`);
}

main();
