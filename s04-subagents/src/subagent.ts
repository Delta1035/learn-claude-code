import Anthropic from "@anthropic-ai/sdk";
import { client, MODEL, TOOLS, TOOL_HANDLERS } from "./agent.js";

export interface SubagentResult {
  task: string;
  messages: Anthropic.MessageParam[];
  finalResponse: string;
}

export async function spawnSubagent(
  task: string,
  systemPrompt?: string
): Promise<SubagentResult> {
  // Isolated message history for this subtask
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: task },
  ];

  const system = systemPrompt || `You are a subagent focused on completing a specific subtask. Be concise. Work in ${process.cwd()}.`;

  while (true) {
    const response = await client.messages.create({
      model: MODEL,
      system,
      messages,
      tools: TOOLS,
      max_tokens: 4000,
    });

    messages.push({ role: "assistant", content: response.content });

    if (response.stop_reason !== "tool_use") {
      // Extract final text response
      const textBlocks = response.content
        .filter((c) => c.type === "text")
        .map((c) => (c as Anthropic.TextBlock).text);
      return {
        task,
        messages,
        finalResponse: textBlocks.join("\n"),
      };
    }

    // Handle tool calls
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type === "tool_use") {
        const toolName = block.name;
        const args = block.input as Record<string, unknown>;

        const handler = TOOL_HANDLERS[toolName];
        const output = handler ? handler(args) : `Error: Unknown tool ${toolName}`;

        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: output,
        });
      }
    }

    messages.push({ role: "user", content: results });
  }
}
