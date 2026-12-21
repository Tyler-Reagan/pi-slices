import {
  KB_INDEX,
  POLICY_HEADER,
  TOOL_FORMS,
  type RequestForm,
  type ThreadMessage,
} from "./case";

export type Printout = {
  policyHeader: string;
  activeThread: ThreadMessage[];
  requestForms: RequestForm[];
  kbIndex: string[];
};

export type SystemRequestMessage = {
  role: "system";
  content: string;
  toolsAdded: RequestForm[];
};

export type ModelRequest = {
  repId: "Rep #1" | "Rep #2";
  readsOnly: "printout";
  messages: [SystemRequestMessage, ...ThreadMessage[]];
};

export function buildPrintout(thread: readonly ThreadMessage[]): Printout {
  return {
    policyHeader: POLICY_HEADER,
    activeThread: structuredClone(thread) as ThreadMessage[],
    requestForms: structuredClone(TOOL_FORMS),
    kbIndex: [...KB_INDEX],
  };
}

export function buildModelRequest(
  printout: Printout,
  repId: "Rep #1" | "Rep #2",
): ModelRequest {
  const systemMessage: SystemRequestMessage = {
    role: "system",
    content: `${printout.policyHeader}\n\nKnowledge base: ${printout.kbIndex.join(", ")}`,
    toolsAdded: structuredClone(printout.requestForms),
  };
  const messages: [SystemRequestMessage, ...ThreadMessage[]] = [
    systemMessage,
    ...(structuredClone(printout.activeThread) as ThreadMessage[]),
  ];
  return { repId, readsOnly: "printout", messages };
}
