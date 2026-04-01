# s10-protocol

团队协议 - 共享通信规则，request_id 关联两种协议。

## 核心洞察

**One request-response pattern drives all team negotiation.**

## 协议类型

| 协议 | 用途 |
|------|------|
| `request_response` | 标准请求，期待回复 |
| `broadcast` | 广播，不期待回复 |
| `delegate` | 委派任务，期待进度更新 |

## request_id 关联

所有消息通过 request_id 关联：
- 原始消息: `requestId: "req_123"`
- 回复消息: `requestId: "req_123", replyTo: "req_123"`

## 新增工具

| 工具 | 功能 |
|------|------|
| `protocol_send` | 发送协议消息 |
| `protocol_log` | 查看消息日志 |
| `protocol_reply` | 回复消息（通过 request_id 关联） |
