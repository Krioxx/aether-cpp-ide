import type { FileNode } from '../components/FileExplorer';

export interface WorkspaceResult {
  files: Record<string, string>;
  tree: FileNode[];
  mode: 'native' | 'opfs';
  firstFile?: string;
}

export async function openWorkspaceDirectory(): Promise<WorkspaceResult> {
  return new Promise((resolve, reject) => {
    const old = document.getElementById('aether-file-input');
    if (old) old.remove();

    const input = document.createElement('input');
    input.id = 'aether-file-input';
    input.type = 'file';
    input.multiple = true;
    input.accept = '*/*';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    input.addEventListener('change', async () => {
      try {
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
      } catch (err) {
        reject(err);
      } finally {
        input.remove();
      }
    });

    input.click();
  });
}

export async function saveFileToDisk(_path: string, _content: string): Promise<void> {}
