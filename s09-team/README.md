# s09-team

Agent 团队 - 队友 + 邮箱，通过异步邮箱委派给持久队友。

## 核心洞察

**When one agent can't finish, delegate to persistent teammates via async mailboxes.**

## 项目结构

```
s09-team/
├── src/
│   ├── mailbox.ts    # MailboxSystem: 异步消息系统
│   ├── teammate.ts   # TeammateManager: 队友管理
│   ├── agent.ts      # Lead agent with team tools
│   └── index.ts      # CLI entry
├── .mailboxes/       # 消息存储
│   ├── lead/
│   ├── coder/
│   └── reviewer/
├── package.json
└── tsconfig.json
```

## 新增工具

| 工具 | 功能 |
|------|------|
| `teammate_add` | 添加队友 |
| `teammate_list` | 列出队友 |
| `teammate_msg` | 发送消息 |
| `teammate_check` | 检查回复 |
| `team_process` | 处理所有队友消息 |
