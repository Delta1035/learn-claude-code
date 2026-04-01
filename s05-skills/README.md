# s05-skills

技能 - 按需加载，通过 tool_result 注入知识，而非在系统提示中预加载。

## 核心洞察

**Inject knowledge via tool_result when needed, not upfront in the system prompt.**

```
+--------+      +-------+      +------------------+
|  User  | ---> |  LLM  | ---> | skill_inject()   |
| prompt |      |       |      | + load .md file  |
+--------+      +---+---+      +------------------+
                     ^                |
                     +----------------+
                 Knowledge via tool_result
```

## 项目结构

```
s05-skills/
├── src/
│   ├── skills/
│   │   ├── git.md        # Git 操作指南
│   │   └── typescript.md # TypeScript 最佳实践
│   ├── skills.ts         # SkillLoader: 技能加载器
│   ├── agent.ts          # Agent with skill tools
│   └── index.ts          # CLI entry
├── package.json
└── tsconfig.json
```

## 安装

```bash
pnpm install
```

## 配置

```env
ANTHROPIC_API_KEY=sk-ant-...
MODEL_ID=claude-sonnet-4-6
```

## 运行

```bash
pnpm start
```

## 两层注入模式

1. **系统提示层**: 告知 Agent 如何使用技能系统
2. **运行时注入层**: 通过 `skill_inject` 在需要时加载具体知识

## 新增技能

在 `src/skills/` 目录添加 `.md` 文件：

```markdown
# Skill Name

Knowledge content here...
```

## 新增工具

| 工具 | 功能 |
|------|------|
| `skill_list` | 列出可用技能 |
| `skill_inject` | 注入技能知识到上下文 |

## 工作流程

1. Agent 遇到需要专业知识的任务
2. 调用 `skill_list` 查看可用技能
3. 调用 `skill_inject(name)` 加载知识
4. 知识通过 `tool_result` 返回
5. Agent 使用注入的知识完成任务
