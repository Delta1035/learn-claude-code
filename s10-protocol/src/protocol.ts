// Team Protocols - Shared Communication Rules
// request_id correlation for two protocols

export type ProtocolType = "request_response" | "broadcast" | "delegate";

export interface ProtocolMessage {
  id: string;
  requestId: string;
  protocol: ProtocolType;
  from: string;
  to: string;
  action: string;
  payload: Record<string, unknown>;
  timestamp: number;
  replyTo?: string;
}

export class ProtocolHandler {
  private pendingRequests: Map<string, { resolve: (value: ProtocolMessage) => void; reject: (reason: Error) => void }> = new Map();

  createMessage(
    protocol: ProtocolType,
    from: string,
    to: string,
    action: string,
    payload: Record<string, unknown>,
    replyTo?: string
  ): ProtocolMessage {
    return {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      requestId: replyTo || `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      protocol,
      from,
      to,
      action,
      payload,
      timestamp: Date.now(),
      replyTo,
    };
  }

  async sendAndWait(
    sendFn: (msg: ProtocolMessage) => void,
    from: string,
    to: string,
    action: string,
    payload: Record<string, unknown>,
    timeoutMs = 30000
  ): Promise<ProtocolMessage> {
    const msg = this.createMessage("request_response", from, to, action, payload);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(msg.requestId);
        reject(new Error(`Request timeout: ${msg.requestId}`));
      }, timeoutMs);

      this.pendingRequests.set(msg.requestId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (reason) => {
          clearTimeout(timer);
          reject(reason);
        },
      });

      sendFn(msg);
    });
  }

  handleResponse(msg: ProtocolMessage): boolean {
    if (!msg.replyTo) return false;
    const pending = this.pendingRequests.get(msg.replyTo);
    if (pending) {
      pending.resolve(msg);
      this.pendingRequests.delete(msg.replyTo);
      return true;
    }
    return false;
  }

  formatMessage(msg: ProtocolMessage): string {
    return `[${msg.protocol}] ${msg.from} -> ${msg.to}: ${msg.action} (req: ${msg.requestId})`;
  }
}
