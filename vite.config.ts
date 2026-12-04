import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { WebSocketServer } from 'ws';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PCH_DIR = path.join(os.tmpdir(), 'aether-pch-cache');
const PCH_HEADER = path.join(PCH_DIR, 'precomp.hpp');
const PCH_OUT = path.join(PCH_DIR, 'precomp.hpp.pch');
const LSP_DIR = path.join(os.tmpdir(), 'aether-lsp-ws');

function ensureHostPch() {
  mkdirSync(PCH_DIR, { recursive: true });
  mkdirSync(LSP_DIR, { recursive: true });
  writeFileSync(path.join(LSP_DIR, 'compile_flags.txt'), '-std=c++20\n');
  if (existsSync(PCH_OUT)) return;
  writeFileSync(PCH_HEADER, '#include <iostream>\n#include <vector>\n#include <string>\n#include <algorithm>\n#include <map>\n#include <unordered_map>\n#include <set>\n#include <queue>\n');
  spawnSync('clang++', ['-std=c++20', '-O0', '-x', 'c++-header', PCH_HEADER, '-o', PCH_OUT]);
}

const cppBackendPlugin = (): Plugin => ({
  name: 'cpp-backend',
  configureServer(server) {
    ensureHostPch();
    server.middlewares.use((_req, res, next) => {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      next();
    });

    const runWss = new WebSocketServer({ noServer: true });
    const lspWss = new WebSocketServer({ noServer: true });
    const shellWss = new WebSocketServer({ noServer: true });

    server.httpServer?.on('upgrade', (req, socket, head) => {
      if (req.url === '/ws-run') runWss.handleUpgrade(req, socket, head, (ws) => runWss.emit('connection', ws, req));
      else if (req.url === '/ws-lsp') lspWss.handleUpgrade(req, socket, head, (ws) => lspWss.emit('connection', ws, req));
      else if (req.url === '/ws-shell') shellWss.handleUpgrade(req, socket, head, (ws) => shellWss.emit('connection', ws, req));
    });

    // 1. Real Termux Shell Bridge
    shellWss.on('connection', (ws) => {
      const sh = spawn(process.env.SHELL || 'sh', [], { cwd: process.cwd(), env: { ...process.env, TERM: 'xterm-256color' } });
      sh.stdout.on('data', (d) => ws.readyState === 1 && ws.send(d.toString().replace(/\n/g, '\r\n')));
      sh.stderr.on('data', (d) => ws.readyState === 1 && ws.send(d.toString().replace(/\n/g, '\r\n')));
      ws.on('message', (raw) => sh.stdin.write(raw.toString()));
      ws.on('close', () => sh.kill('SIGKILL'));
    });

    // 2. Clangd LSP Bridge
    lspWss.on('connection', (ws) => {
      const clangd = spawn('clangd', ['--background-index=false', '--clang-tidy=false', '--limit-results=25'], { cwd: LSP_DIR });
      ws.send(JSON.stringify({ type: 'LSP_INIT_URI', uri: `file://${path.join(LSP_DIR, 'main.cpp')}` }));
      let buf = Buffer.alloc(0);
      clangd.stdout.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        while (true) {
          const idx = buf.indexOf('\r\n\r\n');
          if (idx === -1) break;
          const m = /Content-Length:\s*(\d+)/i.exec(buf.subarray(0, idx).toString('ascii'));
          if (m === null) { buf = buf.subarray(idx + 4); continue; }
          const len = parseInt(m[1], 10);
          if (buf.length < idx + 4 + len) break;
          const body = buf.subarray(idx + 4, idx + 4 + len).toString('utf8');
          buf = buf.subarray(idx + 4 + len);
          if (ws.readyState === 1) ws.send(body);
        }
      });
      ws.on('message', (raw) => { const s = raw.toString(); clangd.stdin.write(`Content-Length: ${Buffer.byteLength(s, 'utf8')}\r\n\r\n${s}`); });
      ws.on('close', () => clangd.kill('SIGKILL'));
    });

    // 3. Fast PCH C++ Runner
    runWss.on('connection', (ws) => {
      let activeProc: ChildProcess | null = null;
      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'RUN') {
          activeProc?.kill('SIGKILL');
          const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aether-run-'));
          const entry = msg.entryFile || 'main.cpp';
          for (const [rel, content] of Object.entries(msg.files as Record<string, string>)) {
            const full = path.join(tmpDir, rel);
            await fs.mkdir(path.dirname(full), { recursive: true });
            await fs.writeFile(full, content, 'utf8');
          }
          const outBin = path.join(tmpDir, 'app.out');
          const t0 = performance.now();
          const comp = spawn('clang++', ['-std=c++20', '-O0', '-fcolor-diagnostics', ...(existsSync(PCH_OUT) ? ['-include-pch', PCH_OUT] : []), path.join(tmpDir, entry), '-o', outBin]);
          comp.stderr.on('data', (d) => ws.send(JSON.stringify({ type: 'OUTPUT', text: d.toString().replace(/\n/g, '\r\n') })));
          comp.on('close', (code) => {
            if (code !== 0) { ws.send(JSON.stringify({ type: 'EXIT', code })); fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}); return; }
            ws.send(JSON.stringify({ type: 'OUTPUT', text: `\x1b[32m⚡ [BUILT in ${Math.round(performance.now() - t0)}ms]\x1b[0m\r\n` }));
            const proc = spawn(outBin, [], { cwd: tmpDir });
            activeProc = proc;
            ws.send(JSON.stringify({ type: 'RUNNING' }));
            proc.stdout.on('data', (d) => ws.send(JSON.stringify({ type: 'OUTPUT', text: d.toString().replace(/\n/g, '\r\n') })));
            proc.stderr.on('data', (d) => ws.send(JSON.stringify({ type: 'OUTPUT', text: d.toString().replace(/\n/g, '\r\n') })));
            proc.on('close', (c) => { activeProc = null; ws.send(JSON.stringify({ type: 'OUTPUT', text: `\r\n\x1b[90m[Exited ${c ?? 0}]\x1b[0m\r\n` })); ws.send(JSON.stringify({ type: 'EXIT', code: c ?? 0 })); fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}); });
          });
        } else if (msg.type === 'STDIN' && activeProc?.stdin) activeProc.stdin.write(msg.line + '\n');
        else if (msg.type === 'KILL' && activeProc) { activeProc.kill('SIGKILL'); activeProc = null; }
      });
      ws.on('close', () => activeProc?.kill('SIGKILL'));
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), cppBackendPlugin(), VitePWA({ registerType: 'autoUpdate' })],
  optimizeDeps: { exclude: ['@codemirror/state', '@codemirror/view'] },
});
