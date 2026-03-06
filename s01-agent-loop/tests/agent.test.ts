import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { SpawnSyncReturns } from "child_process";
import type Anthropic from "@anthropic-ai/sdk";

// Mock child_process before importing agent
vi.mock("child_process", () => ({
  spawnSync: vi.fn(),
}));

// Mock Anthropic SDK
vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      messages: {
        create: vi.fn(),
      },
    })),
  };
});

// Mock dotenv
vi.mock("dotenv/config", () => ({}));

const { spawnSync: rawSpawnSync } = await import("child_process");
const spawnSync = vi.mocked(rawSpawnSync);

const { runBash, agentLoop, TOOLS, SYSTEM } = await import("../src/agent.js");

/** Builds a fully-typed SpawnSyncReturns with sensible defaults. */
function makeSpawnResult(opts: {
  stdout?: string;
  stderr?: string;
  error?: Error;
}): SpawnSyncReturns<string> {
  return {
    pid: 0,
    output: [null, opts.stdout ?? "", opts.stderr ?? ""],
    stdout: opts.stdout ?? "",
    stderr: opts.stderr ?? "",
    status: 0,
    signal: null,
    error: opts.error,
  };
}

/** Casts a partial Message literal for use in mockResolvedValue.
 *  Content blocks are intentionally loosely typed to avoid filling
 *  in SDK-required fields (e.g. TextBlock.citations) in test stubs. */
function mockMessage(partial: {
  content: unknown[];
  stop_reason: Anthropic.Message["stop_reason"];
}): Anthropic.Message {
  return partial as unknown as Anthropic.Message;
}

describe("TOOLS", () => {
  it("defines a single bash tool", () => {
    expect(TOOLS).toHaveLength(1);
    expect(TOOLS[0].name).toBe("bash");
  });

  it("bash tool requires a command property", () => {
    const schema = TOOLS[0].input_schema;
    expect(schema.required).toContain("command");
    expect((schema.properties as Record<string, { type: string }>).command.type).toBe("string");
  });
});

describe("SYSTEM prompt", () => {
  it("instructs agent to use bash", () => {
    expect(SYSTEM).toContain("bash");
  });

  it("includes current working directory", () => {
    expect(SYSTEM).toContain(process.cwd());
  });
});

describe("runBash", () => {
  beforeEach(() => {
    spawnSync.mockReset();
  });

  it("returns stdout output for a successful command", () => {
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "hello world" }));
    expect(runBash("echo hello world")).toBe("hello world");
  });

  it("appends stderr to stdout", () => {
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "out", stderr: "err" }));
    expect(runBash("some-cmd")).toBe("outerr");
  });

  it("returns '(no output)' when both stdout and stderr are empty", () => {
    spawnSync.mockReturnValue(makeSpawnResult({}));
    expect(runBash("true")).toBe("(no output)");
  });

  it("truncates output longer than 50 000 characters", () => {
    const long = "x".repeat(60_000);
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: long }));
    const result = runBash("big-output");
    expect(result.length).toBe(50_000);
  });

  it("returns timeout error when spawnSync sets ETIMEDOUT", () => {
    const err = Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
    spawnSync.mockReturnValue(makeSpawnResult({ error: err }));
    expect(runBash("slow-cmd")).toBe("Error: Timeout (120s)");
  });

  it.each([
    ["rm -rf /", "rm -rf / something"],
    ["sudo", "sudo apt install"],
    ["shutdown", "shutdown -h now"],
    ["reboot", "reboot"],
    ["> /dev/", "dd > /dev/sda"],
  ])("blocks dangerous pattern '%s'", (_pattern: string, command: string) => {
    expect(runBash(command)).toBe("Error: Dangerous command blocked");
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it("passes the command to spawnSync with shell: true", () => {
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "ok" }));
    runBash("ls -la");
    expect(spawnSync).toHaveBeenCalledWith(
      "ls -la",
      expect.objectContaining({ shell: true })
    );
  });

  it("passes a 120 second timeout to spawnSync", () => {
    spawnSync.mockReturnValue(makeSpawnResult({}));
    runBash("ls");
    expect(spawnSync).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ timeout: 120_000 })
    );
  });
});

