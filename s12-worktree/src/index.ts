import readline from "readline";
import Anthropic from "@anthropic-ai/sdk";
import { agentLoop } from "./agent.js";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const prompt = (q: string): Promise<string> => new Promise((r) => rl.question(q, r));

async function main() {
  console.log("s12 >> Worktree + Task Isolation - Each works in its own directory (q to quit):");
  const history: Anthropic.MessageParam[] = [];

  while (true) {
    const input = await prompt("s12 >> ");
    if (input.toLowerCase() === "q" || input.toLowerCase() === "exit") break;

    history.push({ role: "user", content: input });
    await agentLoop(history);

    const last = history[history.length - 1];
    if (last.role === "assistant") {
      const content = last.content;
      const text = typeof content === "string" ? content : content.filter((c) => c.type === "text").map((c) => (c as Anthropic.TextBlock).text).join("\n");
      console.log(text);
    }
  }
  rl.close();
}

main();
