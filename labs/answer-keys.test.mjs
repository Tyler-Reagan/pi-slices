// Run: node --test labs/answer-keys.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseTrace } from "../tracer/format.mjs";

const PI_SECTIONS = ["preamble", "tools", "rules", "docs", "model", "cwd"];
const PONYTAIL_COMMANDS = [
  "ponytail",
  "ponytail-review",
  "ponytail-audit",
  "ponytail-gain",
  "ponytail-debt",
  "ponytail-help",
  "ponytail-task-to-pr",
];

const loadLab = (lab) =>
  parseTrace(readFileSync(fileURLToPath(new URL(`./${lab}/trace.jsonl`, import.meta.url)), "utf8"));

// Post-extension state: last phase per pair, falling back to first.
const effective = (records, event) => {
  const byPair = new Map();
  for (const r of records) {
    if (r.event !== event) continue;
    if (r.phase === "last" || !byPair.has(r.pair)) byPair.set(r.pair, r);
  }
  return [...byPair.values()].sort((a, b) => a.seq - b.seq);
};

const pairs = (records, event) => {
  const byPair = new Map();
  for (const r of records) {
    if (r.event !== event) continue;
    byPair.set(r.pair, { ...(byPair.get(r.pair) ?? {}), [r.phase]: r });
  }
  return [...byPair.values()];
};

const messageRoles = (messages) => messages.map((m) => m.role);
const toolNames = (payload) => payload.tools.map((t) => t.function?.name ?? t.name);

function assertLoopShape(at, records) {
  const requests = effective(records, "before_provider_request");
  assert.equal(requests.length, 2, at("expected 2 provider requests"));

  const turns = effective(records, "turn_end");
  assert.equal(turns.length, 2, at("expected 2 turns"));

  assert.deepEqual(
    requests.map((r) => messageRoles(r.data.payload.messages)),
    [
      ["system", "user"],
      ["system", "user", "assistant", "tool"],
    ],
    at("expected request roles [system, user] then [system, user, assistant, tool]"),
  );

  const contexts = effective(records, "context");
  assert.deepEqual(
    contexts.map((r) => messageRoles(r.data.messages)),
    [
      ["user"],
      ["user", "assistant", "toolResult"],
    ],
    at("expected context to see no system message: [user] then [user, assistant, toolResult]"),
  );

  const contextsWithSystem = effective(records, "context_with_system");
  assert.equal(contextsWithSystem.length, 2, at("expected 2 context_with_system events"));
  for (const [i, record] of contextsWithSystem.entries()) {
    const list = messageRoles(record.data.messages);
    assert.equal(list[0], "system", at(`expected context_with_system ${i + 1} to have system first`));
    assert.deepEqual(
      list.slice(1),
      messageRoles(contexts[i].data.messages),
      at(`expected context_with_system ${i + 1} to see the same context messages after system`),
    );
  }

  const orderedTurns = [...turns].sort((a, b) => a.data.turnIndex - b.data.turnIndex);
  assert.deepEqual(
    orderedTurns.map((t) => t.data.turnIndex),
    [0, 1],
    at("expected turns 0 and 1"),
  );
  assert.deepEqual(
    orderedTurns.map((t) => t.data.toolResults.length),
    [1, 0],
    at("expected 1 tool result in turn 0 and 0 in turn 1"),
  );
  assert.deepEqual(
    orderedTurns.map((t) => t.data.message.stopReason),
    ["toolUse", "stop"],
    at("expected turn stop reasons toolUse then stop"),
  );

  const settled = effective(records, "agent_before_settle");
  assert.equal(settled.length, 1, at("expected 1 agent_before_settle event"));
  assert.equal(settled[0].data.outcome, "completed", at("expected agent_before_settle outcome completed"));

  const bas = effective(records, "before_agent_start");
  assert.equal(bas.length, 1, at("expected 1 before_agent_start event"));
  for (const [i, request] of requests.entries()) {
    assert.equal(
      request.data.payload.messages[0].content,
      bas[0].data.systemPrompt,
      at(`expected request ${i + 1} system message to equal before_agent_start.systemPrompt`),
    );
  }

  return { requests, contexts, contextsWithSystem, turns: orderedTurns, settled, bas };
}

