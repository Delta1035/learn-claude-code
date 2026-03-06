#!/usr/bin/env node
/**
 * s01-agent-loop - The Agent Loop
 *
 * The entire secret of an AI coding agent in one pattern:
 *   while stop_reason == "tool_use":
 *     response = LLM(messages, tools)
 *     execute tools
 *     append results
 */
import * as readline from "readline/promises";
import type Anthropic from "@anthropic-ai/sdk";
import { agentLoop } from "./agent.js";

async function main(): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const history: Anthropic.MessageParam[] = [];

  const cleanup = (): void => {
    rl.close();
    process.stdout.write("\n");
    process.exit(0);
  };

  process.on("SIGINT", cleanup);

  while (true) {
    let query: string;
    try {
      query = await rl.question("\x1b[36ms01 >> \x1b[0m");
    } catch {
      break;
    }

    if (!query.trim() || ["q", "exit"].includes(query.trim().toLowerCase())) {
      break;
    }

    history.push({ role: "user", content: query });
    await agentLoop(history);

    const lastContent = history[history.length - 1]?.content;
    if (Array.isArray(lastContent)) {
      for (const block of lastContent) {
        if (typeof block === "object" && "text" in block) {
          process.stdout.write(block.text + "\n");
        }
      }
    }
    process.stdout.write("\n");
  }

  rl.close();
}

main().catch(console.error);
