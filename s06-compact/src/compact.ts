import Anthropic from "@anthropic-ai/sdk";

export interface CompactResult {
  compressed: Anthropic.MessageParam[];
  summary: string;
  tokensSaved: number;
}

export class CompactManager {
  private maxTokens: number;
  private threshold: number;

  constructor(maxTokens = 80000, threshold = 0.8) {
    this.maxTokens = maxTokens;
    this.threshold = threshold;
  }

  // Layer 1: Micro-compact - compress individual message content
  microCompact(content: string): string {
    // Remove extra whitespace
    let compressed = content.replace(/\s+/g, " ").trim();
    // Truncate if too long
    if (compressed.length > 10000) {
      compressed = compressed.slice(0, 10000) + "\n... [truncated]";
    }
    return compressed;
  }

  // Layer 2: Auto-compact - detect and compress when threshold reached
  shouldCompact(messages: Anthropic.MessageParam[]): boolean {
    const totalChars = this.estimateTokens(messages);
    return totalChars > this.maxTokens * this.threshold;
  }

  estimateTokens(messages: Anthropic.MessageParam[]): number {
    // Rough estimation: 4 chars ≈ 1 token
    let chars = 0;
    for (const msg of messages) {
      if (typeof msg.content === "string") {
        chars += msg.content.length;
      } else if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === "text") {
            chars += (block as Anthropic.TextBlock).text.length;
          } else if (block.type === "tool_result") {
            const content = (block as Anthropic.ToolResultBlockParam).content;
            if (typeof content === "string") {
              chars += content.length;
            } else if (Array.isArray(content)) {
              for (const c of content) {
                if (c.type === "text") {
                  chars += c.text.length;
                }
              }
            }
          }
        }
      }
    }
    return Math.floor(chars / 4);
  }

  // Layer 3: Archival - summarize old messages into memory
  async archivalCompact(
    messages: Anthropic.MessageParam[],
    summarizer: (msgs: Anthropic.MessageParam[]) => Promise<string>
  ): Promise<CompactResult> {
    // Keep first user message and last N exchanges
    const keepFirst = 1;
    const keepLast = 6; // 3 exchanges = 6 messages

    if (messages.length <= keepFirst + keepLast) {
      return { compressed: messages, summary: "", tokensSaved: 0 };
    }

    const toArchive = messages.slice(keepFirst, messages.length - keepLast);
    const summary = await summarizer(toArchive);

    const compressed: Anthropic.MessageParam[] = [
      messages[0],
      {
        role: "assistant",
        content: `[Previous conversation summarized]: ${summary}`,
      },
      ...messages.slice(messages.length - keepLast),
    ];

    const tokensBefore = this.estimateTokens(messages);
    const tokensAfter = this.estimateTokens(compressed);

    return {
      compressed,
      summary,
      tokensSaved: tokensBefore - tokensAfter,
    };
  }

  // Auto apply compression if needed
  async autoCompact(
    messages: Anthropic.MessageParam[],
    summarizer: (msgs: Anthropic.MessageParam[]) => Promise<string>
  ): Promise<Anthropic.MessageParam[]> {
    if (!this.shouldCompact(messages)) {
      return messages;
    }

    console.log("[Compact] Context threshold reached, compressing...");
    const result = await this.archivalCompact(messages, summarizer);
    console.log(`[Compact] Saved ${result.tokensSaved} tokens`);
    return result.compressed;
  }
}
