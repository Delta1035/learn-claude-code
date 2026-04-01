# s12-worktree

Worktree + 任务隔离 - 每个任务在自己的目录中工作，通过 ID 绑定。

## 核心洞察

**Each works in its own directory; tasks manage goals, worktrees manage directories, bound by ID.**

## 架构

```
Task                    Worktree
 |                         |
 |-- task_create() --------|--> worktree_create(taskId)
 |    goal: "fix bug"      |     path: .worktrees/wt_123
 |                         |     branch: worktree/task_456
 |-- work in wt ---------->|
 |                         |
 |-- task_complete() ------|--> worktree_remove(wtId)
```

## Git Worktree

利用 git worktree 为每个任务创建独立的工作目录：

```bash
git worktree add -b worktree/task-123 .worktrees/wt_abc123
git worktree remove .worktrees/wt_abc123
```

## 新增工具

| 工具 | 功能 |
|------|------|
| `worktree_create` | 为任务创建工作树 |
| `worktree_list` | 列出工作树 |
| `worktree_bash` | 在工作树中运行命令 |
| `worktree_remove` | 移除工作树 |
