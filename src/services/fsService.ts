import { Capacitor } from '@capacitor/core';
import { CppEngine } from './nativeRunner';
import type { FileNode } from '../components/FileExplorer';

export interface WorkspaceResult {
  files: Record<string, string>;
  tree: FileNode[];
  mode: 'native' | 'opfs';
  firstFile?: string;
}

const CPP_EXT = /\.(cpp|cc|cxx|c|hpp|hh|hxx|h|txt|md|json)$/i;

export async function openWorkspaceDirectory(): Promise<WorkspaceResult> {
  if (Capacitor.isNativePlatform()) {
    const res = await CppEngine.pickFolder();
    const files = res.files || {};
    const tree = (res.tree || []) as FileNode[];
    const keys = Object.keys(files);
    const firstFile = keys.find((k) => /main\.cpp$/i.test(k)) || keys[0];
    return { files, tree, mode: 'native', firstFile };
  }

  if (typeof (window as any).showDirectoryPicker === 'function') {
    const dirHandle = await (window as any).showDirectoryPicker();
    const files: Record<string, string> = {};
    const tree: FileNode[] = [];

    async function walk(handle: any, prefix: string, targetList: FileNode[]) {
      for await (const entry of handle.values()) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.kind === 'file' && CPP_EXT.test(entry.name)) {
          const file = await entry.getFile();
          files[rel] = await file.text();
          targetList.push({ name: entry.name, path: rel, kind: 'file' });
        } else if (entry.kind === 'directory' && !entry.name.startsWith('.')) {
          const children: FileNode[] = [];
          await walk(entry, rel, children);
          if (children.length > 0) {
            targetList.push({ name: entry.name, path: rel, kind: 'folder', children });
          }
        }
      }
    }

    await walk(dirHandle, '', tree);
    return { files, tree, mode: 'native', firstFile: Object.keys(files)[0] };
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = async () => {
      const list = Array.from(input.files || []);
      if (!list.length) return reject(new Error('Cancelled'));
      const files: Record<string, string> = {};
      const tree: FileNode[] = [];
      for (const f of list) {
        files[f.name] = await f.text();
        tree.push({ name: f.name, path: f.name, kind: 'file' });
      }
      resolve({ files, tree, mode: 'opfs', firstFile: Object.keys(files)[0] });
    };
    input.click();
  });
}

export async function saveFileToDisk(_path: string, _content: string): Promise<void> {}
