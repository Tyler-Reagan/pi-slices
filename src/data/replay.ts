import {
  FINAL_REPLY_NOTE,
  TOOL_CALL_NOTE,
  TOOL_RESULT_NOTE,
  USER_NOTE,
  runWorkshopFixture,
  type ThreadMessage,
} from "./case";
import { buildPrintout, type Printout } from "./printout";

export type ReplayPhase =
  | "idle"
  | "turn1-print"
  | "turn1-request"
  | "turn1-result"
  | "turn2-reprint"
  | "turn2-reply"
  | "idle-complete";

export type ReplayState = {
  phase: ReplayPhase;
  step: number;
  thread: ThreadMessage[];
  packet: { number: 1 | 2; printout: Printout } | null;
  rep: { id: "Rep #1" | "Rep #2"; packetNumber: 1 | 2 } | null;
  workshop: {
    command: "ls -1";
    status: "idle" | "requested" | "done";
    output: string | null;
  };
};

export function createReplayState(): ReplayState {
  return {
    phase: "idle",
    step: 0,
    thread: structuredClone([USER_NOTE]),
    packet: null,
    rep: null,
    workshop: { command: "ls -1", status: "idle", output: null },
  };
}

export function isReplayComplete(state: ReplayState): boolean {
  return state.phase === "idle-complete";
}

export function advanceReplay(state: ReplayState): ReplayState {
  switch (state.step) {
    case 0:
      return {
        ...state,
        phase: "turn1-print",
        step: 1,
        thread: structuredClone(state.thread),
        packet: { number: 1, printout: buildPrintout(state.thread) },
        rep: { id: "Rep #1", packetNumber: 1 },
      };
    case 1:
      return {
        ...state,
        phase: "turn1-request",
        step: 2,
        thread: [...structuredClone(state.thread), structuredClone(TOOL_CALL_NOTE)],
        workshop: { command: "ls -1", status: "requested", output: null },
      };
    case 2:
      return {
        ...state,
        phase: "turn1-result",
        step: 3,
        thread: [...structuredClone(state.thread), structuredClone(TOOL_RESULT_NOTE)],
        rep: null,
        workshop: {
          command: "ls -1",
          status: "done",
          output: runWorkshopFixture(state.workshop.command),
        },
      };
    case 3:
      return {
        ...state,
        phase: "turn2-reprint",
        step: 4,
        thread: structuredClone(state.thread),
        packet: { number: 2, printout: buildPrintout(state.thread) },
        rep: { id: "Rep #2", packetNumber: 2 },
      };
    case 4:
      return {
        ...state,
        phase: "turn2-reply",
        step: 5,
        thread: [...structuredClone(state.thread), structuredClone(FINAL_REPLY_NOTE)],
      };
    case 5:
      return {
        ...state,
        phase: "idle-complete",
        step: 6,
        rep: null,
      };
    default:
      return state;
  }
}
