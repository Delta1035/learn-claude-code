import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { SkillLoader } from "./skills.js";

if (process.env.ANTHROPIC_BASE_URL) {
  delete process.env.ANTHROPIC_AUTH_TOKEN;
}

export const client = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL,
});

export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();

// Global skill loader
export const skillLoader = new SkillLoader();

export const SYSTEM = `You are a coding agent at ${WORKDIR}.

SKILL SYSTEM:
1. When you need domain knowledge, call skill_list to see available skills
2. Call skill_inject(skill_name) to load specific knowledge
3. Knowledge arrives via tool_result, then proceed with task

Available skills on load: ${skillLoader.list().join(", ")}

Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "bash",
    description: "Run a shell command.",
    input_schema: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
    },
  },
  {
    name: "read_file",
    description: "Read a file.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, limit: { type: "number" } },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Edit a file.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string" },
        old_text: { type: "string" },
        new_text: { type: "string" },
      },
      required: ["path", "old_text", "new_text"],
    },
  },
  {
    name: "skill_list",
    description: "List all available skills with descriptions.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "skill_inject",
    description: "Inject a skill's knowledge into context via tool_result.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
];

const DANGEROUS_PATTERNS = ["rm -rf /", "sudo", "shutdown", "reboot", "> /dev/"];

function safePath(p: string): string {
  const fullPath = resolve(WORKDIR, p);
  const rel = relative(WORKDIR, fullPath);
  if (rel.startsWith("..") || rel.startsWith("/")) {
    throw new Error(`Path escapes workspace: ${p}`);
  }
  return fullPath;
}

export function runBash(command: string): string {
  if (DANGEROUS_PATTERNS.some((p) => command.includes(p))) {
    return "Error: Dangerous command blocked";
  }
  try {
    const result = spawnSync(command, {
      shell: true,
      cwd: WORKDIR,
      encoding: "utf8",
      timeout: 120_000,
    });
    const out = ((result.stdout ?? "") + (result.stderr ?? "")).trim();
    if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") {
      return "Error: Timeout (120s)";
    }
    return out ? out.slice(0, 50_000) : "(no output)";
  } catch {
    return "Error: Timeout (120s)";
  }
}

export function runRead(path: string, limit?: number): string {
  try {
    const content = readFileSync(safePath(path), "utf8");
    if (limit) {
      return content.split("\n").slice(0, limit).join("\n").slice(0, 50_000);
    }
    return content.slice(0, 50_000);
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

export function runWrite(path: string, content: string): string {
  try {
    writeFileSync(safePath(path), content);
    return `Wrote ${content.length} bytes to ${path}`;
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

export function runEdit(path: string, oldText: string, newText: string): string {
  try {
    const fullPath = safePath(path);
    const content = readFileSync(fullPath, "utf8");
    if (!content.includes(oldText)) {
      return "Error: old_text not found";
    }
    writeFileSync(fullPath, content.replace(oldText, newText));
    return `Edited ${path}`;
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

export function runSkillList(): string {
  const skills = skillLoader.listWithDescription();
  return skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
}

export function runSkillInject(name: string): string {
  return skillLoader.inject(name);
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string, args.limit as number | undefined),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  edit_file: (args) => runEdit(args.path as string, args.old_text as string, args.new_text as string),
  skill_list: () => runSkillList(),
  skill_inject: (args) => runSkillInject(args.name as string),
};

export async function agentLoop(messages: Anthropic.MessageParam[]): Promise<void> {
  while (true) {
    const response = await client.messages.create({
      model: MODEL,
      system: SYSTEM,
      messages,
      tools: TOOLS,
      max_tokens: 8000,
    });

    messages.push({ role: "assistant", content: response.content });

    if (response.stop_reason !== "tool_use") {
      return;
    }

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type === "tool_use") {
        const toolName = block.name;
        const args = block.input as Record<string, unknown>;
        process.stdout.write(`\x1b[33m[${toolName}]\x1b[0m\n`);

        const handler = TOOL_HANDLERS[toolName];
        const output = handler ? handler(args) : `Error: Unknown tool ${toolName}`;
        process.stdout.write(output.slice(0, 200) + "\n");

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
