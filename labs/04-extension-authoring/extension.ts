import { Type } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

function countWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const countWordsTool = defineTool({
  name: "count_words",
  label: "Count words",
  description: "Count the words in a short piece of text.",
  parameters: Type.Object({
    text: Type.String({ description: "Text whose words should be counted" }),
  }),
  async execute(_toolCallId, params) {
    const count = countWords(params.text);
    return {
      content: [{ type: "text", text: `The text has ${count} words.` }],
      details: { count },
    };
  },
});

export default function (pi: ExtensionAPI) {
  pi.registerTool(countWordsTool);

  pi.registerCommand("count", {
    description: "Count the words in the command arguments",
    handler: async (args, ctx) => {
      ctx.ui.notify(`${countWords(args)} word(s)`, "info");
    },
  });

  pi.on("tool_result", async (event) => {
    if (event.toolName !== "count_words") return;
    return {
      content: [...event.content, { type: "text", text: "[tagged by authoring lab]" }],
    };
  });
}
