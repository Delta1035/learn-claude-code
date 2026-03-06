#!/usr/bin/env node

/**
 * s01_agent_loop.ts - The Agent Loop (TypeScript Node.js版本)
 * 核心模式：调用工具直到模型停止
 */
import { exec, spawn, execSync, SpawnOptions } from 'child_process';
import { promisify } from 'util';
import axios, { AxiosInstance } from 'axios';
import * as readline from 'readline';
import * as os from 'os';
import * as path from 'path';

// 加载环境变量
import 'dotenv/config';

// 工具类型定义
interface ToolCall {
  toolUseId: string;
  name: string;
  input: Record<string, any>;
}

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  tool_calls?: Array<{
    id: string;
    type: 'function_call';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;
  name?: string;
}

interface OllamaResponse {
  model: string;
  created_at: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

interface ChatCompletionRequest {
  model: string;
  messages: Message[];
  stream?: boolean;
  options?: {
    temperature?: number;
    top_p?: number;
    seed?: number;
  };
}

class OllamaAgent {
  private model: string;
  private systemPrompt: string;
  private currentDir: string;
  private ollamaClient: AxiosInstance;
  private messageHistory: Message[] = [];
  private rl?: readline.Interface;
  private dangerousCommands = [
    'rm -rf /',
    'rm -rf /*',
    'sudo',
    'shutdown',
    'reboot',
    'halt',
    'poweroff',
    'dd if=/dev/random',
    ':(){:|:&};:',
    'mkfs',
    '> /dev/',
    'chmod 777 /',
    'wget',
    'curl',
  ];

  constructor() {
    this.model = process.env.MODEL_ID || 'qwen2.5:latest';
    this.currentDir = process.cwd();
    
    // 系统提示词，指导模型使用特定格式调用工具
    this.systemPrompt = `你是一个编码代理，当前工作目录：${this.currentDir}
使用bash命令来完成任务。专注于执行，而不是解释。

当需要执行命令时，严格按照以下格式输出：
\`\`\`bash
command here
\`\`\`

重要规则：
1. 只输出命令，不输出解释
2. 一次只执行一个命令
3. 确保命令安全且适合当前目录
4. 当任务完成时，输出"任务完成"或给出最终结果`;

    this.ollamaClient = axios.create({
      baseURL: process.env.OLLAMA_BASE_URL || 'http://localhost:11435',
      timeout: 30000, // 30秒超时
    });

    this.init();
  }

  private init(): void {
    this.messageHistory = [
      {
        role: 'system',
        content: this.systemPrompt,
      },
    ];
  }

  /**
   * 执行bash命令
   */
  private async runBash(command: string): Promise<{ success: boolean; output: string; error?: string }> {
    console.log(`\x1b[33m$ ${command}\x1b[0m`);

    // 安全检查
    for (const dangerous of this.dangerousCommands) {
      if (command.toLowerCase().includes(dangerous.toLowerCase())) {
        return {
          success: false,
          output: `错误：危险命令被阻止 - ${command}`,
        };
      }
    }

    return new Promise((resolve) => {
      const options = {
        cwd: this.currentDir,
        timeout: 120000, // 120秒超时
        maxBuffer: 1024 * 1024 * 10, // 10MB
        shell: process.platform === 'win32' ? 'powershell.exe' : '/bin/bash',
      };

      exec(command, options, (error, stdout, stderr) => {
        if (error) {
          console.log(`\x1b[31m错误: ${error.message}\x1b[0m`);
        }

        const output = (stdout + stderr).trim();
        
        // 限制输出长度
        const truncatedOutput = output.length > 1000 
          ? output.substring(0, 1000) + '\n... (输出被截断)' 
          : output;
        
        console.log(truncatedOutput);
        
        resolve({
          success: !error,
          output: output || '(无输出)',
          error: error ? error.message : undefined,
        });
      });
    });
  }

  /**
   * 调用Ollama API
   */
  private async callOllama(messages: Message[]): Promise<{ content: string; success: boolean }> {
    try {
      const request: ChatCompletionRequest = {
        model: this.model,
        messages: messages,
        stream: false,
        options: {
          temperature: 0.2, // 较低的温度以获得更确定的输出
        },
      };

      console.log(`\x1b[36m正在调用模型: ${this.model}\x1b[0m`);
      
      const response = await this.ollamaClient.post<OllamaResponse>('/api/chat', request);
      
      if (response.data && response.data.message && response.data.message.content) {
        return {
          content: response.data.message.content.trim(),
          success: true,
        };
      } else {
        throw new Error('Ollama API响应格式错误');
      }
    } catch (error: any) {
      console.error(`\x1b[31mOllama API错误: ${error.message}\x1b[0m`);
      
      // 检查Ollama是否运行
      if (error.code === 'ECONNREFUSED') {
        console.log('\x1b[33m提示: 请确保Ollama服务正在运行 (ollama serve)\x1b[0m');
        console.log('\x1b[33m或者设置正确的OLLAMA_BASE_URL环境变量\x1b[0m');
      }
      
      return {
        content: `API错误: ${error.message}`,
        success: false,
      };
    }
  }

  /**
   * 从响应中提取bash命令
   */
  private extractBashCommand(response: string): string | null {
    // 匹配 ```bash ... ``` 格式
    const bashBlockRegex = /```bash\s*([\s\S]*?)```/;
    const match = bashBlockRegex.exec(response);
    
    if (match && match[1]) {
      return match[1].trim();
    }
    
    // 匹配没有代码块的单行命令
    const lines = response.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      // 跳过空行和注释
      if (trimmed && !trimmed.startsWith('#') && trimmed.length > 2) {
        // 检查是否看起来像命令（不以常见标点开头）
        if (!/^[.,;:!?]/.test(trimmed)) {
          return trimmed;
        }
      }
    }
    
