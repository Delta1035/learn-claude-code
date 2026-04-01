import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, unlinkSync } from "fs";
import { join } from "path";

export interface Message {
  id: string;
  from: string;
  to: string;
  content: string;
  timestamp: number;
  read: boolean;
}

export class Mailbox {
  private mailboxDir: string;
  private agentName: string;

  constructor(agentName: string, mailboxDir?: string) {
    this.agentName = agentName;
    this.mailboxDir = mailboxDir || join(process.cwd(), ".mailboxes", agentName);
    if (!existsSync(this.mailboxDir)) {
      mkdirSync(this.mailboxDir, { recursive: true });
    }
  }

  receive(message: Message): void {
    const path = join(this.mailboxDir, `${message.id}.json`);
    writeFileSync(path, JSON.stringify(message, null, 2));
  }

  getUnread(): Message[] {
    const files = readdirSync(this.mailboxDir).filter((f) => f.endsWith(".json"));
    const messages: Message[] = [];
    for (const file of files) {
      const msg = JSON.parse(readFileSync(join(this.mailboxDir, file), "utf8")) as Message;
      if (!msg.read) messages.push(msg);
    }
    return messages.sort((a, b) => a.timestamp - b.timestamp);
  }

  markRead(id: string): void {
    const path = join(this.mailboxDir, `${id}.json`);
    if (existsSync(path)) {
      const msg = JSON.parse(readFileSync(path, "utf8")) as Message;
      msg.read = true;
      writeFileSync(path, JSON.stringify(msg, null, 2));
    }
  }

  getAll(): Message[] {
    const files = readdirSync(this.mailboxDir).filter((f) => f.endsWith(".json"));
    return files
      .map((f) => JSON.parse(readFileSync(join(this.mailboxDir, f), "utf8")) as Message)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  clear(): void {
    const files = readdirSync(this.mailboxDir).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      unlinkSync(join(this.mailboxDir, file));
    }
  }
}

export class MailboxSystem {
  private mailboxes: Map<string, Mailbox> = new Map();
  private mailboxesDir: string;

  constructor(mailboxesDir?: string) {
    this.mailboxesDir = mailboxesDir || join(process.cwd(), ".mailboxes");
    if (!existsSync(this.mailboxesDir)) {
      mkdirSync(this.mailboxesDir, { recursive: true });
    }
  }

  getMailbox(agentName: string): Mailbox {
    if (!this.mailboxes.has(agentName)) {
      this.mailboxes.set(agentName, new Mailbox(agentName, join(this.mailboxesDir, agentName)));
    }
    return this.mailboxes.get(agentName)!;
  }

  send(from: string, to: string, content: string): string {
    const mailbox = this.getMailbox(to);
    const message: Message = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      from,
      to,
      content,
      timestamp: Date.now(),
      read: false,
    };
    mailbox.receive(message);
    return message.id;
  }

  listAgents(): string[] {
    return readdirSync(this.mailboxesDir).filter((f) =>
      existsSync(join(this.mailboxesDir, f))
    );
  }
}
