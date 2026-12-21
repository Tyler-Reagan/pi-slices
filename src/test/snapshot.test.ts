import { describe, expect, it } from "vitest";
import { PROVENANCE, SNAPSHOT_FILES, getExcerpt, getLineCount } from "../snapshot/snapshot";
import { CHECKPOINTS, WORLD_OBJECTS } from "../data/world";

describe("snapshot integrity", () => {
  it("has a 13-file manifest whose line counts match the raw files", () => {
    expect(PROVENANCE.files).toHaveLength(13);
    expect(Object.keys(SNAPSHOT_FILES)).toHaveLength(13);
    for (const entry of PROVENANCE.files) {
      expect(SNAPSHOT_FILES[entry.path], entry.path).toBeDefined();
      expect(getLineCount(entry.path), entry.path).toBe(entry.lineCount);
    }
  });

  it("resolves every world object source ref to a non-empty excerpt", () => {
    for (const object of WORLD_OBJECTS) {
      expect(object.sources.length, object.id).toBeGreaterThan(0);
      for (const source of object.sources) {
        expect(getLineCount(source.file), `${object.id}:${source.file}`).toBeGreaterThanOrEqual(source.end);
        expect(getExcerpt(source.file, source.start, source.end).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("rejects invalid excerpt ranges with a RangeError", () => {
    const file = "pi-agent-core/src/agent-loop.ts";
    const count = getLineCount(file);
    expect(() => getExcerpt(file, 0, 2)).toThrow(RangeError);
    expect(() => getExcerpt(file, 1, count + 1)).toThrow(RangeError);
    expect(() => getExcerpt(file, 10, 5)).toThrow(RangeError);
    expect(() => getExcerpt("missing.ts", 1, 2)).toThrow(Error);
  });

  it("records the pinned provenance and clean object copy", () => {
    expect(PROVENANCE.version).toBe("1.10.0");
    expect(PROVENANCE.license).toBe("MIT");
    expect(PROVENANCE.extractedAt).toBe("2026-12-20");
    expect(WORLD_OBJECTS.map((object) => object.id)).toEqual([
      "case-wall",
      "printer",
      "rep-booth",
      "records",
      "workshop",
      "checkpoints",
      "pi-badge",
    ]);
    expect(CHECKPOINTS).toEqual([
      "before_agent_start",
      "tool_call",
      "tool_result",
      "turn_end",
      "session_before_compact",
    ]);
    for (const object of WORLD_OBJECTS) {
      expect(object.label.trim().length, object.id).toBeGreaterThan(0);
      expect(object.role.trim().length, object.id).toBeGreaterThan(0);
      const copy = `${object.label} ${object.role}`.toLowerCase();
      expect(copy).not.toContain("coming soon");
      expect(copy).not.toContain("lorem");
      expect(copy).not.toContain("placeholder");
    }
  });
});
