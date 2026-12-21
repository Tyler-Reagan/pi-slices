import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WORLD_OBJECTS } from "../data/world";
import { getExcerpt } from "../snapshot/snapshot";
import { ObjectList } from "../ui/ObjectList";
import { XRayPanel } from "../ui/XRayPanel";

function visibleText(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const sampleData = { kind: "xray-test", items: [1, 2, { ok: true }] };

describe("ObjectList", () => {
  it("renders the desk map with seven buttons in canonical order and pressed state", () => {
    const html = renderToStaticMarkup(
      createElement(ObjectList, {
        objects: WORLD_OBJECTS,
        selectedId: "printer",
        onSelect: () => {},
      }),
    );

    expect(html).toContain('aria-label="Desk map"');
    expect(html).toContain("Desk map");

    const buttons = Array.from(html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g));
    expect(buttons).toHaveLength(7);
    expect(buttons.map((match) => visibleText(match[2]))).toEqual(
      WORLD_OBJECTS.map((object) => object.label),
    );
    expect(buttons.map((match) => match[1].match(/data-object-id="([^"]+)"/)?.[1])).toEqual(
      WORLD_OBJECTS.map((object) => object.id),
    );
    expect(buttons[1][1]).toContain('aria-pressed="true"');
    expect(buttons[0][1]).toContain('aria-pressed="false"');
  });
});

describe("XRayPanel", () => {
  it("renders each object x-ray with source lines, excerpt, role, and formatted JSON", () => {
    for (const object of WORLD_OBJECTS) {
      const html = renderToStaticMarkup(
        createElement(XRayPanel, {
          object,
          data: sampleData,
          onClose: () => {},
        }),
      );
      const text = visibleText(html);

      expect(html).toContain(`aria-label="${object.label} x-ray"`);
      expect(html).toContain(object.label);
      expect(html).toContain("Close");
      expect(html).toContain(object.role);
      expect(html).toContain('data-testid="xray-data"');

      expect(object.sources.length).toBeGreaterThan(0);
      for (const source of object.sources) {
        expect(html).toContain(`${source.file}:${source.start}-${source.end}`);
        const excerpt = getExcerpt(source.file, source.start, source.end);
        const excerptLine = excerpt
          .split("\n")
          .map((line) => line.trim())
          .find((line) => line.length > 12);
        expect(excerptLine).toBeDefined();
        expect(text).toContain(excerptLine!);
        const firstLine = getExcerpt(source.file, source.start, source.end).split("\n")[0];
        expect(text).toContain(`${String(source.start).padStart(4, " ")}  ${firstLine}`);
      }

      const dataMatch = html.match(
        /<pre data-testid="xray-data">([\s\S]*?)<\/pre>/,
      );
      expect(dataMatch).not.toBeNull();
      expect(visibleText(dataMatch![1])).toBe(JSON.stringify(sampleData, null, 2));
      expect(html.toLowerCase()).not.toMatch(/coming soon|lorem|placeholder/);
    }
  });
});