function assertBashOnlyLoadout(at, meta) {
  assert.deepEqual(
    meta.loadout.tools.map((t) => t.name),
    ["bash"],
    at("expected loadout tools to be bash only"),
  );
  assert.ok(
    meta.loadout.tools.every((t) => t.source === "builtin"),
    at("expected loadout tools to be builtin"),
  );
  assert.deepEqual(meta.loadout.activeTools, ["bash"], at("expected activeTools to be bash only"));
}

test("01-the-loop matches the answer key", () => {
  const lab = "01-the-loop";
  const at = (fact) => `${lab}: ${fact}`;
  const { meta, records } = loadLab(lab);
  const { requests, contextsWithSystem, bas } = assertLoopShape(at, records);

  assert.deepEqual(
    toolNames(requests[0].data.payload),
    ["bash"],
    at("expected request 1 tools to be bash only"),
  );
  assert.deepEqual(
    toolNames(requests[1].data.payload),
    ["bash"],
    at("expected request 2 tools to be bash only"),
  );
  assert.deepEqual(
    requests[1].data.payload.tools,
    requests[0].data.payload.tools,
    at("expected tools to match between requests"),
  );
  assert.deepEqual(
    requests[1].data.payload.messages[0],
    requests[0].data.payload.messages[0],
    at("expected system message to match between requests"),
  );

  const [, , assistant, tool] = requests[1].data.payload.messages;
  const callIds = assistant.tool_calls.map((call) => call.id);
  assert.equal(callIds.length, 1, at("expected request 2 to contain 1 assistant tool call"));
  assert.equal(
    assistant.tool_calls[0].function.name,
    "bash",
    at("expected request 2 assistant tool call to be bash"),
  );
  assert.deepEqual(
    callIds,
    [tool.tool_call_id],
    at("expected request 2 tool result to match the assistant tool call id"),
  );

  const systemSections = contextsWithSystem[0].data.messages[0].sections ?? {};
  assert.deepEqual(
    Object.keys(systemSections).sort(),
    [...PI_SECTIONS].sort(),
    at("expected pi system message to have six sections"),
  );

  assertBashOnlyLoadout(at, meta);
  assert.deepEqual(meta.loadout.commands, [], at("expected no extension commands in loadout"));
  assert.deepEqual(
    bas[0].data.systemPromptOptions.contextFiles,
    [],
    at("expected no context files in the default isolated lab"),
  );
  assert.deepEqual(
    bas[0].data.systemPromptOptions.skills,
    [],
    at("expected no skills in the default isolated lab"),
  );
});