describe("agentLoop", () => {
  beforeEach(() => {
    spawnSync.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exits immediately when stop_reason is 'end_turn'", async () => {
    const { client } = await import("../src/agent.js");
    vi.mocked(client.messages.create).mockResolvedValue(
      mockMessage({ content: [{ type: "text", text: "Done!" }], stop_reason: "end_turn" })
    );

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: "hello" }];
    await agentLoop(messages);

    expect(messages).toHaveLength(2);
    expect(messages[1].role).toBe("assistant");
    expect(client.messages.create).toHaveBeenCalledOnce();
  });

  it("executes tool calls and appends tool_result messages", async () => {
    const { client } = await import("../src/agent.js");
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "file.txt" }));

    vi.mocked(client.messages.create)
      .mockResolvedValueOnce(
        mockMessage({
          content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "ls" } }],
          stop_reason: "tool_use",
        })
      )
      .mockResolvedValueOnce(
        mockMessage({ content: [{ type: "text", text: "All done" }], stop_reason: "end_turn" })
      );

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: "list files" }];
    await agentLoop(messages);

    // messages: user → assistant(tool_use) → user(tool_result) → assistant(end_turn)
    expect(messages).toHaveLength(4);
    expect(messages[2].role).toBe("user");
    const toolResults = messages[2].content as Anthropic.ToolResultBlockParam[];
    expect(toolResults[0]).toMatchObject({
      type: "tool_result",
      tool_use_id: "t1",
      content: "file.txt",
    });
    expect(client.messages.create).toHaveBeenCalledTimes(2);
  });

  it("handles multiple tool calls in a single response", async () => {
    const { client } = await import("../src/agent.js");
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "ok" }));

    vi.mocked(client.messages.create)
      .mockResolvedValueOnce(
        mockMessage({
          content: [
            { type: "tool_use", id: "t1", name: "bash", input: { command: "echo a" } },
            { type: "tool_use", id: "t2", name: "bash", input: { command: "echo b" } },
          ],
          stop_reason: "tool_use",
        })
      )
      .mockResolvedValueOnce(
        mockMessage({ content: [{ type: "text", text: "Done" }], stop_reason: "end_turn" })
      );

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: "run two commands" }];
    await agentLoop(messages);

    const toolResults = messages[2].content as Anthropic.ToolResultBlockParam[];
    expect(toolResults).toHaveLength(2);
    expect(toolResults[0].tool_use_id).toBe("t1");
    expect(toolResults[1].tool_use_id).toBe("t2");
  });

  it("loops until stop_reason is not tool_use", async () => {
    const { client } = await import("../src/agent.js");
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "result" }));

    vi.mocked(client.messages.create)
      .mockResolvedValueOnce(
        mockMessage({
          content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "step1" } }],
          stop_reason: "tool_use",
        })
      )
      .mockResolvedValueOnce(
        mockMessage({
          content: [{ type: "tool_use", id: "t2", name: "bash", input: { command: "step2" } }],
          stop_reason: "tool_use",
        })
      )
      .mockResolvedValueOnce(
        mockMessage({ content: [{ type: "text", text: "Finished" }], stop_reason: "end_turn" })
      );

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: "multi-step task" }];
    await agentLoop(messages);

    expect(client.messages.create).toHaveBeenCalledTimes(3);
    // user + assistant + user(result) + assistant + user(result) + assistant
    expect(messages).toHaveLength(6);
  });

  it("passes all accumulated messages on each API call", async () => {
    const { client } = await import("../src/agent.js");
    spawnSync.mockReturnValue(makeSpawnResult({ stdout: "out" }));

    vi.mocked(client.messages.create)
      .mockResolvedValueOnce(
        mockMessage({
          content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "pwd" } }],
          stop_reason: "tool_use",
        })
      )
      .mockResolvedValueOnce(
        mockMessage({ content: [{ type: "text", text: "Done" }], stop_reason: "end_turn" })
      );

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: "where am i?" }];
    await agentLoop(messages);

    const secondCallMessages = vi.mocked(client.messages.create).mock.calls[1][0].messages;
    expect(secondCallMessages.length).toBeGreaterThan(1);
  });
});
