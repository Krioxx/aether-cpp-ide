import type { FileNode } from '../components/FileExplorer';

export interface WorkspaceResult {
  files: Record<string, string>;
  tree: FileNode[];
  mode: 'native' | 'opfs';
  firstFile?: string;
}

const CPP_EXT = /\.(cpp|cc|cxx|c|hpp|hh|hxx|h|txt|md|json)$/i;

export async function openWorkspaceDirectory(): Promise<WorkspaceResult> {
  // Desktop Chrome File System Access API
  if (typeof (window as any).showDirectoryPicker === 'function') {
    const dirHandle = await (window as any).showDirectoryPicker();
    const files: Record<string, string> = {};
    const tree: FileNode[] = [];

    async function walk(handle: any, prefix: string, targetList: FileNode[]) {
      for await (const entry of handle.values()) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.kind === 'file') {
          if (CPP_EXT.test(entry.name)) {
            const file = await entry.getFile();
            files[rel] = await file.text();
            targetList.push({ name: entry.name, path: rel, kind: 'file' });
          }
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
    const firstFile = Object.keys(files)[0];
    return { files, tree, mode: 'native', firstFile };
  }

  // Android WebView / Tablet fallback via HTML file picker
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.cpp,.cc,.cxx,.c,.hpp,.h,.txt,text/plain';
    input.onchange = async () => {
      const list = Array.from(input.files || []);
      if (list.length === 0) {
        reject(new Error('No files selected'));
        return;
      }
      const files: Record<string, string> = {};
      const tree: FileNode[] = [];
      for (const f of list) {
        const path = (f as any).webkitRelativePath || f.name;
        files[path] = await f.text();
        tree.push({ name: f.name, path, kind: 'file' });
      }
      resolve({ files, tree, mode: 'opfs', firstFile: Object.keys(files)[0] });
    };
    input.click();
  });
}

export async function saveFileToDisk(_path: string, _content: string): Promise<void> {
  // Handled in memory / OPFS state on Android
}
