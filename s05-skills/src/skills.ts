import { readFileSync, readdirSync, existsSync } from "fs";
import { join, resolve } from "path";

export interface Skill {
  name: string;
  description: string;
  content: string;
}

export class SkillLoader {
  private skills: Map<string, Skill> = new Map();
  private skillsDir: string;

  constructor(skillsDir?: string) {
    this.skillsDir = skillsDir || join(process.cwd(), "src", "skills");
    this.loadAll();
  }

  private loadAll(): void {
    if (!existsSync(this.skillsDir)) {
      return;
    }

    const files = readdirSync(this.skillsDir).filter((f) => f.endsWith(".md"));

    for (const file of files) {
      const name = file.replace(".md", "");
      const content = readFileSync(join(this.skillsDir, file), "utf8");

      // Parse description from first line or use default
      const lines = content.split("\n");
      const description = lines[0].startsWith("#")
        ? lines[0].replace("#", "").trim()
        : `${name} skill`;

      this.skills.set(name, {
        name,
        description,
        content,
      });
    }
  }

  get(name: string): Skill | undefined {
    return this.skills.get(name);
  }

  list(): string[] {
    return Array.from(this.skills.keys());
  }

  listWithDescription(): { name: string; description: string }[] {
    return Array.from(this.skills.values()).map((s) => ({
      name: s.name,
      description: s.description,
    }));
  }

  inject(name: string): string {
    const skill = this.skills.get(name);
    if (!skill) {
      return `Error: Skill '${name}' not found. Available: ${this.list().join(", ")}`;
    }
    return `--- Skill: ${skill.name} ---\n${skill.content}\n--- End of ${skill.name} ---`;
  }
}
