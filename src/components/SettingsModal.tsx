import React from 'react';
import { X, Palette, Type, WrapText, Save } from 'lucide-react';

export type ThemeName = 'tokyoNight' | 'oneDark' | 'dracula' | 'gruvbox' | 'pitchBlack';

export interface EditorSettings {
  theme: ThemeName;
  fontSize: number;
  wordWrap: boolean;
  tabSize: number;
  autoSave: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  settings: EditorSettings;
  onChange: (next: EditorSettings) => void;
}

export const SettingsModal: React.FC<Props> = ({ open, onClose, settings, onChange }) => {
  if (open === false) return null;
  const set = <K extends keyof EditorSettings>(k: K, v: EditorSettings[K]) => onChange({ ...settings, [k]: v });

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-2xl border border-white/15 bg-[#16161e] p-5 font-mono text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <span className="text-sm font-bold text-[#7aa2f7]">IDE Settings</span>
          <button onClick={onClose} className="rounded-lg p-1 text-[#565f89] hover:bg-white/10 hover:text-white"><X size={16} /></button>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[#c0caf5]"><Palette size={14} className="text-[#bb9af7]" />Theme</span>
            <select value={settings.theme} onChange={(e) => set('theme', e.target.value as ThemeName)} className="rounded-xl border border-white/10 bg-[#0f1017] px-3 py-1.5 text-white outline-none">
              <option value="tokyoNight">Tokyo Night</option>
              <option value="oneDark">One Dark Pro</option>
              <option value="dracula">Dracula</option>
              <option value="gruvbox">Gruvbox Dark</option>
            <option value="pitchBlack">Pitch Black (AMOLED)</option>
            </select>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[#c0caf5]"><Type size={14} className="text-[#7dcfff]" />Font Size ({settings.fontSize}px)</span>
            <input type="range" min={12} max={22} value={settings.fontSize} onChange={(e) => set('fontSize', +e.target.value)} className="w-32 accent-[#7aa2f7]" />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[#c0caf5]">Tab Size</span>
            <div className="flex gap-1.5">
              {[2, 4].map((n) => (
                <button key={n} onClick={() => set('tabSize', n)} className={`rounded-lg px-3 py-1 font-bold ${settings.tabSize === n ? 'bg-[#7aa2f7] text-[#0f1017]' : 'bg-white/5 text-[#a9b1d6]'}`}>{n} spaces</button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between">
            <span className="flex items-center gap-2 text-[#c0caf5]"><WrapText size={14} className="text-[#9ece6a]" />Word Wrap</span>
            <input type="checkbox" checked={settings.wordWrap} onChange={(e) => set('wordWrap', e.target.checked)} className="h-4 w-4 accent-[#9ece6a]" />
          </label>

          <label className="flex cursor-pointer items-center justify-between">
            <span className="flex items-center gap-2 text-[#c0caf5]"><Save size={14} className="text-[#e0af68]" />Auto-Save to Disk</span>
            <input type="checkbox" checked={settings.autoSave} onChange={(e) => set('autoSave', e.target.checked)} className="h-4 w-4 accent-[#e0af68]" />
          </label>
        </div>
      </div>
    </div>
  );
};
