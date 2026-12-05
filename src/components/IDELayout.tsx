import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Square, FolderOpen, PanelLeft, X, Terminal as TerminalIcon, FileCode2, Plus, Command, Search, Settings, Zap } from 'lucide-react';
import { EditorView } from '@codemirror/view';
import { undo, redo } from '@codemirror/commands';
import { FileExplorer, type FileNode } from './FileExplorer';
import { CodeEditor, formatEditorCode, openFindReplace, multiSelectNext, type CustomSnippet, type CompilerError } from './CodeEditor';
import { TerminalPane, type TerminalHandle } from './TerminalPane';
import { ShellPane } from './ShellPane';
import { CommandPalette, type PaletteAction } from './CommandPalette';
import { SettingsModal, type EditorSettings } from './SettingsModal';
import { KrioxxSidebar, type KrioxxViewMode } from './KrioxxSidebar';
import type { KrioxxFileOp } from '../services/krioxxAgent';
import { openWorkspaceDirectory, saveFileToDisk } from '../services/fsService';
import { CppEngine, isNativeApk } from '../services/nativeRunner';
import { lspClient } from '../services/lspClient';

const KEYS = [
  { label: '{', insert: '{' }, { label: '}', insert: '}' }, { label: '(', insert: '(' }, { label: ')', insert: ')' },
  { label: ';', insert: ';' }, { label: '<', insert: '<' }, { label: '>', insert: '>' }, { label: '::', insert: '::' },
  { label: 'Tab', insert: '  ' }, { label: 'Ctrl+D', action: 'multicursor' }, { label: 'Undo', action: 'undo' }, { label: 'Redo', action: 'redo' },
] as const;

const DEFAULT_SETTINGS: EditorSettings = { theme: 'tokyoNight', fontSize: 14, wordWrap: false, tabSize: 4, autoSave: true };
const DEFAULT_CODE = `#include <iostream>\n#include <string>\n\nint main() {\n    std::string handle;\n    std::cout << "Enter handle: " << std::flush;\n    std::getline(std::cin, handle);\n    std::cout << "⚡ Yo " << handle << ", Pack 2 LIVE!\\n";\n    return 0;\n}\n`;

const parseErrors = (txt: string): CompilerError[] => {
  const clean = txt.replace(/\x1b\[[0-9;]*m/g, '');
  const out: CompilerError[] = [];
  const rx = /:(\d+):(\d+):\s+(error|warning):\s+(.+)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(clean))) out.push({ line: +m[1], col: +m[2], severity: m[3] as 'error' | 'warning', message: m[4].trim() });
  return out;
};

