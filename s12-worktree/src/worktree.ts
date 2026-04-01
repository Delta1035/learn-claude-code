import { spawnSync, spawn } from "child_process";
import { existsSync, mkdirSync, rmdirSync } from "fs";
import { join, resolve } from "path";

export type WorktreeStatus = "creating" | "ready" | "active" | "cleaning" | "removed";

export interface Worktree {
  id: string;
  taskId: string;
  path: string;
  status: WorktreeStatus;
  createdAt: number;
  branchName: string;
  basePath: string;
}

export class WorktreeManager {
  private worktrees: Map<string, Worktree> = new Map();
  private baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir || join(process.cwd(), ".worktrees");
    if (!existsSync(this.baseDir)) {
      mkdirSync(this.baseDir, { recursive: true });
    }
  }

  create(taskId: string): Worktree {
    const id = `wt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const branchName = `worktree/${taskId}`;
    const path = join(this.baseDir, id);

    const worktree: Worktree = {
      id,
      taskId,
      path,
      status: "creating",
      createdAt: Date.now(),
      branchName,
      basePath: process.cwd(),
    };

    // Create git worktree
    const result = spawnSync(
      "git",
      ["worktree", "add", "-b", branchName, path],
      { encoding: "utf8" }
    );

    if (result.status !== 0) {
      // Branch might exist, try without -b
      const result2 = spawnSync(
        "git",
        ["worktree", "add", path, branchName],
        { encoding: "utf8" }
      );
      if (result2.status !== 0) {
        throw new Error(`Failed to create worktree: ${result.stderr}${result2.stderr}`);
      }
    }

    worktree.status = "ready";
    this.worktrees.set(id, worktree);
    return worktree;
  }

  get(id: string): Worktree | undefined {
    return this.worktrees.get(id);
  }

  getByTaskId(taskId: string): Worktree | undefined {
    return Array.from(this.worktrees.values()).find((wt) => wt.taskId === taskId);
  }

  activate(id: string): boolean {
    const wt = this.worktrees.get(id);
    if (!wt || wt.status !== "ready") return false;
    wt.status = "active";
    return true;
  }

  async runInWorktree(
    id: string,
    command: string,
    onOutput?: (data: string) => void
  ): Promise<{ code: number | null; output: string }> {
    const wt = this.worktrees.get(id);
    if (!wt) throw new Error(`Worktree ${id} not found`);

    return new Promise((resolve) => {
      const proc = spawn(command, { shell: true, cwd: wt.path });
      let output = "";

      proc.stdout?.on("data", (data) => {
        const str = data.toString();
        output += str;
        onOutput?.(str);
      });

      proc.stderr?.on("data", (data) => {
        const str = data.toString();
        output += str;
        onOutput?.(str);
      });

      proc.on("close", (code) => {
        resolve({ code, output });
      });
    });
  }

  remove(id: string): boolean {
    const wt = this.worktrees.get(id);
    if (!wt) return false;

    wt.status = "cleaning";

    // Remove git worktree
    spawnSync("git", ["worktree", "remove", "--force", wt.path], { encoding: "utf8" });

    // Clean up directory if still exists
    if (existsSync(wt.path)) {
      try {
        rmdirSync(wt.path);
      } catch {
        // Directory might not be empty, ignore
      }
    }

    wt.status = "removed";
    this.worktrees.delete(id);
    return true;
  }

  list(): Worktree[] {
    return Array.from(this.worktrees.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  formatList(): string {
    const list = this.list();
    if (list.length === 0) return "No worktrees.";
    return list
      .map(
        (wt) =>
          `${wt.status === "active" ? "▶" : wt.status === "ready" ? "○" : "•"} [${wt.id}] ${wt.taskId} (${wt.branchName})`
      )
      .join("\n");
  }
}
