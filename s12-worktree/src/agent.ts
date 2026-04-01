import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { WorktreeManager } from "./worktree.js";

if (process.env.ANTHROPIC_BASE_URL) delete process.env.ANTHROPIC_AUTH_TOKEN;

export const client = new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL });
export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();
export const worktreeManager = new WorktreeManager();

export const SYSTEM = `You are an agent at ${WORKDIR}.

WORKTREE SYSTEM:
Each task gets its own directory (worktree) via git worktree.
- worktree_create(taskId): Create isolated worktree
- worktree_list(): List worktrees
- worktree_bash(worktreeId, command): Run command in worktree
- worktree_remove(worktreeId): Clean up worktree

Tasks manage goals, worktrees manage directories, bound by ID.
Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  { name: "bash", description: "Run a shell command in main repo.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Write a file.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "worktree_create", description: "Create a worktree for a task.", input_schema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] } },
  { name: "worktree_list", description: "List worktrees.", input_schema: { type: "object", properties: {} } },
  { name: "worktree_bash", description: "Run command in a worktree.", input_schema: { type: "object", properties: { worktreeId: { type: "string" }, command: { type: "string" } }, required: ["worktreeId", "command"] } },
  { name: "worktree_remove", description: "Remove a worktree.", input_schema: { type: "object", properties: { worktreeId: { type: "string" } }, required: ["worktreeId"] } },
];

const DANGEROUS_PATTERNS = ["rm -rf /", "sudo", "shutdown", "reboot", "> /dev/"];

function safePath(p: string): string {
  const fullPath = resolve(WORKDIR, p);
  const rel = relative(WORKDIR, fullPath);
  if (rel.startsWith("..") || rel.startsWith("/")) throw new Error(`Path escapes: ${p}`);
  return fullPath;
}

export function runBash(command: string): string {
  if (DANGEROUS_PATTERNS.some((p) => command.includes(p))) return "Error: Dangerous command blocked";
  const result = spawnSync(command, { shell: true, cwd: WORKDIR, encoding: "utf8", timeout: 120_000 });
  const out = ((result.stdout ?? "") + (result.stderr ?? "")).trim();
  return out ? out.slice(0, 50_000) : "(no output)";
}

export function runRead(path: string): string {
  try { return readFileSync(safePath(path), "utf8").slice(0, 50_000); }
  catch (e) { return `Error: ${(e as Error).message}`; }
}

export function runWrite(path: string, content: string): string {
  try { writeFileSync(safePath(path), content); return `Wrote ${content.length} bytes to ${path}`; }
  catch (e) { return `Error: ${(e as Error).message}`; }
}

export function runWorktreeCreate(taskId: string): string {
  try {
    const wt = worktreeManager.create(taskId);
    return `Created worktree: ${wt.id} at ${wt.path}`;
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

export function runWorktreeList(): string {
  return worktreeManager.formatList();
}

export async function runWorktreeBash(worktreeId: string, command: string): Promise<string> {
  const wt = worktreeManager.get(worktreeId);
  if (!wt) return `Error: Worktree ${worktreeId} not found`;

  const result = await worktreeManager.runInWorktree(worktreeId, command);
  return result.output.slice(0, 50_000) || "(no output)";
}

export function runWorktreeRemove(worktreeId: string): string {
  const success = worktreeManager.remove(worktreeId);
  return success ? `Removed ${worktreeId}` : `Error: Could not remove ${worktreeId}`;
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string | Promise<string>> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  worktree_create: (args) => runWorktreeCreate(args.taskId as string),
  worktree_list: () => runWorktreeList(),
  worktree_bash: (args) => runWorktreeBash(args.worktreeId as string, args.command as string),
  worktree_remove: (args) => runWorktreeRemove(args.worktreeId as string),
};

export async function agentLoop(messages: Anthropic.MessageParam[]): Promise<void> {
  while (true) {
    const response = await client.messages.create({ model: MODEL, system: SYSTEM, messages, tools: TOOLS, max_tokens: 8000 });
    messages.push({ role: "assistant", content: response.content });
    if (response.stop_reason !== "tool_use") return;

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type === "tool_use") {
        const handler = TOOL_HANDLERS[block.name];
        const output = await Promise.resolve(handler ? handler(block.input as Record<string, unknown>) : `Error: Unknown tool ${block.name}`);
        process.stdout.write(`\x1b[33m[${block.name}]\x1b[0m ${output.slice(0, 100)}\n`);
        results.push({ type: "tool_result", tool_use_id: block.id, content: output });
      }
    }
    messages.push({ role: "user", content: results });
  }
}
