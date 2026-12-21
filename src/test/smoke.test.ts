import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

vi.mock("../scene/HelpDeskScene", () => ({
  HelpDeskScene: () => null,
}));

describe("App", () => {
  it("renders the heading, provenance, desk map, seven objects, controls, and no placeholder copy", () => {
    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("<h1>Pi Harness Dissection</h1>");
    expect(html).toContain("pi 1.10.0");
    expect(html).toContain("Desk map");
    expect(html.match(/aria-pressed=/g)).toHaveLength(7);
    expect(html).toContain("Case wall");
    expect(html).toContain("Printer bench");
    expect(html).toContain("Sealed rep booth");
    expect(html).toContain("Records");
    expect(html).toContain("Workshop");
    expect(html).toContain("Extension checkpoints");
    expect(html).toContain("Run replay");
    expect(html).toContain("Reset");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("the sealed rep booth is empty");
    expect(html.toLowerCase()).not.toContain("coming soon");
    expect(html.toLowerCase()).not.toContain("lorem");
    expect(html.toLowerCase()).not.toContain("placeholder");
  });
});
