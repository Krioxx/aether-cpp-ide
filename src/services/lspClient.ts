import { registerPlugin } from '@capacitor/core';
import type { CompilerError } from '../components/CodeEditor';

interface CppEngineNative {
  checkSyntax(opts: { code: string; activeFile: string; files: Record<string, string> }): Promise<{ output: string }>;
}

const CppEngine = registerPlugin<CppEngineNative>('CppEngine');

type DiagListener = (errors: CompilerError[]) => void;

const STD_ITEMS: { label: string; detail: string; kind: number }[] = [
  { label: 'cout', detail: 'std::ostream', kind: 6 },
  { label: 'cin', detail: 'std::istream', kind: 6 },
  { label: 'cerr', detail: 'std::ostream', kind: 6 },
  { label: 'endl', detail: 'newline + flush', kind: 3 },
  { label: 'string', detail: 'std::basic_string<char>', kind: 7 },
  { label: 'getline', detail: 'getline(istream, string)', kind: 3 },
  { label: 'vector', detail: 'std::vector<T>', kind: 7 },
  { label: 'array', detail: 'std::array<T, N>', kind: 7 },
  { label: 'deque', detail: 'std::deque<T>', kind: 7 },
  { label: 'list', detail: 'std::list<T>', kind: 7 },
  { label: 'stack', detail: 'std::stack<T>', kind: 7 },
  { label: 'queue', detail: 'std::queue<T>', kind: 7 },
  { label: 'priority_queue', detail: 'std::priority_queue<T>', kind: 7 },
  { label: 'map', detail: 'std::map<K, V>', kind: 7 },
  { label: 'unordered_map', detail: 'std::unordered_map<K, V>', kind: 7 },
  { label: 'set', detail: 'std::set<T>', kind: 7 },
  { label: 'unordered_set', detail: 'std::unordered_set<T>', kind: 7 },
  { label: 'pair', detail: 'std::pair<T1, T2>', kind: 7 },
  { label: 'tuple', detail: 'std::tuple<Ts...>', kind: 7 },
  { label: 'optional', detail: 'std::optional<T>', kind: 7 },
  { label: 'unique_ptr', detail: 'std::unique_ptr<T>', kind: 7 },
  { label: 'shared_ptr', detail: 'std::shared_ptr<T>', kind: 7 },
  { label: 'make_pair', detail: 'std::make_pair(a, b)', kind: 3 },
  { label: 'make_unique', detail: 'std::make_unique<T>(...)', kind: 3 },
  { label: 'make_shared', detail: 'std::make_shared<T>(...)', kind: 3 },
  { label: 'sort', detail: 'std::sort(begin, end)', kind: 3 },
  { label: 'reverse', detail: 'std::reverse(begin, end)', kind: 3 },
  { label: 'binary_search', detail: 'std::binary_search(begin, end, val)', kind: 3 },
  { label: 'lower_bound', detail: 'std::lower_bound(begin, end, val)', kind: 3 },
  { label: 'upper_bound', detail: 'std::upper_bound(begin, end, val)', kind: 3 },
  { label: 'max', detail: 'std::max(a, b)', kind: 3 },
  { label: 'min', detail: 'std::min(a, b)', kind: 3 },
  { label: 'swap', detail: 'std::swap(a, b)', kind: 3 },
  { label: 'accumulate', detail: 'std::accumulate(begin, end, init)', kind: 3 },
  { label: 'to_string', detail: 'std::to_string(val)', kind: 3 },
  { label: 'stoi', detail: 'std::stoi(str)', kind: 3 },
  { label: 'stoll', detail: 'std::stoll(str)', kind: 3 },
  { label: 'move', detail: 'std::move(x)', kind: 3 },
  { label: 'function', detail: 'std::function<Sig>', kind: 7 },
];

