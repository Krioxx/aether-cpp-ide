import type { CompilerError } from '../components/CodeEditor';

type DiagListener = (errors: CompilerError[]) => void;

class ClangdLspClient {
  private ws: WebSocket | null = null;
  private reqId = 1;
  private pending = new Map<number, (res: any) => void>();
  private version = 1;
  private ready = false;
  private uri = '';
  private diagListeners = new Set<DiagListener>();

  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}/ws-lsp`);

    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'LSP_INIT_URI') {
        this.uri = msg.uri;
        this.initialize();
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)!(msg.result);
        this.pending.delete(msg.id);
      } else if (msg.method === 'textDocument/publishDiagnostics') {
        const diags: CompilerError[] = (msg.params?.diagnostics || []).map((d: any) => ({
          line: (d.range?.start?.line ?? 0) + 1,
          col: (d.range?.start?.character ?? 0) + 1,
          severity: d.severity === 2 ? 'warning' : 'error',
          message: d.message || 'C++ Error',
        }));
        this.diagListeners.forEach((fn) => fn(diags));
      }
    };
  }

  private send(payload: any) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  private request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const id = this.reqId++;
      this.pending.set(id, resolve);
      this.send({ jsonrpc: '2.0', id, method, params });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); resolve(null); } }, 1500);
    });
  }

  private async initialize() {
    await this.request('initialize', {
      processId: null,
      rootUri: this.uri.replace(/\/[^/]+$/, ''),
      capabilities: { textDocument: { completion: { completionItem: { snippetSupport: false } } } },
    });
    this.send({ jsonrpc: '2.0', method: 'initialized', params: {} });
    this.ready = true;
  }

  syncDocument(text: string) {
    if (this.ready === false || this.uri === '') return;
    if (this.version === 1) {
      this.send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: this.uri, languageId: 'cpp', version: this.version++, text } } });
    } else {
      this.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: this.uri, version: this.version++ }, contentChanges: [{ text }] } });
    }
  }

  async getCompletions(line: number, character: number): Promise<any[]> {
    if (this.ready === false || this.uri === '') return [];
    const res = await this.request('textDocument/completion', {
      textDocument: { uri: this.uri },
      position: { line, character },
    });
    return Array.isArray(res) ? res : res?.items || [];
  }

  onDiagnostics(fn: DiagListener) {
    this.diagListeners.add(fn);
    return () => { this.diagListeners.delete(fn); };
  }
}

export const lspClient = new ClangdLspClient();
