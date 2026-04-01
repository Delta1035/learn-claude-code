# s11-autonomous

自主 Agents - 扫描任务板，认领任务，基于超时的自我治理。

## 核心洞察

**Teammates scan the board and claim tasks themselves; no need for the lead to assign each one.**

## 工作流程

```
Agent A          Task Board          Agent B
  |                  |                  |
  |--- board_scan --->|                  |
  |                  |                  |
  |--- board_claim -->|                  |
  |                  |-- lock task ---->|
  |                  |                  |
  |--- work on task -------------------->|
  |                  |                  |
  |--- board_complete ->|                |
  |                  |-- unlock -------->|
```

## 自我治理

- 任务有超时时间（默认 5 分钟）
- 超时被认领的任务自动释放回板上
- 其他 Agent 可以 reclaim 超时任务

## 新增工具

| 工具 | 功能 |
|------|------|
| `board_scan` | 扫描任务板 |
| `board_post` | 发布任务 |
| `board_claim` | 认领任务 |
| `board_complete` | 完成任务 |
| `board_reclaim` | 回收超时任务 |
