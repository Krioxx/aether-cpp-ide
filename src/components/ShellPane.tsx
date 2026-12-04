import React, { useEffect, useRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { GitBranch, GitCommitHorizontal, UploadCloud, Trash2 } from 'lucide-react';
import 'xterm/css/xterm.css';

export const ShellPane: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lineBuf = useRef('');

  const sendCmd = (cmd: string) => {
    termRef.current?.writeln(`\x1b[36m$ ${cmd}\x1b[0m`);
    wsRef.current?.send(cmd + '\n');
  };

  useEffect(() => {
    if (containerRef.current === null) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"JetBrains Mono", monospace',
      theme: { background: '#0d0e14', foreground: '#c0caf5', cursor: '#bb9af7' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();
    term.writeln('\x1b[35m⚡ Termux Shell Connected. Type any Linux/Git command:\x1b[0m');
    term.write('\x1b[32m$ \x1b[0m');

    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws-shell`);
    ws.onmessage = (e) => term.write(e.data);
    wsRef.current = ws;

    term.onData((data) => {
      if (data === '\r') {
        term.write('\r\n');
        ws.send(lineBuf.current + '\n');
        lineBuf.current = '';
      } else if (data === '\x7f') {
        if (lineBuf.current.length > 0) {
          lineBuf.current = lineBuf.current.slice(0, -1);
          term.write('\b \b');
        }
      } else if (data >= ' ') {
        lineBuf.current += data;
        term.write(data);
      }
    });

    const ro = new ResizeObserver(() => fit.fit());
    ro.observe(containerRef.current);
    termRef.current = term;

    return () => { ro.disconnect(); ws.close(); term.dispose(); };
  }, []);

  return (
    <div className="flex h-full flex-col bg-[#0d0e14]">
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/5 bg-[#13141f] px-2.5 py-1.5 font-mono text-[10px]">
        <button onClick={() => sendCmd('git status -s')} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#7dcfff] active:bg-white/15"><GitBranch size={11} />Status</button>
        <button onClick={() => { const m = prompt('Commit message:'); if (m) sendCmd(`git add . && git commit -m "${m.replace(/"/g, '\\"')}"`); }} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#9ece6a] active:bg-white/15"><GitCommitHorizontal size={11} />Commit</button>
        <button onClick={() => sendCmd('git push')} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#bb9af7] active:bg-white/15"><UploadCloud size={11} />Push</button>
        <button onClick={() => termRef.current?.clear()} className="ml-auto flex shrink-0 items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[#f7768e]"><Trash2 size={11} />Clear</button>
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 p-2" />
    </div>
  );
};
