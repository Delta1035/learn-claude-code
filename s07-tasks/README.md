# s07-tasks

任务系统 - 基于文件的任务图，支持排序、并行和依赖关系。

## 核心洞察

**A file-based task graph with ordering, parallelism, and dependencies -- the coordination backbone for multi-agent work.**

```
+--------+      +------------------+
|  Tasks | ---> |  Dependency      |
|  Graph |      |  Graph (DAG)     |
+--------+      +------------------+
       |
       v
+--------+      +--------+
| Task 1 | ---> | Task 2 |
| done   |      | ready  |
+--------+      +--------+
```

## 项目结构

```
s07-tasks/
├── src/
│   ├── tasks.ts      # TaskManager: 基于文件的任务图
│   ├── agent.ts      # Agent with task tools
│   └── index.ts      # CLI entry
├── .tasks/           # Task files (JSON)
│   └── task_xxx.json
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
| `task_create` | 创建任务，可选依赖 |
| `task_list` | 列出所有任务 |
| `task_start` | 开始任务（检查依赖） |
| `task_complete` | 完成任务 |
| `task_graph` | 输出 DOT 格式依赖图 |

## 依赖管理

```typescript
// Task B depends on Task A
const taskA = taskManager.create("Setup database");
const taskB = taskManager.create("Run migrations", [taskA.id]);
// Task B cannot start until Task A is completed
```

## 文件存储

每个任务存储为 JSON 文件：

```json
{
  "id": "task_1234567890_abc12",
  "description": "Setup database",
  "status": "completed",
  "dependencies": [],
  "result": "Database created",
  "createdAt": 1234567890,
  "startedAt": 1234567900,
  "completedAt": 1234567950
}
```
