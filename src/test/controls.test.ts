import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { READ_FORM, USER_NOTE, WORKSHOP_OUTPUT } from "../data/case";
import { getObjectData } from "../data/objectData";
import { advanceReplay, createReplayState } from "../data/replay";
import { CHECKPOINTS, WORLD_OBJECTS, type DeskObjectId } from "../data/world";
import { PROVENANCE } from "../snapshot/snapshot";
import { ProvenanceBadge } from "../ui/ProvenanceBadge";
import { ReplayControls } from "../ui/ReplayControls";

function stateAt(step: number) {
  let state = createReplayState();
  for (let index = 0; index < step; index += 1) {
    state = advanceReplay(state);
  }
  return state;
}

function buttons(html: string) {
  return Array.from(html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g));
}

describe("ReplayControls", () => {
  it("disables Run only while running and always renders Reset", () => {
    const runningHtml = renderToStaticMarkup(
      createElement(ReplayControls, {
        running: true,
        complete: false,
        onRun: () => {},
        onReset: () => {},
      }),
    );
    const runningButtons = buttons(runningHtml);
    expect(runningButtons).toHaveLength(2);
    expect(runningButtons[0][2]).toBe("Run replay");
    expect(runningButtons[0][1]).toContain('aria-disabled="true"');
    expect(runningButtons[0][1]).not.toMatch(/\sdisabled(?:=|\s|$)/);
    expect(runningButtons[1][2]).toBe("Reset");
    expect(runningButtons[1][1]).not.toContain("disabled");

    const idleHtml = renderToStaticMarkup(
      createElement(ReplayControls, {
        running: false,
        complete: true,
        onRun: () => {},
        onReset: () => {},
      }),
    );
    const idleButtons = buttons(idleHtml);
    expect(idleButtons[0][2]).toBe("Run replay");
    expect(idleButtons[0][1]).toContain('aria-disabled="false"');
    expect(idleButtons[1][2]).toBe("Reset");
  });
});

describe("ProvenanceBadge", () => {
  it("renders the pinned pi version, license, and extraction date", () => {
    const html = renderToStaticMarkup(createElement(ProvenanceBadge));
    expect(html).toContain("pi 1.10.0");
    expect(html).toContain("MIT");
    expect(html).toContain("2026-12-20");
    expect(PROVENANCE.extractedAt).toBe("2026-12-20");
  });
});

describe("getObjectData", () => {
  const ids = WORLD_OBJECTS.map((object) => object.id);

  it("returns JSON-serializable data for all seven objects at steps 0, 2, 4, and 6", () => {
    for (const step of [0, 2, 4, 6]) {
      const state = stateAt(step);
      for (const id of ids) {
        const data = getObjectData(state, id);
        expect(() => JSON.stringify(data)).not.toThrow();
        expect(JSON.parse(JSON.stringify(data))).toEqual(data);
      }
    }
  });

  it("maps records, checkpoints, and badge to their slice data", () => {
    const state = stateAt(0);
    expect(getObjectData(state, "records")).toEqual({
      tool: "read",
      status: "idle",
      form: READ_FORM,
    });
    expect(getObjectData(state, "checkpoints")).toEqual({
      wired: false,
      sockets: [...CHECKPOINTS],
    });
    expect(getObjectData(state, "pi-badge")).toEqual(PROVENANCE);
    expect(getObjectData(state, "case-wall")).toEqual({ thread: [USER_NOTE] });
    expect(getObjectData(state, "printer")).toEqual({
      packetNumber: null,
      printout: null,
    });
    expect(getObjectData(state, "rep-booth")).toEqual({
      rep: null,
      modelRequest: null,
    });
  });

  it("computes the rep model request from the current packet and rep", () => {
    const step2 = stateAt(2);
    const booth2 = getObjectData(step2, "rep-booth") as {
      rep: { id: string; packetNumber: number };
      modelRequest: { repId: string; messages: unknown[] } | null;
    };
    expect(booth2.rep).toEqual({ id: "Rep #1", packetNumber: 1 });
    expect(booth2.modelRequest).not.toBeNull();
    expect(booth2.modelRequest!.repId).toBe("Rep #1");
    expect(JSON.stringify(booth2.modelRequest)).not.toContain("ticket-1042.md");
    expect(JSON.stringify(booth2.modelRequest)).not.toContain("call-bash-1");

    const step4 = stateAt(4);
    const booth4 = getObjectData(step4, "rep-booth") as {
      rep: { id: string; packetNumber: number };
      modelRequest: { repId: string; messages: unknown[] } | null;
    };
    expect(booth4.rep).toEqual({ id: "Rep #2", packetNumber: 2 });
    expect(booth4.modelRequest).not.toBeNull();
    expect(booth4.modelRequest!.repId).toBe("Rep #2");
    expect(JSON.stringify(booth4.modelRequest)).toContain("call-bash-1");
    expect(JSON.stringify(booth4.modelRequest)).toContain("ticket-1042.md");
    expect(JSON.stringify(booth4.modelRequest)).toContain(
      JSON.stringify(WORKSHOP_OUTPUT),
    );

    const step5 = stateAt(5);
    const booth5 = getObjectData(step5, "rep-booth") as {
      rep: { id: string; packetNumber: number };
      modelRequest: { repId: string; messages: unknown[] } | null;
    };
    expect(booth5.rep).toEqual({ id: "Rep #2", packetNumber: 2 });
    expect(booth5.modelRequest).not.toBeNull();
    expect(booth5.modelRequest!.repId).toBe("Rep #2");
    expect(JSON.stringify(booth5.modelRequest)).not.toContain(
      "The folder contains README.md, notes/, and ticket-1042.md.",
    );

    const step6 = stateAt(6);
    expect(getObjectData(step6, "rep-booth")).toEqual({
      rep: null,
      modelRequest: null,
    });
    expect(getObjectData(step6, "workshop")).toEqual({
      command: "ls -1",
      status: "done",
      output: WORKSHOP_OUTPUT,
    });
    expect(getObjectData(step2, "printer")).toMatchObject({ packetNumber: 1 });
    expect(getObjectData(step4, "printer")).toMatchObject({ packetNumber: 2 });
  });

  it("covers every desk object id", () => {
    const knownIds: DeskObjectId[] = [
      "case-wall",
      "printer",
      "rep-booth",
      "records",
      "workshop",
      "checkpoints",
      "pi-badge",
    ];
    expect([...ids].sort()).toEqual([...knownIds].sort());
  });
});
