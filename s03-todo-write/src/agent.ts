import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { TodoManager } from "./todo.js";

if (process.env.ANTHROPIC_BASE_URL) {
  delete process.env.ANTHROPIC_AUTH_TOKEN;
}

export const client = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL,
});

export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();

// Global todo manager
export const todoManager = new TodoManager();

export const SYSTEM = `You are a coding agent at ${WORKDIR}.

BEFORE acting, create a plan using todo_write.
Then execute each todo one by one.
Use todo_list to see current todos.
Mark todos as started and completed as you progress.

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
    description: "Read a file. Use limit to read first N lines.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string" },
        limit: { type: "number" },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Edit a file by replacing old_text with new_text.",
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
    name: "todo_write",
    description: "Create a todo list for a task. Provide todos as an array of strings.",
    input_schema: {
      type: "object",
      properties: {
        todos: {
          type: "array",
          items: { type: "string" },
          description: "Array of todo items to create",
        },
      },
      required: ["todos"],
    },
  },
  {
    name: "todo_list",
    description: "List all current todos with their status.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "todo_start",
    description: "Mark a todo as in_progress by its ID.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "todo_complete",
    description: "Mark a todo as completed by its ID.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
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
  if (DANGEROUS_PATTERNS.some((pattern) => command.includes(pattern))) {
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
    const lines = content.split("\n");
    if (limit && limit < lines.length) {
      return lines.slice(0, limit).join("\n").slice(0, 50_000);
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
      return "Error: old_text not found in file";
    }
    writeFileSync(fullPath, content.replace(oldText, newText));
    return `Edited ${path}`;
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

// Todo handlers
export function runTodoWrite(todos: string[]): string {
  const ids: string[] = [];
  for (const content of todos) {
    const id = todoManager.add(content);
    ids.push(id);
  }
  return `Created ${todos.length} todo(s):\n${todoManager.formatList()}`;
}

export function runTodoList(): string {
  return todoManager.formatList();
}

export function runTodoStart(id: string): string {
  const success = todoManager.start(id);
  return success ? `Started ${id}` : `Error: Could not start ${id}`;
}

export function runTodoComplete(id: string): string {
  const success = todoManager.complete(id);
  return success ? `Completed ${id}` : `Error: Could not complete ${id}`;
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string, args.limit as number | undefined),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  edit_file: (args) => runEdit(args.path as string, args.old_text as string, args.new_text as string),
  todo_write: (args) => runTodoWrite(args.todos as string[]),
  todo_list: () => runTodoList(),
  todo_start: (args) => runTodoStart(args.id as string),
  todo_complete: (args) => runTodoComplete(args.id as string),
};

export async function agentLoop(messages: Anthropic.MessageParam[]): Promise<void> {
  while (true) {
    // Check if we should nag about todos
    if (todoManager.shouldNag()) {
      const nagMsg = todoManager.getNagMessage();
      if (nagMsg) {
        messages.push({
          role: "user",
          content: nagMsg,
        });
      }
    }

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
