import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { TaskManager } from "./tasks.js";

if (process.env.ANTHROPIC_BASE_URL) {
  delete process.env.ANTHROPIC_AUTH_TOKEN;
}

export const client = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL,
});

export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();

// Global task manager
export const taskManager = new TaskManager();

export const SYSTEM = `You are a coding agent at ${WORKDIR}.

TASK SYSTEM:
1. Create tasks with task_create(description, dependencies?)
2. View tasks with task_list
3. Start a task with task_start(id)
4. Complete with task_complete(id, result?)
5. View dependency graph with task_graph

Tasks with dependencies will wait until dependencies are completed.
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
    name: "task_create",
    description: "Create a new task. Optionally specify dependencies (task IDs that must complete first).",
    input_schema: {
      type: "object",
      properties: {
        description: { type: "string" },
        dependencies: { type: "array", items: { type: "string" } },
      },
      required: ["description"],
    },
  },
  {
    name: "task_list",
    description: "List all tasks with status.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "task_start",
    description: "Mark a task as in_progress.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "task_complete",
    description: "Mark a task as completed with optional result.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        result: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "task_graph",
    description: "Show dependency graph in DOT format.",
    input_schema: { type: "object", properties: {} },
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

export function runTaskCreate(description: string, dependencies: string[] = []): string {
  const task = taskManager.create(description, dependencies);
  return `Created task: ${task.id}\n${taskManager.formatList()}`;
}

export function runTaskList(): string {
  return taskManager.formatList();
}

export function runTaskStart(id: string): string {
  const task = taskManager.get(id);
  if (!task) return `Error: Task ${id} not found`;

  // Check dependencies
  const incompleteDeps = task.dependencies.filter((depId) => taskManager.get(depId)?.status !== "completed");
  if (incompleteDeps.length > 0) {
    return `Cannot start: dependencies not completed: ${incompleteDeps.join(", ")}`;
  }

  const success = taskManager.start(id);
  return success ? `Started ${id}` : `Error: Could not start ${id}`;
}

export function runTaskComplete(id: string, result?: string): string {
  const success = taskManager.complete(id, result);
  return success ? `Completed ${id}` : `Error: Could not complete ${id}`;
}

export function runTaskGraph(): string {
  return taskManager.getDependencyGraph();
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string, args.limit as number | undefined),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  edit_file: (args) => runEdit(args.path as string, args.old_text as string, args.new_text as string),
  task_create: (args) => runTaskCreate(args.description as string, (args.dependencies as string[]) || []),
  task_list: () => runTaskList(),
  task_start: (args) => runTaskStart(args.id as string),
  task_complete: (args) => runTaskComplete(args.id as string, args.result as string | undefined),
  task_graph: () => runTaskGraph(),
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
