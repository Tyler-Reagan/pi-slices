import { describe, expect, it } from "vitest";
import { WORKSHOP_OUTPUT, type ThreadMessage } from "../data/case";
import { buildModelRequest } from "../data/printout";
import {
  advanceReplay,
  createReplayState,
  isReplayComplete,
  type ReplayState,
} from "../data/replay";

const EXPECTED_PHASES = [
  "idle",
  "turn1-print",
  "turn1-request",
  "turn1-result",
  "turn2-reprint",
  "turn2-reply",
  "idle-complete",
] as const;

function requirePacket(state: ReplayState) {
  if (!state.packet) {
    throw new Error(`Expected packet at step ${state.step}`);
  }
  return state.packet;
}

function messageText(message: ThreadMessage): string {
  if (message.role === "user") {
    return message.content;
  }
  return message.content
    .map((block) => (block.type === "text" ? block.text : JSON.stringify(block.arguments)))
    .join("\n");
}

describe("scripted replay", () => {
  const states: ReplayState[] = [createReplayState()];
  for (let index = 0; index < 6; index += 1) {
    states.push(advanceReplay(states[states.length - 1]));
  }

  it("walks the seven phases without mutating the previous state", () => {
    expect(states.map((state) => state.phase)).toEqual([...EXPECTED_PHASES]);
    expect(states.map((state) => state.step)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const initial = createReplayState();
    const next = advanceReplay(initial);
    expect(initial.step).toBe(0);
    expect(initial.packet).toBeNull();
    expect(initial.rep).toBeNull();
    expect(next.step).toBe(1);
  });

  it("prints packet one before the bash call and keeps the booth state honest", () => {
    const packetOne = requirePacket(states[1]);
    expect(packetOne.number).toBe(1);
    expect(states[1].rep).toEqual({ id: "Rep #1", packetNumber: 1 });
    expect(states[1].workshop.status).toBe("idle");
    expect(packetOne.printout.activeThread).toHaveLength(1);

    expect(states[2].thread.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(states[2].rep).toEqual({ id: "Rep #1", packetNumber: 1 });
    expect(states[2].workshop.status).toBe("requested");
    expect(requirePacket(states[2]).number).toBe(1);
    expect(JSON.stringify(requirePacket(states[2]).printout.activeThread)).not.toContain(
      JSON.stringify(WORKSHOP_OUTPUT),
    );

    expect(states[3].rep).toBeNull();
    expect(states[3].workshop).toEqual({
      command: "ls -1",
      status: "done",
      output: WORKSHOP_OUTPUT,
    });
    expect(states[3].thread.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "toolResult",
    ]);
    expect(requirePacket(states[3]).number).toBe(1);
    expect(JSON.stringify(requirePacket(states[3]).printout.activeThread)).not.toContain(
      JSON.stringify(WORKSHOP_OUTPUT),
    );
  });

  it("reprints packet two for Rep #2 with the bash result included", () => {
    const packetOne = requirePacket(states[1]);
    const packetTwo = requirePacket(states[4]);
    expect(packetTwo.number).toBe(2);
    expect(packetOne.number).toBe(1);
    expect(states[4].rep).toEqual({ id: "Rep #2", packetNumber: 2 });
    expect(states[4].rep?.id).not.toBe(states[1].rep?.id);
    const printedThread = JSON.stringify(packetTwo.printout.activeThread);
    expect(printedThread).toContain('"name":"bash"');
    expect(printedThread).toContain('"command":"ls -1"');
    expect(printedThread).toContain(JSON.stringify(WORKSHOP_OUTPUT));

    const request = buildModelRequest(packetTwo.printout, "Rep #2");
    expect(JSON.stringify(request.messages)).toContain(JSON.stringify(WORKSHOP_OUTPUT));
  });

  it("ends with a final reply naming all three entries and no third packet", () => {
    expect(states[5].rep).toEqual({ id: "Rep #2", packetNumber: 2 });
    expect(requirePacket(states[5]).number).toBe(2);
    const reply = states[5].thread[states[5].thread.length - 1];
    expect(messageText(reply)).toBe(
      "The folder contains README.md, notes/, and ticket-1042.md.",
    );

    expect(states[6].phase).toBe("idle-complete");
    expect(states[6].rep).toBeNull();
    expect(requirePacket(states[6]).number).toBe(2);
    expect(states[6].workshop.status).toBe("done");
    expect(isReplayComplete(states[6])).toBe(true);
    expect(advanceReplay(states[6])).toBe(states[6]);
    expect(states.map((state) => state.packet?.number ?? null)).toEqual([
      null,
      1,
      1,
      1,
      2,
      2,
      2,
    ]);
  });
});
