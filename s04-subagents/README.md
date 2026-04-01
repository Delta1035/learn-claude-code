# s04-subagents

子 Agents - 每个子任务独立上下文，保持主对话干净。

## 核心洞察

**Subagents use independent messages[], keeping the main conversation clean.**

```
+--------+      +-------+      +------------------+
|  User  | ---> | Agent | ---> | spawn_subagent() |
| prompt |      |       |      | + isolated msgs  |
+--------+      +---+---+      +------------------+
                     ^                |
                     +----------------+
                    Clean result
```

## 项目结构

```
s04-subagents/
├── src/
│   ├── subagent.ts   # spawnSubagent: 独立上下文执行
│   ├── agent.ts      # Main agent with spawn_subagent tool
│   └── index.ts      # CLI entry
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

## 工作原理

1. 主 Agent 遇到复杂任务
2. 调用 `spawn_subagent(task, systemPrompt?)`
3. 子 Agent 获得独立的 `messages[]` 上下文
4. 子 Agent 完成并返回结果
5. 主 Agent 获得简洁的结果，无需处理中间工具调用

## 新增工具

| 工具 | 功能 |
|------|------|
| `spawn_subagent` | 生成子代理处理子任务 |
