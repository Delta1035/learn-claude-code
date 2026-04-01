import readline from "readline";
import Anthropic from "@anthropic-ai/sdk";
import { agentLoop, todoManager } from "./agent.js";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const prompt = (query: string): Promise<string> =>
  new Promise((resolve) => rl.question(query, resolve));

async function main() {
  console.log("s03 >> TodoWrite - Plan before you act (q to quit):");

  const history: Anthropic.MessageParam[] = [];

  while (true) {
    const userInput = await prompt("s03 >> ");
    if (userInput.toLowerCase() === "q" || userInput.toLowerCase() === "exit") {
      break;
    }

    history.push({ role: "user", content: userInput });
    await agentLoop(history);

    const lastMessage = history[history.length - 1];
    if (lastMessage.role === "assistant") {
      const content = lastMessage.content;
      if (typeof content === "string") {
        console.log(content);
      } else if (Array.isArray(content)) {
        const textBlocks = content
          .filter((c) => c.type === "text")
          .map((c) => (c as Anthropic.TextBlock).text);
        console.log(textBlocks.join("\n"));
      }
    }
  }

  rl.close();
}

main();
