import React, { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';

export interface PaletteAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export const CommandPalette: React.FC<{ open: boolean; onClose: () => void; actions: PaletteAction[] }> = ({ open, onClose, actions }) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { if (open) { setQuery(''); setTimeout(() => inputRef.current?.focus(), 20); } }, [open]);
  if (open === false) return null;

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-16 px-4 backdrop-blur-xs">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-[#16161e] shadow-2xl">
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2.5">
          <Search size={15} className="text-[#7aa2f7]" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a command (Run, Find, Format, New File)..." className="flex-1 bg-transparent font-mono text-xs text-white outline-none" />
          <button onClick={onClose} className="text-[#565f89] hover:text-white"><X size={15} /></button>
        </div>
        <div className="max-h-64 overflow-y-auto p-1.5">
          {filtered.map((a) => (
            <button key={a.id} onClick={() => { a.run(); onClose(); }} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left font-mono text-xs text-[#c0caf5] hover:bg-[#7aa2f7]/20 hover:text-white">
              <span>{a.label}</span>
              {a.shortcut && <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#7dcfff]">{a.shortcut}</span>}
            </button>
          ))}
          {filtered.length === 0 && <div className="p-3 text-center font-mono text-xs text-[#565f89]">No matching commands</div>}
        </div>
      </div>
    </div>
  );
};
