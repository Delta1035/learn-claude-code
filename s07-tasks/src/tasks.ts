import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "fs";
import { join } from "path";

export type TaskStatus = "pending" | "in_progress" | "completed" | "failed";

export interface Task {
  id: string;
  description: string;
  status: TaskStatus;
  dependencies: string[];
  result?: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
}

export class TaskManager {
  private tasksDir: string;

  constructor(tasksDir?: string) {
    this.tasksDir = tasksDir || join(process.cwd(), ".tasks");
    if (!existsSync(this.tasksDir)) {
      mkdirSync(this.tasksDir, { recursive: true });
    }
  }

  private taskPath(id: string): string {
    return join(this.tasksDir, `${id}.json`);
  }

  create(description: string, dependencies: string[] = []): Task {
    const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const task: Task = {
      id,
      description,
      status: "pending",
      dependencies,
      createdAt: Date.now(),
    };
    this.save(task);
    return task;
  }

  save(task: Task): void {
    writeFileSync(this.taskPath(task.id), JSON.stringify(task, null, 2));
  }

  get(id: string): Task | undefined {
    const path = this.taskPath(id);
    if (!existsSync(path)) return undefined;
    return JSON.parse(readFileSync(path, "utf8")) as Task;
  }

  getAll(): Task[] {
    const files = readdirSync(this.tasksDir).filter((f) => f.endsWith(".json"));
    return files.map((f) => JSON.parse(readFileSync(join(this.tasksDir, f), "utf8")) as Task);
  }

  getReady(): Task[] {
    return this.getAll().filter((t) => {
      if (t.status !== "pending") return false;
      // All dependencies must be completed
      return t.dependencies.every((depId) => this.get(depId)?.status === "completed");
    });
  }

  start(id: string): boolean {
    const task = this.get(id);
    if (!task || task.status !== "pending") return false;
    task.status = "in_progress";
    task.startedAt = Date.now();
    this.save(task);
    return true;
  }

  complete(id: string, result?: string): boolean {
    const task = this.get(id);
    if (!task || task.status !== "in_progress") return false;
    task.status = "completed";
    task.result = result;
    task.completedAt = Date.now();
    this.save(task);
    return true;
  }

  fail(id: string, error: string): boolean {
    const task = this.get(id);
    if (!task) return false;
    task.status = "failed";
    task.result = error;
    task.completedAt = Date.now();
    this.save(task);
    return true;
  }

  delete(id: string): void {
    const path = this.taskPath(id);
    if (existsSync(path)) {
      unlinkSync(path);
    }
  }

  formatList(): string {
    const tasks = this.getAll().sort((a, b) => a.createdAt - b.createdAt);
    if (tasks.length === 0) return "No tasks.";

    const lines = tasks.map((t) => {
      const icon = t.status === "completed" ? "✓" : t.status === "failed" ? "✗" : t.status === "in_progress" ? "▶" : "○";
      const deps = t.dependencies.length > 0 ? ` [deps: ${t.dependencies.join(", ")}]` : "";
      return `${icon} [${t.id}] ${t.description}${deps}`;
    });
    return lines.join("\n");
  }

  getDependencyGraph(): string {
    const tasks = this.getAll();
    const lines: string[] = ["digraph Tasks {"];
    for (const t of tasks) {
      const color = t.status === "completed" ? "green" : t.status === "in_progress" ? "blue" : "gray";
      lines.push(`  "${t.id}" [label="${t.description.slice(0, 20)}", color=${color}];`);
      for (const dep of t.dependencies) {
        lines.push(`  "${dep}" -> "${t.id}";`);
      }
    }
    lines.push("}");
    return lines.join("\n");
  }
}
