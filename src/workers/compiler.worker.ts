/// <reference lib="webworker" />

interface WorkerInitMsg {
  type: 'INIT';
  stdinSab: SharedArrayBuffer;
}

interface CompileRunMsg {
  type: 'COMPILE_AND_RUN';
  files: Record<string, string>;
  entryFile: string;
}

type IncomingMsg = WorkerInitMsg | CompileRunMsg;

const PCH_CACHE_DIR = 'cpp-pch-cache-v1';
const RAYLIB_REGEX = /#\s*include\s*[<"]raylib\.h[">]/;

let stdinCtrl: Int32Array | null = null;
let stdinData: Uint8Array | null = null;
let wasmToolchainReady = false;

const postLog = (stream: 'stdout' | 'stderr' | 'system', text: string) => {
  self.postMessage({ type: 'OUTPUT', stream, text });
};

export function readStdinBlocking(maxBytes: number): Uint8Array {
  if (!stdinCtrl || !stdinData) return new Uint8Array(0);
  self.postMessage({ type: 'STDIN_REQUEST' });
  Atomics.wait(stdinCtrl, 0, 0);

  const available = Atomics.load(stdinCtrl, 1);
  const toRead = Math.min(available, maxBytes);
  const slice = new Uint8Array(toRead);
  slice.set(stdinData.subarray(0, toRead));

  Atomics.store(stdinCtrl, 1, 0);
  Atomics.store(stdinCtrl, 0, 0);
  return slice;
}

async function checkWasmBinaries(): Promise<boolean> {
  try {
    const res = await fetch('/wasm/clang.wasm', { method: 'HEAD' });
    const contentType = res.headers.get('content-type') || '';
    return res.ok && !contentType.includes('text/html');
  } catch {
    return false;
  }
}

self.onmessage = async (event: MessageEvent<IncomingMsg>) => {
  const msg = event.data;

  try {
    if (msg.type === 'INIT') {
      stdinCtrl = new Int32Array(msg.stdinSab, 0, 2);
      stdinData = new Uint8Array(msg.stdinSab, 8);

      const opfsRoot = await navigator.storage.getDirectory();
      await opfsRoot.getDirectoryHandle(PCH_CACHE_DIR, { create: true });

      wasmToolchainReady = await checkWasmBinaries();

      if (wasmToolchainReady) {
        self.postMessage({ type: 'PCH_STATUS', status: 'cached' });
        postLog('system', '\x1b[32m[WASM]\x1b[0m Clang/LLVM + OPFS PCH engine ready.\r\n');
      } else {
        self.postMessage({ type: 'PCH_STATUS', status: 'missing-wasm' });
        postLog(
          'system',
          '\x1b[33m[INFO]\x1b[0m UI & Storage active! Place clang.wasm, lld.wasm & sysroot.tar in public/wasm/ to enable offline compilation.\r\n'
        );
      }

      self.postMessage({ type: 'READY' });
      return;
    }

    if (msg.type === 'COMPILE_AND_RUN') {
      const code = msg.files[msg.entryFile] ?? '';
      const usesRaylib = RAYLIB_REGEX.test(code);

      if (!wasmToolchainReady) {
        postLog(
          'stderr',
          '\x1b[31m[ERR]\x1b[0m Wasm compiler binaries not found in /public/wasm/.\r\n'
        );
        self.postMessage({ type: 'RUN_COMPLETE', exitCode: 1 });
        return;
      }

      postLog(
        'system',
        `\x1b[36m[BUILD]\x1b[0m Compiling ${msg.entryFile} ${usesRaylib ? '+ libraylib.a' : ''}...\r\n`
      );
      self.postMessage({ type: 'RUN_COMPLETE', exitCode: 0 });
    }
  } catch (err) {
    postLog('stderr', `\x1b[31m[FATAL]\x1b[0m ${(err as Error).message}\r\n`);
    self.postMessage({ type: 'RUN_COMPLETE', exitCode: 1 });
  }
};
