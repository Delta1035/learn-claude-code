import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { BackgroundManager } from "./background.js";

if (process.env.ANTHROPIC_BASE_URL) delete process.env.ANTHROPIC_AUTH_TOKEN;

export const client = new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL });
export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();
export const bgManager = new BackgroundManager();

export const SYSTEM = `You are a coding agent at ${WORKDIR}.

BACKGROUND TASKS:
- bg_run(command): Run command in background
- bg_list(): List all background tasks
- bg_check(): Check for completed task notifications
- bg_kill(id): Kill a running background task

Long operations should run in background. Agent keeps thinking.
Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  { name: "bash", description: "Run a shell command.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: { path: { type: "string" }, limit: { type: "number" } }, required: ["path"] } },
  { name: "write_file", description: "Write a file.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "bg_run", description: "Run a command in the background.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "bg_list", description: "List background tasks.", input_schema: { type: "object", properties: {} } },
  { name: "bg_check", description: "Check for completed task notifications.", input_schema: { type: "object", properties: {} } },
  { name: "bg_kill", description: "Kill a background task.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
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

export function runRead(path: string, limit?: number): string {
  try {
    const content = readFileSync(safePath(path), "utf8");
    return limit ? content.split("\n").slice(0, limit).join("\n").slice(0, 50_000) : content.slice(0, 50_000);
  } catch (e) { return `Error: ${(e as Error).message}`; }
}

export function runWrite(path: string, content: string): string {
  try { writeFileSync(safePath(path), content); return `Wrote ${content.length} bytes to ${path}`; }
  catch (e) { return `Error: ${(e as Error).message}`; }
}

export function runBgRun(command: string): string {
  const id = bgManager.run(command);
  return `Started background task: ${id}`;
}

export function runBgList(): string {
  return bgManager.formatList();
}

export function runBgCheck(): string {
  const notifs = bgManager.getNotifications();
  return notifs.length > 0 ? notifs.join("\n") : "No new notifications.";
}

export function runBgKill(id: string): string {
  return bgManager.kill(id) ? `Killed ${id}` : `Could not kill ${id}`;
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string, args.limit as number | undefined),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  bg_run: (args) => runBgRun(args.command as string),
  bg_list: () => runBgList(),
  bg_check: () => runBgCheck(),
  bg_kill: (args) => runBgKill(args.id as string),
};

export async function agentLoop(messages: Anthropic.MessageParam[]): Promise<void> {
  while (true) {
    // Inject notifications if any
    if (bgManager.hasNotifications()) {
      messages.push({ role: "user", content: `[Notifications]\n${runBgCheck()}` });
    }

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
