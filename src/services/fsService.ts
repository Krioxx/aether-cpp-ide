export interface FileNode {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  children?: FileNode[];
}

export interface WorkspaceResult {
  files: Record<string, string>;
  tree: FileNode[];
  mode: 'native' | 'opfs';
  firstFile?: string;
}

const fileHandles = new Map<string, FileSystemFileHandle>();
let rootDirHandle: FileSystemDirectoryHandle | null = null;

const ALLOWED_EXT = /\.(cpp|cc|cxx|c|h|hpp|txt|md|json)$/i;

async function readDirRecursive(
  dirHandle: FileSystemDirectoryHandle,
  basePath = ''
): Promise<{ files: Record<string, string>; tree: FileNode[] }> {
  const files: Record<string, string> = {};
  const tree: FileNode[] = [];

  for await (const [name, handle] of (dirHandle as any).entries()) {
    if (name.startsWith('.')) continue;
    const relPath = basePath ? `${basePath}/${name}` : name;

    if (handle.kind === 'directory') {
      const sub = await readDirRecursive(handle, relPath);
      Object.assign(files, sub.files);
      tree.push({ name, path: relPath, kind: 'directory', children: sub.tree });
    } else if (ALLOWED_EXT.test(name)) {
      const file = await handle.getFile();
      files[relPath] = await file.text();
      fileHandles.set(relPath, handle);
      tree.push({ name, path: relPath, kind: 'file' });
    }
  }

  tree.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1
  );
  return { files, tree };
}

export async function openWorkspaceDirectory(): Promise<WorkspaceResult> {
  fileHandles.clear();

  // 1. Try Native File System Access API (Android Chrome / Desktop)
  if ('showDirectoryPicker' in window) {
    try {
      rootDirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      const { files, tree } = await readDirRecursive(rootDirHandle!);
      const firstFile = Object.keys(files).find((f) => f.endsWith('.cpp')) ?? Object.keys(files)[0];
      return { files, tree, mode: 'native', firstFile };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
    }
  }

  // 2. Fallback: Origin Private File System (OPFS)
  const opfsRoot = await navigator.storage.getDirectory();
  rootDirHandle = await opfsRoot.getDirectoryHandle('aether-workspace', { create: true });
  const { files, tree } = await readDirRecursive(rootDirHandle);

  if (Object.keys(files).length === 0) {
    const defaultCode = `#include <iostream>\n\nint main() {\n    std::cout << "Hello from OPFS!\\n";\n    return 0;\n}\n`;
    await saveFileToDisk('main.cpp', defaultCode);
    return {
      files: { 'main.cpp': defaultCode },
      tree: [{ name: 'main.cpp', path: 'main.cpp', kind: 'file' }],
      mode: 'opfs',
      firstFile: 'main.cpp',
    };
  }

  return { files, tree, mode: 'opfs', firstFile: Object.keys(files)[0] };
}

export async function saveFileToDisk(relPath: string, content: string): Promise<void> {
  let handle = fileHandles.get(relPath);
  if (!handle && rootDirHandle) {
    const parts = relPath.split('/');
    let dir = rootDirHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true });
    }
    handle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    fileHandles.set(relPath, handle);
  }
  if (!handle) return;

  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}