    return null;
  }

  /**
   * 代理主循环
   */
  public async agentLoop(userInput: string): Promise<void> {
    // 添加用户输入到历史
    this.messageHistory.push({
      role: 'user',
      content: userInput,
    });

    let iteration = 0;
    const maxIterations = 20; // 防止无限循环

    while (iteration < maxIterations) {
      iteration++;
      
      console.log(`\x1b[35m--- 迭代 ${iteration} ---\x1b[0m`);

      // 调用Ollama
      const response = await this.callOllama(this.messageHistory);
      
      if (!response.success) {
        break;
      }

      const assistantMessage: Message = {
        role: 'assistant',
        content: response.content,
      };

      // 添加到历史
      this.messageHistory.push(assistantMessage);
      
      // 检查是否包含命令
      const command = this.extractBashCommand(response.content);
      
      if (command) {
        // 执行命令
        const result = await this.runBash(command);
        
        // 将结果作为用户消息添加
        const resultMessage: Message = {
          role: 'user',
          content: `命令执行结果:\n命令: ${command}\n状态: ${result.success ? '成功' : '失败'}\n输出: ${result.output}`,
        };
        
        this.messageHistory.push(resultMessage);
        
        // 检查是否需要继续
        if (result.output.includes('任务完成') || response.content.includes('任务完成')) {
          console.log('\x1b[32m✓ 任务完成\x1b[0m');
          break;
        }
      } else {
        // 没有命令，输出最终响应
        console.log(`\x1b[36m${response.content}\x1b[0m`);
        
        // 检查是否是最终答案
        if (response.content.includes('任务完成') || 
            response.content.toLowerCase().includes('done') ||
            response.content.toLowerCase().includes('finished')) {
          console.log('\x1b[32m✓ 代理完成\x1b[0m');
        }
        break;
      }
      
      // 防止消息历史过长
      if (this.messageHistory.length > 20) {
        this.messageHistory = [
          this.messageHistory[0], // 保留系统提示
          ...this.messageHistory.slice(-19), // 保留最近的19条消息
        ];
      }
    }
    
    if (iteration >= maxIterations) {
      console.log('\x1b[33m⚠ 达到最大迭代次数，停止执行\x1b[0m');
    }
  }

  /**
   * 启动交互式命令行
   */
  public async startInteractive(): Promise<void> {
    console.log('\x1b[36m=== Ollama 编码代理 (TypeScript/Node.js) ===\x1b[0m');
    console.log(`模型: ${this.model}`);
    console.log(`工作目录: ${this.currentDir}`);
    console.log('\x1b[33m输入 "quit" 或 "exit" 退出，输入 "clear" 清屏\x1b[0m');
    console.log('='.repeat(50));

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: '\x1b[36ms01 >> \x1b[0m',
    });

    this.rl.prompt();

    this.rl.on('line', async (line) => {
      const input = line.trim();
      
      if (!input) {
        this.rl!.prompt();
        return;
      }
      
      if (input.toLowerCase() === 'quit' || input.toLowerCase() === 'exit') {
        console.log('\x1b[33m再见！\x1b[0m');
        this.rl!.close();
        process.exit(0);
      }
      
      if (input.toLowerCase() === 'clear') {
        console.clear();
        this.rl!.prompt();
        return;
      }
      
      if (input.toLowerCase() === 'reset') {
        this.init();
        console.log('\x1b[33m历史已重置\x1b[0m');
        this.rl!.prompt();
        return;
      }
      
      if (input.toLowerCase() === 'history') {
        console.log(`\x1b[33m消息历史 (${this.messageHistory.length} 条):\x1b[0m`);
        this.messageHistory.forEach((msg, i) => {
          const role = msg.role === 'system' ? 'SYS' : msg.role === 'user' ? 'USR' : 'AST';
          const preview = msg.content.length > 50 
            ? msg.content.substring(0, 50) + '...' 
            : msg.content;
          console.log(`  [${i}] ${role}: ${preview}`);
        });
        this.rl!.prompt();
        return;
      }
      
      try {
        await this.agentLoop(input);
      } catch (error: any) {
        console.error(`\x1b[31m错误: ${error.message}\x1b[0m`);
      }
      
      console.log();
      this.rl!.prompt();
    });

    this.rl.on('close', () => {
      console.log('\n\x1b[33m再见！\x1b[0m');
      process.exit(0);
    });
  }

  /**
   * 单次运行（非交互模式）
   */
  public async runSingleTask(task: string): Promise<void> {
    console.log(`\x1b[36m执行任务: ${task}\x1b[0m`);
    await this.agentLoop(task);
  }
}

// 主函数
async function main(): Promise<void> {
  // 检查是否以交互模式运行
  const args = process.argv.slice(2);
  const isInteractive = args.length === 0 || args.includes('-i') || args.includes('--interactive');
  
  const agent = new OllamaAgent();
  
  if (isInteractive) {
    await agent.startInteractive();
  } else {
    const task = args.join(' ');
    if (!task) {
      console.log('使用方式:');
      console.log('  ts-node s01_agent_loop.ts [任务描述]  # 单次运行');
      console.log('  ts-node s01_agent_loop.ts -i         # 交互模式');
      process.exit(1);
    }
    await agent.runSingleTask(task);
  }
}

// 运行主函数
main().catch((error) => {
  console.error(`\x1b[31m致命错误: ${error}\x1b[0m`);
  process.exit(1);
});