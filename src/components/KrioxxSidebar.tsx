import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  Send,
  Sparkles,
  FileCode2,
  Trash2,
  KeyRound,
  Cpu,
  PanelRightClose,
} from 'lucide-react';
import {
  askKrioxx,
  getGroqApiKey,
  resolveActiveGroqModel,
  setGroqApiKey,
  type KrioxxFileOp,
  type KrioxxMsg,
} from '../services/krioxxAgent';

export type KrioxxViewMode = 'closed' | 'sidebar' | 'fullscreen' | 'corner';

interface Props {
  mode: KrioxxViewMode;
  onModeChange: (m: KrioxxViewMode) => void;
  files: Record<string, string>;
  activeFile: string;
  pitchBlack: boolean;
  onBeginEditPresentation: (targetFile: string) => void;
  onApplyOps: (ops: KrioxxFileOp[]) => void;
}

const QUICK_PROMPTS = [
  'Fix bugs in active file',
  'Optimize time complexity',
  'Explain this code',
  'Create helper header',
];

export const KrioxxSidebar: React.FC<Props> = ({
  mode,
  onModeChange,
  files,
  activeFile,
  pitchBlack,
  onBeginEditPresentation,
  onApplyOps,
}) => {
  const [messages, setMessages] = useState<KrioxxMsg[]>([
    {
      role: 'assistant',
      text: 'Krioxx online. Full workspace access active—ask me to edit files, create headers, fix bugs, or explain C++20 logic.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeModel, setActiveModel] = useState<string>('auto-detecting...');
  const [edgeGlow, setEdgeGlow] = useState(false);
  const [orbStatus, setOrbStatus] = useState<string>('IDLE');
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [keyDraft, setKeyDraft] = useState(() => getGroqApiKey());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    resolveActiveGroqModel(getGroqApiKey())
      .then((m) => setActiveModel(m))
      .catch(() => setActiveModel('auto-ready'));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, mode]);

  const handleSend = async (customText?: string) => {
    const prompt = (customText ?? input).trim();
    if (!prompt || loading) return;
    if (!customText) setInput('');

    const nextHistory: KrioxxMsg[] = [...messages, { role: 'user', text: prompt }];
    setMessages(nextHistory);
    setLoading(true);

    // Detect if user intent involves editing/creating/modifying files -> immediately enter JARVIS Corner Orb + Fullscreen Code + Edge Light mode!
    const looksLikeEdit =
      /\b(edit|change|update|modify|fix|refactor|write|create|add|make|generate|delete|remove|implement|bana|likh|kar|badal|hat[ao])\b/i.test(
        prompt
      );

    if (looksLikeEdit) {
      setOrbStatus('ANALYZING...');
      setEdgeGlow(true);
      onModeChange('corner');
      onBeginEditPresentation(activeFile);
    }

    try {
      const res = await askKrioxx(prompt, nextHistory, files, activeFile);
      setActiveModel(res.model);

      if (res.ops.length > 0) {
        const firstUpsert = res.ops.find((o) => o.action === 'upsert');
        const target = firstUpsert?.path || activeFile;
        setOrbStatus(`EDITING ${target}`);
        setEdgeGlow(true);
        onModeChange('corner');
        onBeginEditPresentation(target);

        await new Promise((r) => setTimeout(r, 380));
        onApplyOps(res.ops);
        setOrbStatus('SYNCED');
        setTimeout(() => setEdgeGlow(false), 2600);
      } else {
        setEdgeGlow(false);
        setOrbStatus('READY');
      }

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res.reply, ops: res.ops, model: res.model },
      ]);
    } catch (err: any) {
      setEdgeGlow(false);
      setOrbStatus('ERROR'); if (String(err?.message).includes('401')) setShowKeyBox(true);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Krioxx Error: ${err?.message || 'Network/API issue'}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* JARVIS Screen Edge Glow Overlay */}
      {edgeGlow && (
        <div className="pointer-events-none fixed inset-0 z-40 transition-opacity duration-500">
          <div
            className="absolute inset-0"
            style={{
              boxShadow:
                'inset 0 0 28px 4px rgba(56, 189, 248, 0.75), inset 0 0 70px 10px rgba(14, 165, 233, 0.35)',
              border: '2px solid rgba(125, 211, 252, 0.85)',
            }}
          />
          <div className="absolute top-2 left-1/2 -translate-x-1/2 rounded-full border border-sky-400/50 bg-black/85 px-3 py-1 font-mono text-[10px] tracking-widest text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.6)]">
            KRIOXX HUD • {orbStatus}
          </div>
        </div>
      )}

      {/* JARVIS Bottom-Right Corner Reactor Orb when minimized to corner during edits */}
      {mode === 'corner' && (
        <button
          onClick={() => onModeChange('sidebar')}
          title="Open Krioxx Sidebar"
          className="fixed right-4 bottom-16 z-50 flex flex-col items-center gap-1 focus:outline-none"
        >
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-black/90 shadow-[0_0_30px_rgba(56,189,248,0.85)]">
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-dashed border-sky-400/80" style={{ animationDuration: '8s' }} />
            <div className="absolute inset-1.5 rounded-full border-2 border-cyan-300/90 shadow-[inset_0_0_15px_rgba(56,189,248,0.8)]" />
            <div className="absolute inset-3 animate-pulse rounded-full border border-sky-200/60" />
            <span className="font-mono text-[10px] font-bold tracking-widest text-sky-200 drop-shadow-[0_0_8px_rgba(125,211,252,1)]">
              KRIOXX
            </span>
          </div>
          <span className="rounded-full border border-sky-400/40 bg-black/90 px-2 py-0.5 font-mono text-[9px] text-sky-300">
            {loading ? 'WORKING...' : orbStatus}
          </span>
        </button>
      )}

      {/* Sidebar or Fullscreen HUD Panel */}
      {(mode === 'sidebar' || mode === 'fullscreen') && (
        <div
          className={`fixed z-50 flex flex-col border-sky-500/30 shadow-2xl transition-all duration-300 ${
            mode === 'fullscreen'
              ? 'inset-0 border-0'
              : 'top-13 right-0 bottom-0 w-[88vw] max-w-sm border-l'
          } ${pitchBlack ? 'bg-black text-zinc-100' : 'bg-[#0d1117]/95 text-[#c0caf5] backdrop-blur-md'}`}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-sky-500/20 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex h-7 w-7 items-center justify-center rounded-full border border-sky-400 bg-sky-500/15 shadow-[0_0_12px_rgba(56,189,248,0.65)]">
                <Sparkles size={13} className="text-sky-300" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-wider text-sky-300">
                  KRIOXX AI
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-normal text-sky-300">
                    <Cpu size={9} className="mr-0.5 inline" />
                    {activeModel}
                  </span>
                </div>
                <div className="font-mono text-[10px] text-zinc-400">
                  {Object.keys(files).length} workspace files linked
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setShowKeyBox((v) => !v)}
                title="Groq API Key"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-sky-300"
              >
                <KeyRound size={14} />
              </button>
              <button
                onClick={() => onModeChange('corner')}
                title="Dock to Corner Orb"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-sky-300"
              >
                <PanelRightClose size={14} />
              </button>
              <button
                onClick={() =>
                  onModeChange(mode === 'fullscreen' ? 'sidebar' : 'fullscreen')
                }
                title={mode === 'fullscreen' ? 'Sidebar Mode' : 'Fullscreen HUD'}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-sky-300"
              >
                {mode === 'fullscreen' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button
                onClick={() => onModeChange('closed')}
                title="Close Krioxx"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-rose-400"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Optional API Key Editor */}
          {showKeyBox && (
            <div className="flex items-center gap-1.5 border-b border-sky-500/20 bg-sky-950/20 px-3 py-2">
              <input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="gsk_..."
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black px-2.5 py-1 font-mono text-[11px] text-white outline-none"
              />
              <button
                onClick={() => {
                  setGroqApiKey(keyDraft);
                  setShowKeyBox(false);
                  resolveActiveGroqModel(getGroqApiKey())
                    .then((m) => setActiveModel(m))
                    .catch(() => {});
                }}
                className="rounded-lg bg-sky-500 px-2.5 py-1 font-mono text-[11px] font-bold text-black"
              >
                Save
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3 font-mono text-xs">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-2.5 leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-6 border border-sky-500/30 bg-sky-500/15 text-sky-100'
                    : 'mr-3 border border-white/10 bg-white/[0.04] text-zinc-200'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.ops && m.ops.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-white/10 pt-1.5">
                    {m.ops.map((op, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-1.5 text-[10px] text-emerald-300"
                      >
                        {op.action === 'delete' ? (
                          <Trash2 size={11} className="text-rose-400" />
                        ) : (
                          <FileCode2 size={11} />
                        )}
                        <span>
                          {op.action === 'delete' ? 'Deleted' : 'Updated'}:{' '}
                          <strong>{op.path}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="animate-pulse font-mono text-[11px] text-sky-400">
                Krioxx thinking & syncing files...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-white/5 px-3 py-1.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                onClick={() => handleSend(qp)}
                className="shrink-0 rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 font-mono text-[10px] text-sky-300 hover:bg-sky-500/20"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2 border-t border-sky-500/20 p-2.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Krioxx or command file edits..."
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/80 px-3 py-2 font-mono text-xs text-white outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-400 text-black shadow-[0_0_15px_rgba(56,189,248,0.5)] disabled:opacity-40"
            >
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
