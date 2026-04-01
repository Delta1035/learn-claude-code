# s06-compact

上下文压缩 - 三层压缩策略，支持无限长度会话。

## 核心洞察

**Context will fill up; three-layer compression strategy enables infinite sessions.**

```
+--------+      +------------------+
| Context| ---> | 1. Micro-compact |
|  Full  |      | 2. Auto-compact  |
+--------+      | 3. Archival      |
                +------------------+
```

## 三层压缩

| 层级 | 名称 | 触发条件 | 行为 |
|------|------|----------|------|
| 1 | Micro-compact | 每条消息 | 去除多余空白，截断过长内容 |
| 2 | Auto-compact | 达到阈值 (80%) | 自动触发压缩 |
| 3 | Archival | 大量历史 | 总结旧消息，保留最近 N 轮 |

## 项目结构

```
s06-compact/
├── src/
│   ├── compact.ts    # CompactManager: 三层压缩
│   ├── agent.ts      # Agent with compression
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

## 新增工具

| 工具 | 功能 |
|------|------|
| `compact_status` | 查看当前上下文大小和压缩状态 |

## 工作原理

1. 每条消息经过 micro-compact 清理
2. 当 token 数超过阈值 (默认 80% max)，触发 archival
3. Archival 保留：首条消息 + 总结 + 最近 N 轮对话
4. 释放的 token 让会话继续
