export type TextBlock = {
  type: "text";
  text: string;
};

export type ToolCallBlock = {
  type: "toolCall";
  id: string;
  name: string;
  arguments: { command: string };
};

export type UserNote = {
  role: "user";
  content: string;
  timestamp: number;
};

export type AssistantToolCallNote = {
  role: "assistant";
  content: ToolCallBlock[];
  timestamp: number;
};

export type ToolResultNote = {
  role: "toolResult";
  toolCallId: string;
  toolName: string;
  content: TextBlock[];
  isError: boolean;
  timestamp: number;
};

export type AssistantReplyNote = {
  role: "assistant";
  content: TextBlock[];
  timestamp: number;
};

export type ThreadMessage = UserNote | AssistantToolCallNote | ToolResultNote | AssistantReplyNote;

export const WORKSPACE_FILES = ["README.md", "notes/", "ticket-1042.md"] as const;
export const WORKSHOP_OUTPUT = WORKSPACE_FILES.join("\n");

export const USER_NOTE: UserNote = {
  role: "user",
  content: "Please list the files in the case folder.",
  timestamp: 1,
};

export const TOOL_CALL_NOTE: AssistantToolCallNote = {
  role: "assistant",
  content: [
    {
      type: "toolCall",
      id: "call-bash-1",
      name: "bash",
      arguments: { command: "ls -1" },
    },
  ],
  timestamp: 2,
};

export const TOOL_RESULT_NOTE: ToolResultNote = {
  role: "toolResult",
  toolCallId: "call-bash-1",
  toolName: "bash",
  content: [{ type: "text", text: WORKSHOP_OUTPUT }],
  isError: false,
  timestamp: 3,
};

export const FINAL_REPLY_NOTE: AssistantReplyNote = {
  role: "assistant",
  content: [{ type: "text", text: "The folder contains README.md, notes/, and ticket-1042.md." }],
  timestamp: 4,
};

export function runWorkshopFixture(command: string): string {
  if (command !== "ls -1") {
    throw new Error(`Unsupported scripted command: ${command}`);
  }
  return WORKSHOP_OUTPUT;
}

export const POLICY_HEADER = [
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.",
  "- read: Read file contents",
  "- bash: Execute bash commands (ls, grep, find, etc.)",
  "Current working directory: /case",
].join("\n");

export type RequestForm = {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
};

export const READ_FORM: RequestForm = {
  name: "read",
  description: "Read file contents",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path to the file to read (relative or absolute)" },
      offset: { type: "number", description: "Line number to start reading from (1-indexed)" },
      limit: { type: "number", description: "Maximum number of lines to read" },
    },
    required: ["path"],
  },
};

export const BASH_FORM: RequestForm = {
  name: "bash",
  description: "Execute bash commands (ls, grep, find, etc.)",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "Shell command to execute" },
      timeout: { type: "number", description: "Timeout in seconds (optional, no default timeout)" },
    },
    required: ["command"],
  },
};

export const TOOL_FORMS: RequestForm[] = [READ_FORM, BASH_FORM];

export const KB_INDEX = ["collect-seed", "encode-guardrails"] as const;