export const IDELayout: React.FC = () => {
  const [files, setFiles] = useState<Record<string, string>>({ 'main.cpp': DEFAULT_CODE });
  const [openTabs, setOpenTabs] = useState<string[]>(['main.cpp']);
  const [fileTree, setFileTree] = useState<FileNode[]>([{ name: 'main.cpp', path: 'main.cpp', kind: 'file' }]);
  const [activeFile, setActiveFile] = useState('main.cpp');
  const [storageMode, setStorageMode] = useState<'native' | 'opfs'>('opfs');
  const [isReady, setIsReady] = useState(isNativeApk());
  const [isRunning, setIsRunning] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [termMini, setTermMini] = useState(false);
  const [termFull, setTermFull] = useState(false);
  const [bottomTab, setBottomTab] = useState<"console" | "shell">("console");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [krioxxMode, setKrioxxMode] = useState<KrioxxViewMode>('closed');
  const [settings, setSettings] = useState<EditorSettings>(() => {
    try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('aether-settings') || '{}') }; } catch { return DEFAULT_SETTINGS; }
  });
  const [diagnostics, setDiagnostics] = useState<CompilerError[]>([]);
  const [snippets, setSnippets] = useState<CustomSnippet[]>(() => JSON.parse(localStorage.getItem('aether-snip') || '[]'));
  const [modalOpen, setModalOpen] = useState(false);
  const [trig, setTrig] = useState('');
  const [body, setBody] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const termRef = useRef<TerminalHandle | null>(null);
  const errBuf = useRef('');

  useEffect(() => { localStorage.setItem('aether-snip', JSON.stringify(snippets)); }, [snippets]);
  useEffect(() => { localStorage.setItem('aether-settings', JSON.stringify(settings)); }, [settings]);

  useEffect(() => {
    lspClient.syncWorkspace(files, activeFile);
  }, [files, activeFile]);

  useEffect(() => {
    if (!isNativeApk()) return;
    let outSub: any, doneSub: any;
    (async () => {
      outSub = await CppEngine.addListener('procOutput', ({ text }) => {
        termRef.current?.write(text.replace(/\n/g, '\r\n'));
        termRef.current?.setAwaitingInput(true);
      });
      doneSub = await CppEngine.addListener('procDone', ({ exitCode, files: synced }: any) => {
        if (synced && typeof synced === 'object') setFiles((prev) => ({ ...prev, ...synced }));
        setIsRunning(false);
        termRef.current?.setAwaitingInput(false);
        termRef.current?.write(`\r\n\x1b[90m[EXIT ${exitCode}]\x1b[0m\r\n`);
      });
    })();
    return () => {
      outSub?.remove?.();
      doneSub?.remove?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'p') { e.preventDefault(); e.stopPropagation(); setPaletteOpen((o) => !o); }
      else if (k === 'b') { e.preventDefault(); e.stopPropagation(); setSidebarOpen((o) => !o); }
      else if (k === 'k') { e.preventDefault(); e.stopPropagation(); setKrioxxOpen((o: boolean) => !o); }
      else if (k === 's') { e.preventDefault(); e.stopPropagation(); saveFileToDisk(activeFile, files[activeFile] ?? '').catch(() => {}); }
      else if (e.key === 'Enter' || k === 'j') { e.preventDefault(); e.stopPropagation(); handleRun(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeFile, files, isRunning]);

  useEffect(() => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws-run`);
    ws.onopen = () => { setIsReady(true); termRef.current?.write('\x1b[36m⚡ AetherC++ Pack 2 Ready (Themes + Settings)\x1b[0m\r\n'); };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'OUTPUT') { termRef.current?.write(msg.text); errBuf.current += msg.text; const p = parseErrors(errBuf.current); if (p.length) setDiagnostics(p); }
      else if (msg.type === 'RUNNING') { setDiagnostics([]); termRef.current?.setAwaitingInput(true); }
      else if (msg.type === 'EXIT') { setIsRunning(false); termRef.current?.setAwaitingInput(false); }
    };
    ws.onclose = () => { setIsReady(false); setIsRunning(false); };
    wsRef.current = ws;
    return () => ws.close();
  }, []);

  useEffect(() => {
    if (settings.autoSave === false) return;
    const t = setTimeout(() => { if (files[activeFile] !== undefined) saveFileToDisk(activeFile, files[activeFile]).catch(() => {}); }, 500);
    return () => clearTimeout(t);
  }, [files, activeFile, settings.autoSave]);

  const onTermInput = useCallback((line: string) => {
    if (isNativeApk()) {
      CppEngine.sendStdin({ line }).catch(() => {});
      setTimeout(() => termRef.current?.setAwaitingInput(true), 10);
      return;
    }
    wsRef.current?.send(JSON.stringify({ type: 'STDIN', line }));
    setTimeout(() => termRef.current?.setAwaitingInput(true), 10);
  }, []);

  const handleRun = async () => {
    if (isNativeApk()) {
      setIsRunning(true); setTermMini(false); setBottomTab('console'); termRef.current?.clear();
      try {
        const res = await CppEngine.compileAndRun({
          code: files[activeFile] ?? "",
          activeFile,
          files
        });
        if (!res.started) {
          termRef.current?.write((res.output || '').replace(/\n/g, "\r\n"));
          setIsRunning(false);
          termRef.current?.setAwaitingInput(false);
        } else {
          termRef.current?.setAwaitingInput(true);
        }
      } catch (e: any) {
        termRef.current?.write("\x1b[31m[APK ERR] " + e.message + "\x1b[0m\r\n");
        setIsRunning(false);
      }
      return;
    }
    if (wsRef.current === null || isReady === false || isRunning) return;
    setIsRunning(true); setTermMini(false); setDiagnostics([]); errBuf.current = ''; termRef.current?.clear();
    wsRef.current.send(JSON.stringify({ type: 'RUN', files, entryFile: activeFile }));
  };

  const handleKill = () => {
    if (isNativeApk()) {
      CppEngine.killProcess().catch(() => {});
      setIsRunning(false);
      termRef.current?.setAwaitingInput(false);
      return;
    }
    wsRef.current?.send(JSON.stringify({ type: 'KILL' }));
    setIsRunning(false); termRef.current?.setAwaitingInput(false);
    termRef.current?.write('\r\n\x1b[31m[KILLED]\x1b[0m\r\n');
  };

  const openFileTab = (p: string) => { setActiveFile(p); setOpenTabs((t) => (t.includes(p) ? t : [...t, p])); setSidebarOpen(false); };
  const closeTab = (p: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenTabs((tabs) => { const next = tabs.filter((t) => t !== p); if (activeFile === p) setActiveFile(next[next.length - 1] || ''); return next; });
  };
  const handleRename = (o: string, n: string) => {
    setFiles((prev) => { const cp = { ...prev }; cp[n] = cp[o] ?? ''; delete cp[o]; return cp; });
    setFileTree((prev) => prev.map((x) => (x.path === o ? { ...x, name: n, path: n } : x)));
    setOpenTabs((t) => t.map((x) => (x === o ? n : x)));
    if (activeFile === o) setActiveFile(n);
  };
  const handleDelete = (p: string) => {
    setFiles((prev) => { const cp = { ...prev }; delete cp[p]; return cp; });
    setFileTree((prev) => prev.filter((x) => x.path !== p));
    setOpenTabs((t) => { const next = t.filter((x) => x !== p); if (activeFile === p) setActiveFile(next[0] || ''); return next; });
  };

  const paletteActions: PaletteAction[] = [
    { id: 'run', label: 'Run C++ Code (Fullscreen Terminal)', shortcut: 'Ctrl+J', run: () => { setTermMini(false); setTermFull(true); setBottomTab('console'); handleRun(); } },
    { id: 'set', label: 'Preferences: Open Settings & Themes', run: () => setSettingsOpen(true) },
    { id: 'side', label: 'View: Toggle File Explorer Sidebar', shortcut: 'Ctrl+B', run: () => setSidebarOpen((o) => o === false) },
    { id: 'find', label: 'Find & Replace in File', shortcut: 'Ctrl+F', run: () => openFindReplace(viewRef.current) },
    { id: 'multi', label: 'Multi-Cursor: Select Next Match', shortcut: 'Ctrl+D', run: () => multiSelectNext(viewRef.current) },
    { id: 'fmt', label: 'Format / Auto-Indent Document', run: () => formatEditorCode(viewRef.current) },
    { id: 'snip', label: 'Snippets: Create Custom C++ Snippet', run: () => setModalOpen(true) },
    { id: 'krioxx', label: 'Toggle Krioxx AI Assistant', run: () => setKrioxxMode((m) => (m === 'closed' ? 'sidebar' : 'closed')) },
  ];

  const handleBeginEditPresentation = useCallback((targetFile: string) => {
    setSidebarOpen(false);
    setTermFull(false);
    setTermMini(true);
    if (targetFile) {
      setActiveFile(targetFile);
      setOpenTabs((t) => (t.includes(targetFile) ? t : [...t, targetFile]));
    }
  }, []);

  const handleApplyKrioxxOps = useCallback((ops: KrioxxFileOp[]) => {
    let lastUpserted = "";
    for (const op of ops) {
      if (op.action === "upsert") {
        const clean = op.path.replace(/^\/+/, "");
        if (!clean) continue;
        lastUpserted = clean;
        const text = op.content ?? "";
        setFiles((prev) => ({ ...prev, [clean]: text }));
        setFileTree((prev) =>
          prev.some((n) => n.path === clean)
            ? prev
            : [...prev, { name: clean.split("/").pop() || clean, path: clean, kind: "file" }]
        );
        setOpenTabs((t) => (t.includes(clean) ? t : [...t, clean]));
      } else if (op.action === "delete") {
        const clean = op.path.replace(/^\/+/, "");
        setFiles((prev) => {
          const cp = { ...prev };
          delete cp[clean];
          return cp;
        });
        setFileTree((prev) => prev.filter((x) => x.path !== clean));
        setOpenTabs((t) => t.filter((x) => x !== clean));
      }
    }
    if (lastUpserted) {
      setActiveFile(lastUpserted);
    }
  }, []);

  const handleKey = (k: (typeof KEYS)[number]) => {
    const v = viewRef.current;
    if ('action' in k) { if (k.action === 'undo' && v) undo(v); else if (k.action === 'redo' && v) redo(v); else if (k.action === 'multicursor') multiSelectNext(v); return; }
    if (v === null) return;
    const { from, to } = v.state.selection.main;
    v.dispatch({ changes: { from, to, insert: k.insert }, selection: { anchor: from + k.insert.length } });
  };

  return (
    <div className={`flex h-[100dvh] w-screen flex-col overflow-hidden ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#0f1017]'} text-[#c0caf5] select-none`}>
      <header className={`flex h-13 shrink-0 items-center justify-between border-b border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#13141f]/85'} px-2.5 backdrop-blur-md`}>
        <div className="flex items-center gap-2">
          <button onClick={() => setSidebarOpen((o) => o === false)} className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#7aa2f7] transition active:scale-95" title="Toggle Sidebar (Ctrl+B)"><PanelLeft size={16} /></button>
          <div className="flex items-center gap-1.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#7aa2f7] to-[#bb9af7]"><Zap size={14} className="text-[#0f1017]" fill="currentColor" /></div>
            <span className="hidden font-mono text-sm font-bold text-white sm:inline">AetherC++</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={() => setPaletteOpen(true)} className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#7aa2f7]" title="Command Palette"><Command size={14} /></button>
          <button onClick={() => openFindReplace(viewRef.current)} className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#7dcfff]" title="Find"><Search size={14} /></button>
          <button onClick={() => setModalOpen(true)} className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#bb9af7]/30 bg-[#bb9af7]/10 text-[#bb9af7]" title="Snippet"><Plus size={14} /></button>
          <button onClick={() => setSettingsOpen(true)} className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#a9b1d6]" title="Settings & Themes"><Settings size={14} /></button>
          <button onClick={async () => { try { const r = await openWorkspaceDirectory(); setFiles(r.files); setFileTree(r.tree); setStorageMode(r.mode); if (r.firstFile) openFileTab(r.firstFile); setSidebarOpen(true); } catch {} }} className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#e0af68]"><FolderOpen size={14} /></button>
                    <button
            onClick={() => setKrioxxMode((m) => (m === 'closed' ? 'sidebar' : 'closed'))}
            className={`flex h-8 items-center gap-1 rounded-xl border px-2.5 font-mono text-xs font-bold transition ${
              krioxxMode !== 'closed'
                ? 'border-sky-400 bg-sky-400/20 text-sky-300 shadow-[0_0_14px_rgba(56,189,248,0.45)]'
                : 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
            }`}
            title="Toggle Krioxx AI"
          >
            <span>Krioxx</span>
          </button>
          {isRunning === false ? (
            <button onClick={handleRun} disabled={false} className="flex h-8 items-center gap-1 rounded-xl bg-gradient-to-r from-[#9ece6a] to-[#73daca] px-3 text-xs font-bold text-[#0f1017] disabled:opacity-40"><Play size={12} fill="currentColor" />Run</button>
          ) : (
            <button onClick={handleKill} className="flex h-8 items-center gap-1 rounded-xl bg-gradient-to-r from-[#f7768e] to-[#ff9e64] px-3 text-xs font-bold text-[#0f1017]"><Square size={12} fill="currentColor" />Kill</button>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-20 bg-black/60 md:hidden" />}
        {sidebarOpen && (
          <aside className={`fixed inset-y-13 left-0 z-30 w-64 shrink-0 border-r border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#13141f]'}/95 shadow-2xl md:static md:shadow-none`}>
            <FileExplorer tree={fileTree} activeFile={activeFile} storageMode={storageMode} onSelectFile={openFileTab} onCreateFile={(p) => { setFiles((prev) => ({ ...prev, [p]: '' })); setFileTree((prev) => [...prev, { name: p, path: p, kind: 'file' }]); openFileTab(p); }} onRenameFile={handleRename} onDeleteFile={handleDelete} onCloseSidebar={() => setSidebarOpen(false)} />
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <div className={`flex h-10 shrink-0 items-center justify-between border-b border-white/5 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#13141f]'}/60 px-2`}>
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {openTabs.map((f) => (
                <div key={f} onClick={() => setActiveFile(f)} className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-xs transition ${f === activeFile ? 'border border-[#7aa2f7]/40 bg-[#7aa2f7]/15 font-semibold text-white' : 'text-[#565f89] hover:text-[#a9b1d6]'}`}>
                  <FileCode2 size={13} className="text-[#7dcfff]" /><span>{f}</span>
                  <button onClick={(e) => closeTab(f, e)} className="ml-1 rounded p-0.5 hover:bg-white/15"><X size={11} /></button>
                </div>
              ))}
            </div>
            {diagnostics.length > 0 && <span className="rounded-full bg-[#f7768e]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#f7768e]">{diagnostics.length} Err</span>}
          </div>

          <div className={`relative min-h-0 overflow-hidden ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#1a1b26]'} ${termFull ? "hidden" : "flex-[3]"}`}>
            {activeFile ? (
              <CodeEditor value={files[activeFile] ?? ''} onChange={(val) => setFiles((p) => ({ ...p, [activeFile]: val }))} onViewReady={(v) => { viewRef.current = v; }} customSnippets={snippets} diagnostics={diagnostics} settings={settings} />
            ) : (
              <div className="flex h-full items-center justify-center font-mono text-xs text-[#565f89]">Open or create a file from Explorer</div>
            )}
          </div>

          <div className={`flex flex-col border-t border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#0d0e14]'} ${termMini ? 'h-9' : termFull ? 'min-h-0 flex-1' : 'min-h-0 flex-[2]'}`}>
            <div onClick={() => setTermMini((c) => c === false)} className={`flex h-9 shrink-0 cursor-pointer items-center justify-between border-b border-white/5 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#13141f]'} px-3 font-mono text-[11px] font-semibold text-[#7aa2f7]`}>
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}><button onClick={() => { setBottomTab("console"); setTermMini(false); }} className={`rounded px-2 py-0.5 text-[10px] font-bold ${bottomTab === "console" ? "bg-[#7aa2f7]/20 text-[#7aa2f7]" : "text-[#565f89]"}`}>CONSOLE</button><button onClick={() => { setBottomTab("shell"); setTermMini(false); }} className={`rounded px-2 py-0.5 text-[10px] font-bold ${bottomTab === "shell" ? "bg-[#bb9af7]/20 text-[#bb9af7]" : "text-[#565f89]"}`}>SHELL / GIT</button></div>
              <div className="flex items-center gap-2"><button onClick={(e) => { e.stopPropagation(); setTermMini(false); setTermFull((f) => f === false); }} className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-[#9ece6a]">{termFull ? 'Normal' : '⛶ Full'}</button><span className="text-[10px] text-[#7aa2f7]">{termMini ? '▲ Open' : '▼ Hide'}</span></div>
            </div>
            {termMini === false && <div className="min-h-0 flex-1 overflow-hidden"><div className={bottomTab === "console" ? "h-full" : "hidden"}><TerminalPane ref={termRef} onSubmitLine={onTermInput} /></div><div className={bottomTab === "shell" ? "h-full" : "hidden"}><ShellPane files={files} pitchBlack={settings.theme === 'pitchBlack'} onSyncFiles={(synced) => setFiles((prev) => ({ ...prev, ...synced }))} /></div></div>}
          </div>

          <div className={`flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-t border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#13141f]'} px-2.5 md:hidden`}>
            {KEYS.map((k) => (
              <button key={k.label} type="button" onPointerDown={(e) => { e.preventDefault(); handleKey(k); }} className="shrink-0 rounded-xl border border-white/10 bg-[#1f2335] px-3 py-1.5 font-mono text-xs font-bold text-[#c0caf5] active:bg-[#7aa2f7] active:text-[#0f1017]">{k.label}</button>
            ))}
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={paletteActions} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={setSettings} />
      <KrioxxSidebar
        mode={krioxxMode}
        onModeChange={setKrioxxMode}
        files={files}
        activeFile={activeFile}
        pitchBlack={settings.theme === 'pitchBlack'}
        onBeginEditPresentation={handleBeginEditPresentation}
        onApplyOps={handleApplyKrioxxOps}
      />

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => { e.preventDefault(); if (trig.trim() === '' || body.trim() === '') return; setSnippets((p) => [...p.filter((s) => s.trigger !== trig.trim()), { trigger: trig.trim(), label: 'Custom', template: body }]); setTrig(''); setBody(''); setModalOpen(false); }} className="w-full max-w-md space-y-3 rounded-2xl border border-white/10 bg-[#16161e] p-5 font-mono text-xs shadow-2xl">
            <div className="flex items-center justify-between font-bold text-[#bb9af7]"><span>+ New C++ Snippet</span><button type="button" onClick={() => setModalOpen(false)}><X size={16} /></button></div>
            <input required value={trig} onChange={(e) => setTrig(e.target.value)} placeholder="Trigger (e.g. dfs)" className={`w-full rounded-xl border border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#0f1017]'} p-3 text-white outline-none`} />
            <textarea required rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'void dfs(int u) {\n    ${1}\n}'} className={`w-full rounded-xl border border-white/10 ${settings.theme === 'pitchBlack' ? 'bg-black' : 'bg-[#0f1017]'} p-3 text-white outline-none`} />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl bg-white/5 px-4 py-2">Cancel</button><button type="submit" className="rounded-xl bg-gradient-to-r from-[#bb9af7] to-[#7aa2f7] px-4 py-2 font-bold text-[#0f1017]">Save</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
