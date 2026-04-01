# s08-background

后台任务 - 后台线程 + 通知队列。

## 核心洞察

**Run slow operations in the background; the agent keeps thinking ahead.**

## 项目结构

```
s08-background/
├── src/
│   ├── background.ts # BackgroundManager: 后台任务管理
│   ├── agent.ts      # Agent with bg tools
│   └── index.ts      # CLI entry
├── package.json
└── tsconfig.json
```

## 新增工具

| 工具 | 功能 |
|------|------|
| `bg_run` | 后台运行命令 |
| `bg_list` | 列出后台任务 |
| `bg_check` | 检查完成通知 |
| `bg_kill` | 终止后台任务 |
