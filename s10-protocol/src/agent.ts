import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { ProtocolHandler, ProtocolMessage } from "./protocol.js";

if (process.env.ANTHROPIC_BASE_URL) delete process.env.ANTHROPIC_AUTH_TOKEN;

export const client = new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL });
export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();
export const protocolHandler = new ProtocolHandler();

// In-memory message log for demo
export const messageLog: ProtocolMessage[] = [];

export const SYSTEM = `You are a protocol-aware agent at ${WORKDIR}.

PROTOCOLS:
1. request_response: Standard request with expected reply
2. broadcast: Send to all, no reply expected
3. delegate: Assign task and expect progress updates

All messages use request_id for correlation.
Act, don't explain.`;

export const TOOLS: Anthropic.Tool[] = [
  { name: "bash", description: "Run a shell command.", input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Write a file.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "protocol_send", description: "Send a protocol message.", input_schema: { type: "object", properties: { protocol: { type: "string" }, to: { type: "string" }, action: { type: "string" }, payload: { type: "object" } }, required: ["protocol", "to", "action"] } },
  { name: "protocol_log", description: "View message log with request_id correlation.", input_schema: { type: "object", properties: {} } },
  { name: "protocol_reply", description: "Reply to a message (correlates via request_id).", input_schema: { type: "object", properties: { replyTo: { type: "string" }, action: { type: "string" }, payload: { type: "object" } }, required: ["replyTo", "action"] } },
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

export function runProtocolSend(protocol: string, to: string, action: string, payload: Record<string, unknown> = {}): string {
  const msg = protocolHandler.createMessage(protocol as import("./protocol.js").ProtocolType, "lead", to, action, payload);
  messageLog.push(msg);
  return `Sent: ${protocolHandler.formatMessage(msg)}`;
}

export function runProtocolLog(): string {
  if (messageLog.length === 0) return "No messages.";
  return messageLog.map(m => protocolHandler.formatMessage(m)).join("\n");
}

export function runProtocolReply(replyTo: string, action: string, payload: Record<string, unknown> = {}): string {
  const original = messageLog.find(m => m.requestId === replyTo);
  if (!original) return `Error: No message with requestId ${replyTo}`;

  const reply = protocolHandler.createMessage("request_response", "lead", original.from, action, payload, replyTo);
  messageLog.push(reply);
  protocolHandler.handleResponse(reply);
  return `Reply sent: ${protocolHandler.formatMessage(reply)}`;
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  protocol_send: (args) => runProtocolSend(args.protocol as string, args.to as string, args.action as string, args.payload as Record<string, unknown>),
  protocol_log: () => runProtocolLog(),
  protocol_reply: (args) => runProtocolReply(args.replyTo as string, args.action as string, args.payload as Record<string, unknown>),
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
