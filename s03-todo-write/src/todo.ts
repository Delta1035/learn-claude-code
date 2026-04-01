export interface TodoItem {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  createdAt: number;
}

export class TodoManager {
  private todos: Map<string, TodoItem> = new Map();
  private lastNagTime: number = 0;
  private readonly NAG_INTERVAL_MS = 30000; // 30 seconds

  add(content: string): string {
    const id = `todo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.todos.set(id, {
      id,
      content,
      status: "pending",
      createdAt: Date.now(),
    });
    return id;
  }

  start(id: string): boolean {
    const todo = this.todos.get(id);
    if (todo && todo.status === "pending") {
      todo.status = "in_progress";
      return true;
    }
    return false;
  }

  complete(id: string): boolean {
    const todo = this.todos.get(id);
    if (todo && todo.status === "in_progress") {
      todo.status = "completed";
      return true;
    }
    return false;
  }

  getPending(): TodoItem[] {
    return Array.from(this.todos.values())
      .filter((t) => t.status === "pending")
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  getInProgress(): TodoItem[] {
    return Array.from(this.todos.values())
      .filter((t) => t.status === "in_progress")
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  getAll(): TodoItem[] {
    return Array.from(this.todos.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  formatList(): string {
    const all = this.getAll();
    if (all.length === 0) return "No todos yet.";

    const lines = all.map((t) => {
      const icon = t.status === "completed" ? "✓" : t.status === "in_progress" ? "▶" : "○";
      return `${icon} [${t.id}] ${t.content}`;
    });
    return lines.join("\n");
  }

  shouldNag(): boolean {
    const now = Date.now();
    if (now - this.lastNagTime > this.NAG_INTERVAL_MS) {
      const pending = this.getPending();
      const inProgress = this.getInProgress();
      if (pending.length > 0 || inProgress.length > 0) {
        this.lastNagTime = now;
        return true;
      }
    }
    return false;
  }

  getNagMessage(): string {
    const pending = this.getPending();
    const inProgress = this.getInProgress();

    if (pending.length > 0) {
      return `⏰ Reminder: You have ${pending.length} pending task(s). Consider starting: "${pending[0].content}"`;
    }
    if (inProgress.length > 0) {
      return `⏰ Reminder: Task in progress: "${inProgress[0].content}"`;
    }
    return "";
  }

  clear(): void {
    this.todos.clear();
    this.lastNagTime = 0;
  }
}