test("case-ponytail matches the extension answer key", () => {
  const lab = "case-ponytail";
  const at = (fact) => `${lab}: ${fact}`;
  const { meta, records } = loadLab(lab);
  const { requests, contextsWithSystem } = assertLoopShape(at, records);

  const lab1 = loadLab("01-the-loop");
  const shape = (trace) => ({
    prompt: effective(trace.records, "input")[0]?.data.text,
    requestRoles: effective(trace.records, "before_provider_request").map((r) =>
      messageRoles(r.data.payload.messages),
    ),
    stopReasons: [...effective(trace.records, "turn_end")]
      .sort((a, b) => a.data.turnIndex - b.data.turnIndex)
      .map((t) => t.data.message.stopReason),
  });
  assert.deepEqual(
    shape({ records }),
    shape(lab1),
    at("expected the same prompt, request roles, and stop reasons as 01-the-loop"),
  );

  assert.deepEqual(
    toolNames(requests[0].data.payload),
    ["bash"],
    at("expected request 1 tools to remain bash only"),
  );
  assert.deepEqual(
    toolNames(requests[1].data.payload),
    ["bash"],
    at("expected request 2 tools to remain bash only"),
  );

  const basPairs = pairs(records, "before_agent_start");
  assert.equal(basPairs.length, 1, at("expected 1 before_agent_start pair"));
  const firstBas = basPairs[0].first?.data;
  const lastBas = basPairs[0].last?.data;
  assert.ok(firstBas && lastBas, at("expected first and last before_agent_start records"));

  const added = lastBas.systemPromptOptions?.sections ?? {};
  assert.ok(
    typeof added.ponytail === "string" && added.ponytail.length > 0,
    at("expected last before_agent_start to add a ponytail system prompt section"),
  );
  assert.ok(
    lastBas.systemPrompt.includes(added.ponytail),
    at("expected last systemPrompt to contain the ponytail section"),
  );
  assert.ok(
    lastBas.systemPrompt.startsWith(firstBas.systemPrompt),
    at("expected last systemPrompt to preserve all six pi sections from first unchanged"),
  );

  const systemSections = contextsWithSystem[0].data.messages[0].sections ?? {};
  assert.deepEqual(
    Object.keys(systemSections).filter((key) => key !== "ponytail").sort(),
    [...PI_SECTIONS].sort(),
    at("expected pi's six system prompt sections to be present"),
  );
  assert.ok(
    typeof systemSections.ponytail === "string" && systemSections.ponytail.length > 0,
    at("expected system message to include the ponytail section"),
  );

  assertBashOnlyLoadout(at, meta);
  assert.deepEqual(
    meta.loadout.commands.map((c) => c.name).sort(),
    [...PONYTAIL_COMMANDS].sort(),
    at("expected exactly the 7 ponytail commands in loadout"),
  );
  assert.ok(
    meta.loadout.commands.every((c) => c.source === "extension"),
    at("expected all ponytail commands to come from an extension"),
  );

  for (const event of ["input", "context", "before_provider_request"]) {
    const eventPairs = pairs(records, event);
    assert.ok(eventPairs.length > 0, at(`expected ${event} records`));
    for (const [i, pair] of eventPairs.entries()) {
      assert.ok(
        pair.first && pair.last,
        at(`expected paired first and last records for ${event} ${i + 1}`),
      );
      assert.deepEqual(
        pair.last.data,
        pair.first.data,
        at(`expected ${event} ${i + 1} last to equal first`),
      );
    }
  }

  for (const [i, request] of requests.entries()) {
    assert.equal(
      request.data.payload.messages[0].content,
      lastBas.systemPrompt,
      at(`expected request ${i + 1} system message to equal last before_agent_start.systemPrompt`),
    );
  }
});

test("03-anthropic-wire matches the answer key", () => {
  const lab = "03-anthropic-wire";
  const at = (fact) => `${lab}: ${fact}`;
  const { meta, records } = loadLab(lab);
  assertBashOnlyLoadout(at, meta);

  const requests = effective(records, "before_provider_request");
  assert.equal(requests.length, 2, at("expected 2 provider requests"));
  const assistantMessages = effective(records, "message_end")
    .filter((r) => r.data.message?.role === "assistant")
    .map((r) => r.data.message);
  assert.equal(assistantMessages.length, 2, at("expected 2 assistant messages"));
  for (const message of assistantMessages) {
    assert.equal(message.provider, "opencode-go", at("expected provider opencode-go"));
    assert.equal(message.model, "claude-haiku-5-5", at("expected model claude-haiku-5-5"));
    assert.equal(message.api, "anthropic-messages", at("expected api anthropic-messages"));
  }
  assert.deepEqual(
    assistantMessages.map((m) => m.stopReason),
    ["toolUse", "stop"],
    at("expected turn stop reasons toolUse then stop"),
  );
  assert.deepEqual(
    assistantMessages[0].content.map((b) => b.type),
    ["toolCall"],
    at("expected canonical assistant content to stay pi toolCall"),
  );
  assert.equal(
    assistantMessages[0].content[0].name,
    "bash",
    at("expected canonical assistant toolCall to be bash"),
  );

  const bas = effective(records, "before_agent_start")[0];
  const payloads = requests.map((r) => r.data.payload);
  for (const [i, payload] of payloads.entries()) {
    assert.equal(payload.model, "claude-haiku-5-5", at(`request ${i + 1} model`));
    assert.ok(Array.isArray(payload.system), at(`request ${i + 1} should have top-level system blocks`));
    const systemText = payload.system.map((b) => b.text ?? "").join("");
    assert.equal(systemText, bas.data.systemPrompt, at(`request ${i + 1} top-level system should equal before_agent_start.systemPrompt`));
    assert.ok(
      payload.messages.every((m) => m.role !== "system" || !m.content?.length),
      at(`request ${i + 1} messages should not carry the system prompt`),
    );
    assert.deepEqual(toolNames(payload), ["bash"], at(`request ${i + 1} tools should be bash only`));
    assert.ok(payload.tools[0].input_schema, at(`request ${i + 1} tool should use input_schema`));
    assert.ok(
      payload.messages.every((m) => !m.tool_calls && m.role !== "tool" && !m.reasoning_content),
      at(`request ${i + 1} should not use OpenAI-shaped wire fields`),
    );
  }

  const secondToolUse = payloads[1].messages
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .find((b) => b.type === "tool_use");
  assert.ok(secondToolUse, at("request 2 should contain a tool_use block"));
  assert.equal(secondToolUse.name, "bash", at("expected tool_use name bash"));
  assert.equal(
    secondToolUse.id,
    assistantMessages[0].content[0].id,
    at("expected tool_use id to match the canonical toolCall id"),
  );
  const toolResult = payloads[1].messages
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .find((b) => b.type === "tool_result");
  assert.ok(toolResult, at("request 2 should contain a tool_result block"));
  assert.equal(toolResult.tool_use_id, secondToolUse.id, at("expected tool_result tool_use_id to match tool_use id"));
  assert.match(toolResult.content, /a\.txt/, at("expected tool_result to carry the bash output"));

  const contexts = effective(records, "context");
  assert.deepEqual(
    contexts.map((r) => messageRoles(r.data.messages)),
    [["user"], ["user", "assistant", "toolResult"]],
    at("expected canonical context to stay pi messages"),
  );
  assert.equal(
    contexts[1].data.messages[1].content[0].type,
    "toolCall",
    at("expected canonical assistant content to stay toolCall"),
  );
});

