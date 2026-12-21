// Trace format v1: one JSONL file, lossless but compact.
// Large values are content-addressed: a repeated subtree (string, array, object) is
// stored once as a `blob` line and referenced as { $ref: hash }. Last-phase hooks that
// changed nothing are recorded as `same: true` and expanded by parseTrace.
import { createHash, randomUUID } from "node:crypto";

export const FORMAT_VERSION = 1;
export const BLOB_THRESHOLD = 256;
// Safety valve for pathological payloads; normal captures stay lossless.
export const MAX_STRING = 1024 * 1024;

const sha = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

export function stableStringify(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const reserved = (out) => {
  const keys = Object.keys(out);
  return keys.length === 1 && (keys[0] === "$ref" || keys[0] === "$lit");
};

export function createEncoder({ onBlob = () => {}, threshold = BLOB_THRESHOLD, maxString = MAX_STRING } = {}) {
  const seen = new Set();
  const blob = (value, text) => {
    const h = sha(text);
    if (!seen.has(h)) {
      seen.add(h);
      onBlob({ type: "blob", h, v: value });
    }
    return { $ref: h };
  };
  const encode = (value) => {
    if (typeof value === "string") {
      if (value.length > maxString) {
        const marker = { $truncated: true, len: value.length, sha: sha(JSON.stringify(value)), head: value.slice(0, Math.max(0, Math.min(1024, maxString))) };
        return blob(marker, stableStringify(marker));
      }
      return value.length > threshold ? blob(value, JSON.stringify(value)) : value;
    }
    if (value === null || typeof value === "number" || typeof value === "boolean") return value;
    if (value === undefined || typeof value === "function" || typeof value === "symbol") return undefined;
    if (typeof value === "bigint") return value.toString();
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) {
      const out = value.map((v) => encode(v) ?? null);
      const text = stableStringify(out);
      return text.length > threshold ? blob(out, text) : out;
    }
    const out = {};
    for (const k of Object.keys(value)) {
      const v = encode(value[k]);
      if (v !== undefined) out[k] = v;
    }
    if (reserved(out)) return { $lit: out };
    const text = stableStringify(out);
    return text.length > threshold ? blob(out, text) : out;
  };
  return { encode };
}

// Decode an encoded value (resolving refs against `blobs`).
export function decodeValue(value, blobs) {
  if (Array.isArray(value)) return value.map((v) => decodeValue(v, blobs));
  if (!isObject(value)) return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === "$ref" && typeof value.$ref === "string") {
    if (!blobs.has(value.$ref)) throw new Error(`trace references missing blob ${value.$ref}`);
    return decodeValue(blobs.get(value.$ref), blobs);
  }
  if (keys.length === 1 && keys[0] === "$lit") {
    const container = value.$lit;
    if (!isObject(container)) return decodeValue(container, blobs);
    const out = {};
    for (const k of Object.keys(container)) out[k] = decodeValue(container[k], blobs);
    return out;
  }
  const out = {};
  for (const k of keys) out[k] = decodeValue(value[k], blobs);
  return out;
}

export function createTraceWriter({
  append,
  run = randomUUID(),
  cwd = process.cwd(),
  argv = process.argv.slice(2),
  startedAt = Date.now(),
  threshold = BLOB_THRESHOLD,
  maxString = MAX_STRING,
  piVersion,
} = {}) {
  if (typeof append !== "function") throw new TypeError("createTraceWriter needs an append(line) function");
  let headerWritten = false;
  let seq = 0, pairSeq = 0;
  const pending = new Map();
  const emit = (obj) => append(JSON.stringify(obj));
  const encoder = createEncoder({ onBlob: emit, threshold, maxString });

  const header = (loadout) => {
    if (headerWritten) return;
    headerWritten = true;
    const pi = typeof piVersion === "string" && piVersion.trim() ? piVersion.trim() : undefined;
    emit({ type: "header", v: FORMAT_VERSION, run, cwd, argv, startedAt, ...(pi ? { piVersion: pi } : {}), ...(loadout === undefined ? {} : { loadout }) });
  };

  const keyFor = (event, data) => {
    const id = data && typeof data === "object" ? data.toolCallId : undefined;
    return id === undefined ? event : `${event} ${id}`;
  };
  const record = (phase, event, data) => {
    if (!headerWritten) header();
    const t = Date.now();
    const key = keyFor(event, data);
    if (phase === "first") {
      const pair = ++pairSeq;
      const encoded = encoder.encode(data);
      const text = stableStringify(encoded);
      if (!pending.has(key)) pending.set(key, []);
      pending.get(key).push({ pair, text });
      emit({ type: "event", phase, seq: seq++, pair, t, event, data: encoded });
      return;
    }
    const stack = pending.get(key);
    const first = stack?.pop();
    if (stack?.length === 0) pending.delete(key);
    const pair = first?.pair ?? ++pairSeq;
    const encoded = encoder.encode(data);
    const same = first !== undefined && stableStringify(encoded) === first.text;
    emit({ type: "event", phase, seq: seq++, pair, t, event, ...(same ? { same: true } : { data: encoded }) });
  };

  return { header, record };
}

// Parse format v1 into plain records with decoded payloads.
export function parseTrace(text) {
  const lines = text.split("\n").filter((l) => l.trim());
  const raw = lines.map((l) => JSON.parse(l));
  const header = raw.find((r) => r && r.type === "header");
  if (!header) throw new Error("missing trace header");
  if (header.v !== FORMAT_VERSION) throw new Error(`unsupported trace format v${header.v}`);

  const blobs = new Map();
  for (const r of raw) if (r.type === "blob") blobs.set(r.h, r.v);
  const firstByPair = new Map();
  const records = [];
  for (const r of raw) {
    if (r.type !== "event") continue;
    let data;
    if (r.same) {
      if (!firstByPair.has(r.pair)) throw new Error(`trace pair ${r.pair} has no first record (${r.event})`);
      data = firstByPair.get(r.pair);
    } else {
      data = decodeValue(r.data, blobs);
      if (r.phase === "first") firstByPair.set(r.pair, data);
    }
    records.push({ phase: r.phase, seq: r.seq, pair: r.pair, t: r.t, event: r.event, data });
  }
  if (header.loadout !== undefined) {
    records.unshift({ phase: "first", seq: -1, t: records[0]?.t ?? header.startedAt ?? 0, event: "loadout", data: header.loadout });
  }
  return { meta: header, records };
}
