import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { TaskBoard } from "./board.js";

if (process.env.ANTHROPIC_BASE_URL) delete process.env.ANTHROPIC_AUTH_TOKEN;

export const client = new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL });
export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();
export const taskBoard = new TaskBoard();

export const SYSTEM = `You are an autonomous agent at ${WORKDIR}.

AUTONOMOUS MODE:
1. Scan: board_scan() - see open tasks
2. Claim: board_claim(task_id) - claim a task
3. Work: Complete the task
4. Complete: board_complete(task_id) - mark done
5. Check timeouts: board_reclaim() - reset timed out tasks

Self-governance: If claimed task times out, others can reclaim.
Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  { name: "bash", description: "Run a shell command.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Write a file.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "board_scan", description: "Scan the task board for open tasks.", input_schema: { type: "object", properties: {} } },
  { name: "board_post", description: "Post a new task to the board.", input_schema: { type: "object", properties: { description: { type: "string" }, timeoutSeconds: { type: "number" } }, required: ["description"] } },
  { name: "board_claim", description: "Claim an open task.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "board_complete", description: "Complete a claimed task.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "board_reclaim", description: "Reclaim timed out tasks.", input_schema: { type: "object", properties: {} } },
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

export function runBoardScan(): string {
  taskBoard.reclaimTimedOut(); // Auto cleanup
  return taskBoard.formatBoard();
}

export function runBoardPost(description: string, timeoutSeconds?: number): string {
  const task = taskBoard.post(description, timeoutSeconds);
  return `Posted: ${task.id}`;
}

export function runBoardClaim(id: string): string {
  // Try to reclaim timed out tasks first
  taskBoard.reclaimTimedOut();
  const success = taskBoard.claim(id, "agent");
  return success ? `Claimed ${id}` : `Could not claim ${id}`;
}

export function runBoardComplete(id: string): string {
  const success = taskBoard.complete(id, "agent");
  return success ? `Completed ${id}` : `Could not complete ${id}`;
}

export function runBoardReclaim(): string {
  const reclaimed = taskBoard.reclaimTimedOut();
  return reclaimed.length > 0 ? `Reclaimed: ${reclaimed.map((t) => t.id).join(", ")}` : "No timed out tasks.";
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  board_scan: () => runBoardScan(),
  board_post: (args) => runBoardPost(args.description as string, args.timeoutSeconds as number | undefined),
  board_claim: (args) => runBoardClaim(args.id as string),
  board_complete: (args) => runBoardComplete(args.id as string),
  board_reclaim: () => runBoardReclaim(),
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
        const output = handler ? handler(block.input as Record<string, unknown>) : `Error: Unknown tool ${block.name}`;
        process.stdout.write(`\x1b[33m[${block.name}]\x1b[0m ${output.slice(0, 100)}\n`);
        results.push({ type: "tool_result", tool_use_id: block.id, content: output });
      }
    }
    messages.push({ role: "user", content: results });
  }
}
