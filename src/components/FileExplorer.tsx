import React, { useState } from 'react';
import { FileCode2, Folder, FolderOpen, FilePlus, Pencil, Trash2, PanelLeftClose } from 'lucide-react';
import type { FileNode } from '../services/fsService';

export type { FileNode };

interface Props {
  tree: FileNode[];
  activeFile: string;
  storageMode: 'native' | 'opfs';
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string) => void;
  onRenameFile: (oldPath: string, newPath: string) => void;
  onDeleteFile: (path: string) => void;
  onCloseSidebar: () => void;
}

const TreeItem: React.FC<{
  node: FileNode; depth: number; activeFile: string;
  onSelect: (p: string) => void; onRename: (o: string, n: string) => void; onDelete: (p: string) => void;
}> = ({ node, depth, activeFile, onSelect, onRename, onDelete }) => {
  const [open, setOpen] = useState(true);
  const isActive = node.path === activeFile;

  if (node.kind === 'directory') {
    return (
      <div>
        <button onClick={() => setOpen((o) => o === false)} style={{ paddingLeft: `${depth * 12 + 8}px` }} className="flex w-full items-center gap-1.5 py-1.5 text-left text-xs text-[#a9b1d6] hover:bg-white/5">
          {open ? <FolderOpen size={14} className="text-[#e0af68]" /> : <Folder size={14} className="text-[#e0af68]" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children?.map((c) => <TreeItem key={c.path} node={c} depth={depth + 1} activeFile={activeFile} onSelect={onSelect} onRename={onRename} onDelete={onDelete} />)}
      </div>
    );
  }

  return (
    <div style={{ paddingLeft: `${depth * 12 + 10}px` }} className={`group flex items-center justify-between pr-2 transition ${isActive ? 'bg-[#7aa2f7]/15 text-white' : 'text-[#a9b1d6] hover:bg-white/5'}`}>
      <button onClick={() => onSelect(node.path)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left font-mono text-xs">
        <FileCode2 size={14} className="shrink-0 text-[#7dcfff]" />
        <span className="truncate">{node.name}</span>
      </button>
      <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
        <button onClick={() => { const n = prompt('Rename file:', node.path); if (n && n.trim() && n !== node.path) onRename(node.path, n.trim()); }} className="rounded p-1 text-[#e0af68] hover:bg-white/10" title="Rename"><Pencil size={12} /></button>
        <button onClick={() => { if (confirm(`Delete ${node.name}?`)) onDelete(node.path); }} className="rounded p-1 text-[#f7768e] hover:bg-white/10" title="Delete"><Trash2 size={12} /></button>
      </div>
    </div>
  );
};

export const FileExplorer: React.FC<Props> = ({ tree, activeFile, storageMode, onSelectFile, onCreateFile, onRenameFile, onDeleteFile, onCloseSidebar }) => (
  <div className="flex h-full flex-col">
    <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
      <span className="font-mono text-[11px] font-bold tracking-wider text-[#565f89] uppercase">Explorer ({storageMode})</span>
      <div className="flex items-center gap-1">
        <button onClick={() => { const n = prompt('New file (e.g. algo.cpp):'); if (n && n.trim()) onCreateFile(n.trim()); }} className="rounded-lg bg-white/5 p-1.5 text-[#7aa2f7] hover:bg-white/10" title="New File"><FilePlus size={14} /></button>
        <button onClick={onCloseSidebar} className="rounded-lg bg-white/5 p-1.5 text-[#f7768e] hover:bg-white/10" title="Close Sidebar"><PanelLeftClose size={14} /></button>
      </div>
    </div>
    <div className="flex-1 overflow-y-auto py-1">
      {tree.map((n) => <TreeItem key={n.path} node={n} depth={0} activeFile={activeFile} onSelect={onSelectFile} onRename={onRenameFile} onDelete={onDeleteFile} />)}
    </div>
  </div>
);
