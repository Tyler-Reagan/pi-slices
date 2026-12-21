import { describe, expect, it } from "vitest";
import {
  FINAL_REPLY_NOTE,
  KB_INDEX,
  POLICY_HEADER,
  READ_FORM,
  TOOL_CALL_NOTE,
  TOOL_FORMS,
  TOOL_RESULT_NOTE,
  USER_NOTE,
  WORKSHOP_OUTPUT,
  runWorkshopFixture,
  type ThreadMessage,
} from "../data/case";
import { buildModelRequest, buildPrintout } from "../data/printout";

describe("printout builder", () => {
  it("prints only the active thread without a bash result before the tool runs", () => {
    const printout = buildPrintout([USER_NOTE]);
    expect(printout.activeThread).toEqual([USER_NOTE]);
    expect(JSON.stringify(printout.activeThread)).not.toContain("call-bash-1");
    expect(printout.requestForms).toEqual(TOOL_FORMS);
    expect(printout.kbIndex).toEqual([...KB_INDEX]);
    expect(printout.policyHeader).toBe(POLICY_HEADER);
  });

  it("includes the assistant tool call and bash result in the second printout", () => {
    const printout = buildPrintout([USER_NOTE, TOOL_CALL_NOTE, TOOL_RESULT_NOTE]);
    expect(printout.activeThread.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "toolResult",
    ]);
    const printedThread = JSON.stringify(printout.activeThread);
    expect(printedThread).toContain('"command":"ls -1"');
    expect(printedThread).toContain(JSON.stringify(WORKSHOP_OUTPUT));
  });

  it("snapshots thread and form data so caller mutations do not leak", () => {
    const thread: ThreadMessage[] = [structuredClone(USER_NOTE)];
    const printout = buildPrintout(thread);
    thread.push(structuredClone(TOOL_CALL_NOTE));
    thread[0] = { ...USER_NOTE, content: "changed" };
    expect(printout.activeThread).toEqual([USER_NOTE]);

    printout.activeThread.push(structuredClone(FINAL_REPLY_NOTE));
    printout.requestForms[0].name = "changed";
    printout.kbIndex.push("changed");
    const fresh = buildPrintout([USER_NOTE]);
    expect(fresh.activeThread).toEqual([USER_NOTE]);
    expect(fresh.requestForms[0]).toEqual(READ_FORM);
    expect(fresh.kbIndex).toEqual([...KB_INDEX]);
  });

  it("builds a model request whose only extra message is the system packet", () => {
    const printout = buildPrintout([USER_NOTE, TOOL_CALL_NOTE, TOOL_RESULT_NOTE]);
    const request = buildModelRequest(printout, "Rep #1");
    expect(request.repId).toBe("Rep #1");
    expect(request.readsOnly).toBe("printout");
    const [system, ...thread] = request.messages;
    expect(system.role).toBe("system");
    expect(system.content).toContain(POLICY_HEADER);
    expect(system.content).toContain("Knowledge base: collect-seed, encode-guardrails");
    expect(system.toolsAdded).toEqual(printout.requestForms);
    expect(thread).toEqual(printout.activeThread);
    expect(printout.kbIndex).toHaveLength(2);
  });
});

describe("workshop fixture", () => {
  it("returns the scripted ls output and rejects other commands", () => {
    expect(runWorkshopFixture("ls -1")).toBe("README.md\nnotes/\nticket-1042.md");
    expect(() => runWorkshopFixture("pwd")).toThrow("Unsupported scripted command: pwd");
  });
});
