import { spawn } from 'node:child_process';

export class McpClient {
  constructor(script, cwd, env = process.env) {
    this.proc = spawn(process.execPath, [script], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.buf = '';
    this.seq = 0;
    this.pending = new Map();
    this.stderr = '';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          p.resolve({ msg, raw: line });
        }
      }
    });
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (d) => {
      this.stderr += d;
    });
    this.proc.on('exit', (code) => {
      for (const p of this.pending.values()) p.reject(new Error(`MCP server exited ${code}: ${this.stderr}`));
      this.pending.clear();
    });
  }

  request(method, params) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async initialize() {
    const init = await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'process-bench', version: '1' } });
    this.notify('notifications/initialized', {});
    const list = await this.request('tools/list', {});
    return { initialize: init.raw, toolsList: list.raw, instructions: init.msg.result?.instructions ?? '', tools: list.msg.result.tools };
  }

  async callTool(name, args) {
    const { msg } = await this.request('tools/call', { name, arguments: args });
    if (msg.error) throw new Error(`${name}: ${msg.error.message}`);
    const blocks = (msg.result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text);
    return { text: blocks.join('\n'), first: blocks[0] ?? '', isError: !!msg.result.isError };
  }

  close() {
    this.proc.stdin.end();
    this.proc.kill();
  }
}
