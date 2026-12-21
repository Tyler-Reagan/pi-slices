import agentPackageRaw from "./pi-1.10.0/pi-agent-core/package.json?raw";
import agentSourceRaw from "./pi-1.10.0/pi-agent-core/src/agent.ts?raw";
import agentLoopRaw from "./pi-1.10.0/pi-agent-core/src/agent-loop.ts?raw";
import agentTypesRaw from "./pi-1.10.0/pi-agent-core/src/types.ts?raw";
import codingAgentPackageRaw from "./pi-1.10.0/pi-coding-agent/package.json?raw";
import agentSessionRaw from "./pi-1.10.0/pi-coding-agent/src/core/agent-session.ts?raw";
import extensionTypesRaw from "./pi-1.10.0/pi-coding-agent/src/core/extensions/types.ts?raw";
import messagesRaw from "./pi-1.10.0/pi-coding-agent/src/core/messages.ts?raw";
import skillsRaw from "./pi-1.10.0/pi-coding-agent/src/core/skills.ts?raw";
import systemPromptRaw from "./pi-1.10.0/pi-coding-agent/src/core/system-prompt.ts?raw";
import bashRaw from "./pi-1.10.0/pi-coding-agent/src/core/tools/bash.ts?raw";
import readRaw from "./pi-1.10.0/pi-coding-agent/src/core/tools/read.ts?raw";
import transcriptRaw from "./pi-1.10.0/pi-ai/src/utils/transcript.ts?raw";
import provenanceRaw from "./provenance.json?raw";

export type SnapshotFile = {
  path: string;
  package: string;
  sourceMap: string | null;
  lineCount: number;
};

export type SnapshotProvenance = {
  version: string;
  license: string;
  repository: string;
  packages: Array<{ name: string; version: string; directory: string }>;
  sourceMapOrigin: string;
  extractedAt: string;
  files: SnapshotFile[];
};

export const SNAPSHOT_FILES: Record<string, string> = {
  "pi-agent-core/package.json": agentPackageRaw,
  "pi-agent-core/src/agent.ts": agentSourceRaw,
  "pi-agent-core/src/agent-loop.ts": agentLoopRaw,
  "pi-agent-core/src/types.ts": agentTypesRaw,
  "pi-ai/src/utils/transcript.ts": transcriptRaw,
  "pi-coding-agent/package.json": codingAgentPackageRaw,
  "pi-coding-agent/src/core/agent-session.ts": agentSessionRaw,
  "pi-coding-agent/src/core/extensions/types.ts": extensionTypesRaw,
  "pi-coding-agent/src/core/messages.ts": messagesRaw,
  "pi-coding-agent/src/core/skills.ts": skillsRaw,
  "pi-coding-agent/src/core/system-prompt.ts": systemPromptRaw,
  "pi-coding-agent/src/core/tools/bash.ts": bashRaw,
  "pi-coding-agent/src/core/tools/read.ts": readRaw,
};

export const PROVENANCE = JSON.parse(provenanceRaw) as SnapshotProvenance;

export function getSnapshotLines(file: string): string[] {
  const raw = SNAPSHOT_FILES[file];
  if (raw === undefined) {
    throw new Error(`Unknown snapshot file: ${file}`);
  }
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\n$/, "");
  return normalized.split("\n");
}

export function getLineCount(file: string): number {
  return getSnapshotLines(file).length;
}

export function getExcerpt(file: string, start: number, end: number): string {
  const lines = getSnapshotLines(file);
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 1 ||
    end < start ||
    end > lines.length
  ) {
    throw new RangeError(
      `Invalid excerpt range ${start}-${end} for ${file} (valid 1-${lines.length})`,
    );
  }
  return lines.slice(start - 1, end).join("\n");
}