test("04-extension-authoring matches the authoring answer key", () => {
  const lab = "04-extension-authoring";
  const at = (fact) => `${lab}: ${fact}`;
  const { meta, records } = loadLab(lab);
  const extensionPath = fileURLToPath(new URL("./04-extension-authoring/extension.ts", import.meta.url));

  assert.deepEqual(
    meta.loadout.tools.map((t) => t.name),
    ["bash", "count_words"],
    at("expected bash and count_words in loadout tools"),
  );
  assert.equal(meta.loadout.tools[0].source, "builtin", at("expected bash to be builtin"));
  const countTool = meta.loadout.tools.find((t) => t.name === "count_words");
  assert.equal(countTool.path, extensionPath, at("expected count_words path to point at the lab extension"));
  assert.equal(countTool.source, "cli", at("expected CLI-loaded extension tool source to be cli"));
  assert.deepEqual(meta.loadout.activeTools, ["bash", "count_words"], at("expected both tools active"));
  const countCommand = meta.loadout.commands.find((c) => c.name === "count");
  assert.ok(countCommand, at("expected /count command in loadout"));
  assert.equal(countCommand.source, "extension", at("expected /count source extension"));
  assert.equal(countCommand.path, extensionPath, at("expected /count path to point at the lab extension"));

  const { requests, contexts } = assertLoopShape(at, records);
  const payloads = requests.map((r) => r.data.payload);
  for (const [i, payload] of payloads.entries()) {
    assert.deepEqual(toolNames(payload), ["bash", "count_words"], at(`request ${i + 1} tools`));
    const schema = payload.tools.find((t) => t.function?.name === "count_words").function;
    assert.equal(schema.description, "Count the words in a short piece of text.", at("tool description"));
    assert.deepEqual(schema.parameters.required, ["text"], at("expected text as required parameter"));
    assert.equal(schema.parameters.properties.text.type, "string", at("expected text string parameter"));
  }

  const assistantMessages = effective(records, "message_end")
    .filter((r) => r.data.message?.role === "assistant")
    .map((r) => r.data.message);
  assert.equal(assistantMessages.length, 2, at("expected 2 assistant messages"));
  assert.deepEqual(
    assistantMessages.map((m) => m.stopReason),
    ["toolUse", "stop"],
    at("expected stop reasons toolUse then stop"),
  );
  const toolCall = assistantMessages[0].content.find((b) => b.type === "toolCall");
  assert.ok(toolCall, at("expected canonical assistant toolCall"));
  assert.equal(toolCall.name, "count_words", at("expected count_words toolCall"));
  assert.match(toolCall.arguments.text, /pi extensions are small programs\.?/, at("expected prompt sentence in arguments"));

  const toolResultPairs = pairs(records, "tool_result");
  assert.equal(toolResultPairs.length, 1, at("expected 1 tool_result pair"));
  const firstResult = toolResultPairs[0].first.data;
  const lastResult = toolResultPairs[0].last.data;
  assert.equal(firstResult.toolName, "count_words", at("expected tool_result to be for count_words"));
  const firstText = firstResult.content.map((b) => b.text).join("\n");
  const lastText = lastResult.content.map((b) => b.text).join("\n");
  assert.equal(firstText, "The text has 5 words.", at("expected first-phase tool result before the hook"));
  assert.equal(lastText, "The text has 5 words.\n[tagged by authoring lab]", at("expected last-phase tool result to include the hook tag"));
  assert.equal(lastResult.details.count, 5, at("expected details count to survive the hook"));

  const contextToolResult = contexts[1].data.messages.at(-1);
  assert.equal(contextToolResult.role, "toolResult", at("expected canonical toolResult message"));
  assert.equal(contextToolResult.toolName, "count_words", at("expected canonical toolResult toolName"));
  assert.match(
    contextToolResult.content.map((b) => b.text).join("\n"),
    /\[tagged by authoring lab\]/,
    at("expected canonical toolResult to carry the hook tag"),
  );

  const secondRequest = payloads[1];
  const wireAssistant = secondRequest.messages.find((m) => m.role === "assistant" && m.tool_calls);
  assert.ok(wireAssistant, at("expected wire assistant tool_calls in request 2"));
  assert.equal(wireAssistant.tool_calls[0].function.name, "count_words", at("expected count_words on the wire"));
  const wireTool = secondRequest.messages.find((m) => m.role === "tool");
  assert.ok(wireTool, at("expected wire tool message in request 2"));
  assert.equal(wireTool.tool_call_id, toolCall.id, at("expected wire tool_call_id to match toolCall id"));
  assert.match(wireTool.content, /\[tagged by authoring lab\]/, at("expected request 2 tool result to carry the hook tag"));
});

