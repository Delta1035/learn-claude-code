import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { resolve, relative } from "path";
import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";
import { CompactManager } from "./compact.js";

if (process.env.ANTHROPIC_BASE_URL) {
  delete process.env.ANTHROPIC_AUTH_TOKEN;
}

export const client = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL,
});

export const MODEL = process.env.MODEL_ID as string;
export const WORKDIR = process.cwd();

// Global compact manager
export const compactManager = new CompactManager();

export const SYSTEM = `You are a coding agent at ${WORKDIR}.
Context compression is active. Long conversations may be summarized.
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
    name: "compact_status",
    description: "Show current context size and compression status.",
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

export function runCompactStatus(messages: Anthropic.MessageParam[]): string {
  const tokens = compactManager.estimateTokens(messages);
  const threshold = compactManager["threshold"] * compactManager["maxTokens"];
  const maxTokens = compactManager["maxTokens"];
  const percent = Math.round((tokens / maxTokens) * 100);
  return `Context: ${tokens.toLocaleString()} / ${maxTokens.toLocaleString()} tokens (${percent}%)\nThreshold: ${threshold.toLocaleString()} tokens\nStatus: ${tokens > threshold ? "⚠️ Compression recommended" : "✓ OK"}`;
}

export const TOOL_HANDLERS: Record<string, (args: Record<string, unknown>, context?: unknown) => string> = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string, args.limit as number | undefined),
  write_file: (args) => runWrite(args.path as string, args.content as string),
  edit_file: (args) => runEdit(args.path as string, args.old_text as string, args.new_text as string),
  compact_status: (_, ctx) => runCompactStatus(ctx as Anthropic.MessageParam[]),
};

// Summarizer for archival compression
async function summarizeMessages(messages: Anthropic.MessageParam[]): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    system: "Summarize this conversation history concisely. Focus on: 1) What was requested, 2) What was done, 3) Current state.",
    messages: [
      {
        role: "user",
        content: `Summarize these messages:\n${JSON.stringify(messages.slice(0, 20))}`,
      },
    ],
    max_tokens: 500,
  });

  const textBlocks = response.content
    .filter((c) => c.type === "text")
    .map((c) => (c as Anthropic.TextBlock).text);
  return textBlocks.join("\n");
}

export async function agentLoop(messages: Anthropic.MessageParam[]): Promise<void> {
  // Auto-compact if needed before each turn
  const compacted = await compactManager.autoCompact(messages, summarizeMessages);
  // Replace messages with compacted version if changed
  if (compacted !== messages && compacted.length !== messages.length) {
    messages.length = 0;
    messages.push(...compacted);
  }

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
        const output = handler ? handler(args, messages) : `Error: Unknown tool ${toolName}`;
        process.stdout.write(output.slice(0, 200) + "\n");

        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: output,
        });
      }
    }

    messages.push({ role: "user", content: results });

    // Check if we need compression after this exchange
    if (compactManager.shouldCompact(messages)) {
      const result = await compactManager.archivalCompact(messages, summarizeMessages);
      messages.length = 0;
      messages.push(...result.compressed);
      console.log(`\x1b[90m[Auto-compressed: saved ${result.tokensSaved} tokens]\x1b[0m`);
    }
  }
}
