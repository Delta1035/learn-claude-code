import Anthropic from "@anthropic-ai/sdk";
import { Mailbox } from "./mailbox.js";

export interface TeammateConfig {
  name: string;
  role: string;
  systemPrompt?: string;
  model?: string;
}

export class Teammate {
  name: string;
  role: string;
  systemPrompt: string;
  model: string;
  mailbox: Mailbox;
  client: Anthropic;

  constructor(config: TeammateConfig, mailbox: Mailbox, client: Anthropic) {
    this.name = config.name;
    this.role = config.role;
    this.model = config.model || "claude-sonnet-4-6";
    this.mailbox = mailbox;
    this.client = client;
    this.systemPrompt =
      config.systemPrompt || `You are ${config.name}, a ${config.role}. Help the team accomplish tasks.`;
  }

  async processMessages(): Promise<void> {
    const unread = this.mailbox.getUnread();
    for (const msg of unread) {
      console.log(`[${this.name}] Processing message from ${msg.from}`);

      const response = await this.client.messages.create({
        model: this.model,
        system: this.systemPrompt,
        messages: [{ role: "user", content: msg.content }],
        max_tokens: 2000,
      });

      const text = response.content
        .filter((c) => c.type === "text")
        .map((c) => (c as Anthropic.TextBlock).text)
        .join("\n");

      // Reply to sender
      this.mailbox.receive({
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        from: this.name,
        to: msg.from,
        content: `Re: ${msg.content.slice(0, 50)}...\n\n${text}`,
        timestamp: Date.now(),
        read: false,
      });

      this.mailbox.markRead(msg.id);
    }
  }
}

export class TeammateManager {
  private teammates: Map<string, Teammate> = new Map();
  private client: Anthropic;
  private mailboxSystem: import("./mailbox.js").MailboxSystem;

  constructor(
    client: Anthropic,
    mailboxSystem: import("./mailbox.js").MailboxSystem
  ) {
    this.client = client;
    this.mailboxSystem = mailboxSystem;
  }

  add(config: TeammateConfig): Teammate {
    const mailbox = this.mailboxSystem.getMailbox(config.name);
    const teammate = new Teammate(config, mailbox, this.client);
    this.teammates.set(config.name, teammate);
    return teammate;
  }

  get(name: string): Teammate | undefined {
    return this.teammates.get(name);
  }

  list(): string[] {
    return Array.from(this.teammates.keys());
  }

  async processAll(): Promise<void> {
    for (const teammate of this.teammates.values()) {
      await teammate.processMessages();
    }
  }
}
