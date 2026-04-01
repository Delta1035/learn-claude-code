# s02-tool-dispatch

工具规划与协调：通过工具分发映射（dispatch map）管理多个工具，每个工具一个处理器。

```
+--------+      +-------+      +------------------+
|  User  | ---> |  LLM  | ---> | Tool Dispatch    |
| prompt |      |       |      | {                |
+--------+      +---+---+      |   bash: run_bash |
    ^               |          |   read: run_read |
    |               |          |   write: run_wr  |
    +---------------+          |   edit: run_edit |
        tool_result            | }                |
                               +------------------+
```

## 核心洞察

**加一个工具，只加一个 handler** —— 循环不用动，新工具注册进 dispatch map 就行。

## 项目结构

```
s02-tool-dispatch/
├── src/
│   ├── agent.ts      # 核心逻辑：工具分发映射 + 路径沙箱
│   └── index.ts      # 交互式命令行入口
├── tests/
│   └── agent.test.ts # vitest 测试
├── package.json
└── tsconfig.json
```

## 安装

```bash
pnpm install
```

## 配置

在项目根目录创建 `.env` 文件：

```env
ANTHROPIC_API_KEY=sk-ant-...
MODEL_ID=claude-sonnet-4-6
```

## 运行

```bash
pnpm start
```

## 新增工具

```typescript
// 1. 添加工具定义到 TOOLS 数组
// 2. 添加处理函数
// 3. 注册到 TOOL_HANDLERS

export const TOOL_HANDLERS = {
  bash: (args) => runBash(args.command as string),
  read_file: (args) => runRead(args.path as string),
  // 新增工具...
};
```

## API

### `safePath(p: string): string`

路径沙箱，防止访问工作区外的文件。

### `TOOL_HANDLERS`

工具分发映射：`{tool_name: handler_function}`

### 工具列表

| 工具 | 功能 |
|------|------|
| `bash` | 执行 shell 命令 |
| `read_file` | 读取文件内容 |
| `write_file` | 写入文件 |
| `edit_file` | 文本替换编辑 |
