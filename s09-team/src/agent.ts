import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { MailboxSystem } from "./mailbox.js";
import { TeammateManager, TeammateConfig } from "./teammate.js";

if (process.env.ANTHROPIC_BASE_URL) delete process.env.ANTHROPIC_AUTH_TOKEN;

export const client = new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL });
export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();
export const mailboxSystem = new MailboxSystem();
export const teammateManager = new TeammateManager(client, mailboxSystem);

export const SYSTEM = `You are the lead agent at ${WORKDIR}.

TEAM SYSTEM:
- teammate_add(name, role, systemPrompt?): Add a teammate
- teammate_list(): List teammates
- teammate_msg(to, content): Send message to teammate
- teammate_check(name): Check mailbox for replies
- team_process(): Have all teammates process their messages

Delegate to teammates for parallel work.
Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  { name: "bash", description: "Run a shell command.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Write a file.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "teammate_add", description: "Add a teammate.", input_schema: { type: "object", properties: { name: { type: "string" }, role: { type: "string" }, systemPrompt: { type: "string" } }, required: ["name", "role"] } },
  { name: "teammate_list", description: "List teammates.", input_schema: { type: "object", properties: {} } },
  { name: "teammate_msg", description: "Send message to teammate.", input_schema: { type: "object", properties: { to: { type: "string" }, content: { type: "string" } }, required: ["to", "content"] } },
  { name: "teammate_check", description: "Check teammate mailbox.", input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "team_process", description: "Process all teammate messages.", input_schema: { type: "object", properties: {} } },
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

export function runTeammateAdd(name: string, role: string, systemPrompt?: string): string {
  const config: TeammateConfig = { name, role, systemPrompt };
  teammateManager.add(config);
  return `Added teammate: ${name} (${role})`;
}

export function runTeammateList(): string {
  const list = teammateManager.list();
  return list.length > 0 ? list.join(", ") : "No teammates yet.";
}

export function runTeammateMsg(to: string, content: string): string {
  const id = mailboxSystem.send("lead", to, content);
  return `Message sent to ${to}: ${id}`;
}

export function runTeammateCheck(name: string): string {
  const mailbox = mailboxSystem.getMailbox("lead");
  const unread = mailbox.getUnread().filter((m) => m.from === name);
  if (unread.length === 0) return `No messages from ${name}.`;
  unread.forEach((m) => mailbox.markRead(m.id));
  return unread.map((m) => `From ${m.from}: ${m.content}`).join("\n---\n");
}

export async function runTeamProcess(): Promise<string> {
  await teammateManager.processAll();
  return "All teammates processed their messages.";
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string | Promise<string>> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  teammate_add: (args) => runTeammateAdd(args.name as string, args.role as string, args.systemPrompt as string | undefined),
  teammate_list: () => runTeammateList(),
  teammate_msg: (args) => runTeammateMsg(args.to as string, args.content as string),
  teammate_check: (args) => runTeammateCheck(args.name as string),
  team_process: () => runTeamProcess(),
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
