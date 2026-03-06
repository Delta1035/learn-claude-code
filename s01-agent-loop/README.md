# s01-agent-loop

AI 编程 Agent 的核心模式：一个 while 循环，持续将工具执行结果反馈给模型，直到模型停止调用工具。

```
+----------+      +-------+      +---------+
|   User   | ---> |  LLM  | ---> |  Tool   |
|  prompt  |      |       |      | execute |
+----------+      +---+---+      +----+----+
                      ^               |
                      |   tool_result |
                      +---------------+
                      (loop continues)
```

## 项目结构

```
s01-agent-loop/
├── src/
│   ├── agent.ts      # 核心逻辑：runBash、agentLoop、TOOLS、SYSTEM
│   └── index.ts      # 交互式命令行入口
├── tests/
│   └── agent.test.ts # vitest 测试（21 个）
├── package.json
└── tsconfig.json
```

## 安装

需要 [Node.js](https://nodejs.org) >= 18 和 [pnpm](https://pnpm.io)。

```bash
pnpm install
```

## 配置

在项目根目录创建 `.env` 文件：

```env
# 使用 Anthropic 官方 API
ANTHROPIC_API_KEY=sk-ant-...
MODEL_ID=claude-sonnet-4-6

# 或使用自定义 base URL（如代理、本地服务）
ANTHROPIC_BASE_URL=https://your-proxy.example.com
MODEL_ID=claude-sonnet-4-6
```

> 当 `ANTHROPIC_BASE_URL` 存在时，`ANTHROPIC_AUTH_TOKEN` 会被自动清除，避免冲突。

## 运行

```bash
pnpm start
```

启动后进入交互式循环：

```
s01 >> list all TypeScript files in the current directory
$ find . -name "*.ts"
./src/agent.ts
./src/index.ts
./tests/agent.test.ts

Here are all the TypeScript files in the current directory: ...

s01 >> q
```

输入 `q`、`exit` 或按 `Ctrl+C` 退出。

## 测试

```bash
# 单次运行
pnpm test

# 监听模式（文件变更时自动重跑）
pnpm test:watch
```

## 构建

```bash
pnpm build
```

编译产物输出到 `dist/` 目录。

## API

### `runBash(command: string): string`

执行 shell 命令，返回 stdout + stderr 合并后的字符串。

| 情况 | 返回值 |
|---|---|
| 正常输出 | 输出内容（最多 50,000 字符） |
| 无输出 | `"(no output)"` |
| 超时（>120s） | `"Error: Timeout (120s)"` |
| 危险命令 | `"Error: Dangerous command blocked"` |

**拦截的危险命令模式：**

- `rm -rf /`
- `sudo`
- `shutdown`
- `reboot`
- `> /dev/`

### `agentLoop(messages: Anthropic.MessageParam[]): Promise<void>`

核心 Agent 循环。接收消息历史，持续调用 LLM 并执行工具，直到 `stop_reason !== "tool_use"`。

```typescript
import { agentLoop } from "./src/agent.js";
import type Anthropic from "@anthropic-ai/sdk";

const history: Anthropic.MessageParam[] = [];
history.push({ role: "user", content: "Write a hello world script" });
await agentLoop(history);
// history 现在包含完整的对话记录，包括工具调用和结果
```

### `TOOLS`

暴露给 LLM 的工具列表，当前只有一个 `bash` 工具。

### `SYSTEM`

系统提示词，包含当前工作目录，指示模型直接执行而不解释。

## 依赖

| 包 | 用途 |
|---|---|
| `@anthropic-ai/sdk` | Anthropic API 客户端 |
| `dotenv` | 加载 `.env` 环境变量 |
| `tsx` | 直接运行 TypeScript 文件 |
| `typescript` | TypeScript 编译器 |
| `vitest` | 测试框架 |
