import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

export type TaskStatus = "open" | "claimed" | "completed";

export interface BoardTask {
  id: string;
  description: string;
  status: TaskStatus;
  owner?: string;
  createdAt: number;
  claimedAt?: number;
  completedAt?: number;
  timeoutSeconds: number;
}

export class TaskBoard {
  private boardDir: string;

  constructor(boardDir?: string) {
    this.boardDir = boardDir || join(process.cwd(), ".board");
    if (!existsSync(this.boardDir)) {
      mkdirSync(this.boardDir, { recursive: true });
    }
  }

  private taskPath(id: string): string {
    return join(this.boardDir, `${id}.json`);
  }

  post(description: string, timeoutSeconds = 300): BoardTask {
    const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const task: BoardTask = {
      id,
      description,
      status: "open",
      createdAt: Date.now(),
      timeoutSeconds,
    };
    this.save(task);
    return task;
  }

  save(task: BoardTask): void {
    writeFileSync(this.taskPath(task.id), JSON.stringify(task, null, 2));
  }

  get(id: string): BoardTask | undefined {
    const path = this.taskPath(id);
    if (!existsSync(path)) return undefined;
    return JSON.parse(readFileSync(path, "utf8")) as BoardTask;
  }

  getOpen(): BoardTask[] {
    return this.getAll().filter((t) => t.status === "open");
  }

  getAll(): BoardTask[] {
    const files = readdirSync(this.boardDir).filter((f) => f.endsWith(".json"));
    return files.map((f) => JSON.parse(readFileSync(join(this.boardDir, f), "utf8")) as BoardTask);
  }

  claim(id: string, agentName: string): boolean {
    const task = this.get(id);
    if (!task || task.status !== "open") return false;

    task.status = "claimed";
    task.owner = agentName;
    task.claimedAt = Date.now();
    this.save(task);
    return true;
  }

  complete(id: string, agentName: string): boolean {
    const task = this.get(id);
    if (!task || task.status !== "claimed" || task.owner !== agentName) return false;

    task.status = "completed";
    task.completedAt = Date.now();
    this.save(task);
    return true;
  }

  isTimedOut(task: BoardTask): boolean {
    if (task.status !== "claimed" || !task.claimedAt) return false;
    return Date.now() - task.claimedAt > task.timeoutSeconds * 1000;
  }

  reclaimTimedOut(): BoardTask[] {
    const timedOut = this.getAll().filter((t) => t.status === "claimed" && this.isTimedOut(t));
    for (const task of timedOut) {
      task.status = "open";
      task.owner = undefined;
      task.claimedAt = undefined;
      this.save(task);
    }
    return timedOut;
  }

  formatBoard(): string {
    const tasks = this.getAll().sort((a, b) => a.createdAt - b.createdAt);
    if (tasks.length === 0) return "Board is empty.";

    return tasks
      .map((t) => {
        const icon = t.status === "completed" ? "✓" : t.status === "claimed" ? "◐" : "○";
        const owner = t.owner ? ` @${t.owner}` : "";
        const timeout = t.status === "claimed" && this.isTimedOut(t) ? " [TIMEOUT]" : "";
        return `${icon} [${t.id}] ${t.description}${owner}${timeout}`;
      })
      .join("\n");
  }
}