const MEMBER_ITEMS: { label: string; detail: string; kind: number }[] = [
  { label: 'push_back', detail: 'void push_back(val)', kind: 2 },
  { label: 'emplace_back', detail: 'T& emplace_back(args...)', kind: 2 },
  { label: 'pop_back', detail: 'void pop_back()', kind: 2 },
  { label: 'push', detail: 'void push(val)', kind: 2 },
  { label: 'pop', detail: 'void pop()', kind: 2 },
  { label: 'top', detail: 'T& top()', kind: 2 },
  { label: 'front', detail: 'T& front()', kind: 2 },
  { label: 'back', detail: 'T& back()', kind: 2 },
  { label: 'size', detail: 'size_t size() const', kind: 2 },
  { label: 'length', detail: 'size_t length() const', kind: 2 },
  { label: 'empty', detail: 'bool empty() const', kind: 2 },
  { label: 'clear', detail: 'void clear()', kind: 2 },
  { label: 'resize', detail: 'void resize(n)', kind: 2 },
  { label: 'reserve', detail: 'void reserve(n)', kind: 2 },
  { label: 'begin', detail: 'iterator begin()', kind: 2 },
  { label: 'end', detail: 'iterator end()', kind: 2 },
  { label: 'find', detail: 'iterator find(key)', kind: 2 },
  { label: 'count', detail: 'size_t count(key)', kind: 2 },
  { label: 'erase', detail: 'iterator erase(pos)', kind: 2 },
  { label: 'insert', detail: 'insert(val)', kind: 2 },
  { label: 'substr', detail: 'string substr(pos, len)', kind: 2 },
  { label: 'c_str', detail: 'const char* c_str()', kind: 2 },
  { label: 'first', detail: 'pair::first', kind: 6 },
  { label: 'second', detail: 'pair::second', kind: 6 },
];

const KEYWORD_ITEMS: { label: string; detail: string; kind: number }[] = [
  'int', 'long', 'long long', 'double', 'float', 'char', 'bool', 'void', 'auto',
  'const', 'constexpr', 'static', 'struct', 'class', 'enum', 'namespace', 'using',
  'template', 'typename', 'public', 'private', 'protected', 'virtual', 'override',
  'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'nullptr', 'true', 'false', 'sizeof', 'new', 'delete', 'try', 'catch', 'throw',
  '#include <iostream>', '#include <vector>', '#include <string>', '#include <algorithm>',
  '#include <map>', '#include <unordered_map>', '#include <set>', '#include <queue>',
  '#include <cmath>', '#include <bits/stdc++.h>', 'using namespace std;', 'std::'
].map((k) => ({ label: k, detail: 'C++20', kind: 14 }));

class NativeCppLspClient {
  private diagListeners = new Set<DiagListener>();
  private currentText = '';
  private workspaceFiles: Record<string, string> = {};
  private activeFile = 'main.cpp';
  private lintTimer: any = null;
  private linting = false;

  connect() {}

  syncWorkspace(files: Record<string, string>, activeFile: string) {
    this.workspaceFiles = files;
    this.activeFile = activeFile;
  }

  syncDocument(text: string) {
    this.currentText = text;
    if (this.lintTimer) clearTimeout(this.lintTimer);
    this.lintTimer = setTimeout(() => this.runLiveLint(), 650);
  }

  private async runLiveLint() {
    if (this.linting || !this.currentText.trim()) return;
    this.linting = true;
    try {
      const res = await CppEngine.checkSyntax({ code: this.currentText, activeFile: this.activeFile, files: { ...this.workspaceFiles, [this.activeFile]: this.currentText } });
      const diags: CompilerError[] = [];
      const esc = this.activeFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(esc + ":(\\d+):(\\d+):\\s*(fatal error|error|warning):\\s*(.+)", "g");
      let m: RegExpExecArray | null;
      while ((m = regex.exec(res?.output || '')) !== null) {
        diags.push({
          line: parseInt(m[1], 10),
          col: parseInt(m[2], 10),
          severity: m[3] === 'warning' ? 'warning' : 'error',
          message: m[4].trim(),
        });
      }
      this.diagListeners.forEach((fn) => fn(diags));
    } catch {
      // Ignore on web preview where Capacitor plugin isn't active
    } finally {
      this.linting = false;
    }
  }

  async getCompletions(line: number, character: number): Promise<any[]> {
    const lines = this.currentText.split('\n');
    const before = (lines[line] || '').slice(0, character);

    if (/::\w*$/.test(before)) {
      return STD_ITEMS;
    }
    if (/(?:\.|->)\w*$/.test(before)) {
      return MEMBER_ITEMS;
    }

    // Extract user-defined identifiers from current file
    const seen = new Set<string>();
    const userTokens: { label: string; detail: string; kind: number }[] = [];
    const matches = this.currentText.match(/\b[a-zA-Z_]\w{2,}\b/g) || [];
    for (const tok of matches) {
      if (!seen.has(tok)) {
        seen.add(tok);
        userTokens.push({ label: tok, detail: 'symbol', kind: 6 });
      }
    }

    return [...userTokens, ...STD_ITEMS, ...KEYWORD_ITEMS];
  }

  onDiagnostics(fn: DiagListener) {
    this.diagListeners.add(fn);
    return () => {
      this.diagListeners.delete(fn);
    };
  }
}

export const lspClient = new NativeCppLspClient();
