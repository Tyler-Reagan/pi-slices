import { PROVENANCE } from "../snapshot/snapshot";
import { READ_FORM } from "./case";
import { buildModelRequest } from "./printout";
import type { ReplayState } from "./replay";
import { CHECKPOINTS, type DeskObjectId } from "./world";

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function getObjectData(state: ReplayState, id: DeskObjectId): unknown {
  switch (id) {
    case "case-wall":
      return { thread: clone(state.thread) };
    case "printer":
      return {
        packetNumber: state.packet?.number ?? null,
        printout: state.packet ? clone(state.packet.printout) : null,
      };
    case "rep-booth":
      return {
        rep: clone(state.rep),
        modelRequest:
          state.rep && state.packet
            ? buildModelRequest(state.packet.printout, state.rep.id)
            : null,
      };
    case "records":
      return { tool: "read", status: "idle", form: clone(READ_FORM) };
    case "workshop":
      return clone(state.workshop);
    case "checkpoints":
      return { wired: false, sockets: [...CHECKPOINTS] };
    case "pi-badge":
      return clone(PROVENANCE);
  }
}
