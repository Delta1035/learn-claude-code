import { spawn } from "child_process";

export type TaskStatus = "pending" | "running" | "completed" | "failed";

export interface BackgroundTask {
  id: string;
  command: string;
  status: TaskStatus;
  pid?: number;
  output: string;
  exitCode?: number;
  createdAt: number;
  completedAt?: number;
}

export class BackgroundManager {
  private tasks: Map<string, BackgroundTask> = new Map();
  private notifications: string[] = [];

  run(command: string): string {
    const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const task: BackgroundTask = {
      id,
      command,
      status: "running",
      output: "",
      createdAt: Date.now(),
    };

    const proc = spawn(command, { shell: true, detached: true });
    task.pid = proc.pid;

    proc.stdout?.on("data", (data) => {
      task.output += data.toString();
    });

    proc.stderr?.on("data", (data) => {
      task.output += data.toString();
    });

    proc.on("close", (code) => {
      task.status = code === 0 ? "completed" : "failed";
      task.exitCode = code ?? undefined;
      task.completedAt = Date.now();
      this.notifications.push(`Task ${id} ${task.status}: ${command}`);
    });

    this.tasks.set(id, task);
    return id;
  }

  get(id: string): BackgroundTask | undefined {
    return this.tasks.get(id);
  }

  getAll(): BackgroundTask[] {
    return Array.from(this.tasks.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  kill(id: string): boolean {
    const task = this.tasks.get(id);
    if (task?.pid && task.status === "running") {
      try {
        process.kill(-task.pid, "SIGTERM");
        task.status = "failed";
        task.exitCode = -1;
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  getNotifications(): string[] {
    const notifs = [...this.notifications];
    this.notifications = [];
    return notifs;
  }

  hasNotifications(): boolean {
    return this.notifications.length > 0;
  }

  formatList(): string {
    const tasks = this.getAll();
    if (tasks.length === 0) return "No background tasks.";

    return tasks
      .map((t) => {
        const icon = t.status === "completed" ? "✓" : t.status === "failed" ? "✗" : "▶";
        return `${icon} [${t.id}] ${t.command.slice(0, 40)}${t.pid ? ` (pid: ${t.pid})` : ""}`;
      })
      .join("\n");
  }
}
