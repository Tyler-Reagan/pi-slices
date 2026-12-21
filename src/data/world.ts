export type SourceRef = {
  file: string;
  start: number;
  end: number;
};

export type DeskObjectId =
  | "case-wall"
  | "printer"
  | "rep-booth"
  | "records"
  | "workshop"
  | "checkpoints"
  | "pi-badge";

export type DeskObject = {
  id: DeskObjectId;
  label: string;
  role: string;
  sources: SourceRef[];
};

export const CHECKPOINTS = [
  "before_agent_start",
  "tool_call",
  "tool_result",
  "turn_end",
  "session_before_compact",
] as const;

export const WORLD_OBJECTS: readonly DeskObject[] = [
  {
    id: "case-wall",
    label: "Case wall",
    role: "The shared transcript of user, assistant, and tool-result notes that pi keeps for the conversation.",
    sources: [
      { file: "pi-agent-core/src/agent-loop.ts", start: 267, end: 286 },
      { file: "pi-agent-core/src/types.ts", start: 514, end: 520 },
    ],
  },
  {
    id: "printer",
    label: "Printer bench",
    role: "Scripted fixture (not live pi): the request assembler prints one fresh packet per model call from the active thread, a fixed policy header, fixed tool forms, and a fixed two-title skill index — not a live buildSystemPrompt or skill catalog call.",
    sources: [
      { file: "pi-agent-core/src/agent-loop.ts", start: 389, end: 417 },
      { file: "pi-ai/src/utils/transcript.ts", start: 10, end: 34 },
      { file: "pi-coding-agent/src/core/system-prompt.ts", start: 146, end: 213 },
      { file: "pi-coding-agent/src/core/skills.ts", start: 364, end: 393 },
    ],
  },
  {
    id: "rep-booth",
    label: "Sealed rep booth",
    role: "The sealed model call; the rep only sees the printed packet and has no direct access to files or the workshop.",
    sources: [
      { file: "pi-agent-core/src/types.ts", start: 17, end: 25 },
      { file: "pi-agent-core/src/agent-loop.ts", start: 389, end: 417 },
    ],
  },
  {
    id: "records",
    label: "Records",
    role: "The read tool window where a rep can request file contents by path.",
    sources: [
      { file: "pi-coding-agent/src/core/tools/read.ts", start: 14, end: 18 },
      { file: "pi-coding-agent/src/core/tools/read.ts", start: 229, end: 249 },
    ],
  },
  {
    id: "workshop",
    label: "Workshop",
    role: "Scripted fixture (not live pi): the bash bench returns a fixed result for ls -1 and pins it back to the case.",
    sources: [
      { file: "pi-coding-agent/src/core/tools/bash.ts", start: 40, end: 45 },
      { file: "pi-coding-agent/src/core/tools/bash.ts", start: 283, end: 310 },
      { file: "pi-coding-agent/src/core/tools/bash.ts", start: 478, end: 496 },
    ],
  },
  {
    id: "checkpoints",
    label: "Extension checkpoints",
    role: "Five inert extension hook sockets where pi can pause the loop; nothing is wired in this slice.",
    sources: [
      { file: "pi-coding-agent/src/core/extensions/types.ts", start: 981, end: 1006 },
      { file: "pi-coding-agent/src/core/extensions/types.ts", start: 1242, end: 1252 },
      { file: "pi-coding-agent/src/core/extensions/types.ts", start: 1687, end: 1713 },
      { file: "pi-coding-agent/src/core/extensions/types.ts", start: 1726, end: 1736 },
    ],
  },
  {
    id: "pi-badge",
    label: "pi 1.10.0",
    role: "The pinned pi 1.10.0 package identity and snapshot provenance.",
    sources: [
      { file: "pi-coding-agent/package.json", start: 1, end: 5 },
      { file: "pi-coding-agent/package.json", start: 89, end: 94 },
    ],
  },
];
