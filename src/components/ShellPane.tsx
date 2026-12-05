import React, { useEffect, useRef } from "react";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import { GitBranch, GitCommitHorizontal, UploadCloud, Trash2 } from "lucide-react";
import "xterm/css/xterm.css";
import { CppEngine, isNativeApk } from "../services/nativeRunner";

interface Props {
  files?: Record<string, string>;
  onSyncFiles?: (synced: Record<string, string>) => void;
  pitchBlack?: boolean;
}

export const ShellPane: React.FC<Props> = ({ files = {}, onSyncFiles, pitchBlack = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lineBuf = useRef("");
  const filesRef = useRef(files);
  filesRef.current = files;

  const execCommand = async (cmd: string) => {
    const clean = cmd.trim();
    if (!clean) { termRef.current?.write("\x1b[32m$ \x1b[0m"); return; }
    if (isNativeApk()) {
      try {
        const res = await (CppEngine as any).runShell({ cmd: clean, files: filesRef.current });
        if (res?.output) termRef.current?.write(res.output.replace(/\n/g, "\r\n"));
        if (res?.files && onSyncFiles) onSyncFiles(res.files);
      } catch (e: any) {
        termRef.current?.writeln(`\x1b[31m[SHELL ERR] ${e?.message || e}\x1b[0m`);
      }
      termRef.current?.write("\x1b[32m$ \x1b[0m");
      return;
    }
    wsRef.current?.send(clean + "\n");
  };

  const sendCmd = (cmd: string) => {
    termRef.current?.writeln(`\x1b[36m$ ${cmd}\x1b[0m`);
    execCommand(cmd);
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const term = new Terminal({
      cursorBlink: true, fontSize: 13, fontFamily: "\"JetBrains Mono\", monospace",
      theme: { background: pitchBlack ? "#000000" : "#0d0e14", foreground: "#c0caf5", cursor: "#bb9af7" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();
    term.writeln(isNativeApk() ? "\x1b[35m⚡ Aether Native Android Shell Connected:\x1b[0m" : "\x1b[35m⚡ Termux Shell Connected:\x1b[0m");
    term.write("\x1b[32m$ \x1b[0m");
    let ws: WebSocket | null = null;
    if (!isNativeApk()) {
      ws = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws-shell`);
      ws.onmessage = (e) => term.write(e.data);
      wsRef.current = ws;
    }
    term.onData((data) => {
      if (data === "\r") { term.write("\r\n"); const c = lineBuf.current; lineBuf.current = ""; execCommand(c); }
      else if (data === "\x7f") { if (lineBuf.current.length > 0) { lineBuf.current = lineBuf.current.slice(0, -1); term.write("\b \b"); } }
      else if (data >= " ") { lineBuf.current += data; term.write(data); }
    });
    const ro = new ResizeObserver(() => fit.fit());
    ro.observe(containerRef.current);
    termRef.current = term;
    return () => { ro.disconnect(); ws?.close(); term.dispose(); };
  }, []);

  return (
    <div className={`flex h-full flex-col ${pitchBlack ? "bg-black" : "bg-[#0d0e14]"}`}>
      <div className={`flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/5 ${pitchBlack ? "bg-black" : "bg-[#13141f]"} px-2.5 py-1.5 font-mono text-[10px]`}>
        <button onClick={() => sendCmd("git status -s")} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#7dcfff] active:bg-white/15"><GitBranch size={11} />Status</button>
        <button onClick={() => { const m = prompt("Commit message:"); if (m) sendCmd(`git add . && git commit -m "${m.replace(/"/g, "\\\"")}"`); }} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#bb9af7] active:bg-white/15"><GitCommitHorizontal size={11} />Commit</button>
        <button onClick={() => sendCmd("git push")} className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[#9ece6a] active:bg-white/15"><UploadCloud size={11} />Push</button>
        <button onClick={() => { termRef.current?.clear(); termRef.current?.write("\x1b[32m$ \x1b[0m"); }} className="ml-auto flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[#f7768e]"><Trash2 size={11} />Clear</button>
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 p-2" />
    </div>
  );
};
export default ShellPane;