test("02-discovery matches the answer key", () => {
  const lab = "02-discovery";
  const at = (fact) => `${lab}: ${fact}`;
  const { meta, records } = loadLab(lab);

  const commands = meta.loadout.commands;
  assert.ok(
    commands.some((c) => c.name === "brief" && c.source === "prompt"),
    at("expected a brief prompt-template command in the loadout"),
  );
  assert.ok(
    commands.some((c) => c.name === "skill:demo" && c.source === "skill"),
    at("expected a skill:demo command in the loadout"),
  );

  const discovers = records.filter((r) => r.event === "resources_discover" && r.phase === "first");
  assert.ok(discovers.length >= 1, at("expected at least one resources_discover event"));
  assert.ok(
    discovers.every((r) => r.data.reason === "startup"),
    at("expected resources_discover reason startup"),
  );
  assert.ok(
    discovers.every((r) => r.data.cwd.endsWith(`labs/${lab}/fixture`)),
    at("expected resources_discover cwd to be the fixture directory"),
  );

  const input = effective(records, "input")[0];
  assert.equal(input.data.text, "/brief", at("expected raw input to be /brief"));

  const bas = effective(records, "before_agent_start")[0];
  assert.notEqual(bas.data.prompt, "/brief", at("expected before_agent_start.prompt to be the expanded template"));
  assert.match(bas.data.prompt, /Answer in one short sentence/, at("expected the expanded template instruction"));

  const spo = bas.data.systemPromptOptions;
  assert.ok(
    spo.contextFiles.some((f) => f.path.endsWith(`${lab}/fixture/AGENTS.md`)),
    at("expected contextFiles to include the fixture AGENTS.md"),
  );
  assert.ok(
    spo.skills.some((s) => s.name === "demo"),
    at("expected skills to include the demo skill"),
  );
  assert.ok(bas.data.systemPrompt.includes("kestrel"), at("expected system prompt to contain kestrel"));
  assert.ok(bas.data.systemPrompt.includes("demo"), at("expected system prompt to contain demo"));
});
