# s03-todo-write

TodoWrite - 先计划再行动。无计划的 Agent 会漂移，先列步骤，再执行。

## 核心洞察

**An agent without a plan drifts; list the steps first, then execute.**

```
+--------+      +-------+      +------------------+
|  User  | ---> |  LLM  | ---> |  TodoManager     |
| prompt |      |       |      |  + Task Queue    |
+--------+      +---+---+      +------------------+
                     ^                |
                     +----------------+
                    Nag reminder
```

## 项目结构

```
s03-todo-write/
├── src/
│   ├── todo.ts       # TodoManager: 任务管理
│   ├── agent.ts      # Agent loop with todo tools
│   └── index.ts      # CLI entry
├── tests/
│   └── todo.test.ts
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

## 新增工具

| 工具 | 功能 |
|------|------|
| `todo_write` | 批量创建 todos |
| `todo_list` | 查看所有 todos |
| `todo_start` | 标记 todo 为进行中 |
| `todo_complete` | 标记 todo 为已完成 |

## Nag 提醒

如果 30 秒内有未完成的 todo，系统会自动提醒 Agent。
