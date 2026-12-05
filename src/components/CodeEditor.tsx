import React, { useEffect, useRef, useState } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, indentSelection } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { bracketMatching, indentOnInput, foldGutter, foldKeymap, indentUnit } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, snippetCompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { search, searchKeymap, openSearchPanel, selectNextOccurrence, highlightSelectionMatches } from '@codemirror/search';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { tokyoNight } from '@uiw/codemirror-theme-tokyo-night';
import { dracula } from '@uiw/codemirror-theme-dracula';
import { gruvboxDark } from '@uiw/codemirror-theme-gruvbox-dark';
import { oneDark } from '@codemirror/theme-one-dark';
import type { EditorSettings, ThemeName } from './SettingsModal';
import { lspClient } from '../services/lspClient';

export interface CustomSnippet { trigger: string; label: string; template: string; }
export interface CompilerError { line: number; col: number; message: string; severity: 'error' | 'warning'; }

interface Props {
  value: string; onChange: (val: string) => void; onViewReady?: (view: EditorView) => void;
  customSnippets: CustomSnippet[]; diagnostics: CompilerError[]; settings: EditorSettings;
}

const pitchBlack = EditorView.theme({
  "&": { color: "#e6edf3", backgroundColor: "#000000 !important" },
  ".cm-scroller": { backgroundColor: "#000000 !important" },
  ".cm-content": { caretColor: "#00f5d4" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#00f5d4" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "#1f2937" },
  ".cm-gutters": { backgroundColor: "#000000", color: "#52525b", borderRight: "1px solid #18181b" },
  ".cm-activeLine": { backgroundColor: "#0a0a0a" },
  ".cm-activeLineGutter": { backgroundColor: "#0a0a0a", color: "#a1a1aa" },
  ".cm-tooltip": { backgroundColor: "#09090b", border: "1px solid #27272a", color: "#e4e4e7" }
}, { dark: true });

const THEME_MAP: Record<ThemeName, any> = { tokyoNight, oneDark, dracula, gruvbox: gruvboxDark, pitchBlack: [tokyoNight, pitchBlack] };

const BUILTIN_SNIPPETS: Completion[] = [
  snippetCompletion('#include <iostream>\n\nint main() {\n    ${1}\n    return 0;\n}', { label: 'main', detail: 'main()', type: 'snippet' }),
  snippetCompletion('#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    ${1}\n    return 0;\n}', { label: 'cp', detail: 'CP Template', type: 'snippet' }),
  snippetCompletion('std::cout << ${1:val} << \'\\n\';', { label: 'cout', detail: 'std::cout', type: 'snippet' }),
  snippetCompletion('for (int ${1:i} = 0; ${1:i} < ${2:n}; ++${1:i}) {\n    ${3}\n}', { label: 'fori', detail: 'for loop', type: 'snippet' }),
  snippetCompletion('std::vector<${1:int}> ${2:v}(${3:n});', { label: 'vec', detail: 'std::vector', type: 'snippet' }),
];

export const CodeEditor: React.FC<Props> = ({ value, onChange, onViewReady, customSnippets, diagnostics, settings }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [lspDiags, setLspDiags] = useState<CompilerError[]>([]);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange;
  const snippetsRef = useRef(customSnippets); snippetsRef.current = customSnippets;
  const allDiagsRef = useRef<CompilerError[]>([]);
  allDiagsRef.current = diagnostics.length > 0 ? diagnostics : lspDiags;

  const lintComp = useRef(new Compartment()).current;
  const themeComp = useRef(new Compartment()).current;
  const fontComp = useRef(new Compartment()).current;
  const wrapComp = useRef(new Compartment()).current;
  const tabComp = useRef(new Compartment()).current;

  const makeLinter = () => linter((view) => {
    const out: Diagnostic[] = [];
    for (const e of allDiagsRef.current) {
      if (e.line < 1 || e.line > view.state.doc.lines) continue;
      const ln = view.state.doc.line(e.line);
      const from = Math.min(ln.from + Math.max(0, e.col - 1), ln.to);
      out.push({ from, to: ln.to > from ? ln.to : ln.from, severity: e.severity, message: e.message });
    }
    return out;
  });

  const makeFontTheme = (size: number) => EditorView.theme({
    '&': { height: '100%', fontSize: `${size}px` },
    '.cm-scroller': { fontFamily: '"Courier Prime", "Courier New", Courier, monospace', lineHeight: '1.65', overflow: 'auto' },
    '.cm-panels': { backgroundColor: '#13141f', color: '#c0caf5', borderBottom: '1px solid #292e42' },
    '.cm-textfield': { backgroundColor: '#1a1b26', border: '1px solid #3b4261', borderRadius: '6px', color: '#fff' },
    '.cm-button': { backgroundImage: 'none', backgroundColor: '#292e42', color: '#c0caf5', borderRadius: '6px', border: 'none' },
    '.cm-tooltip.cm-tooltip-autocomplete': { backgroundColor: '#16161e', border: '1px solid #2f3549', borderRadius: '10px', padding: '4px' },
  });

  useEffect(() => {
    lspClient.connect();
    const unsub = lspClient.onDiagnostics((d) => setLspDiags(d));
    return unsub;
  }, []);

  useEffect(() => {
    const t = setTimeout(() => lspClient.syncDocument(value), 250);
    return () => clearTimeout(t);
  }, [value]);

  useEffect(() => {
    if (containerRef.current === null) return;
    const lspSource = async (ctx: CompletionContext) => {
      const memberTrigger = ctx.matchBefore(/(?:\.|->|::)\w*$/);
      const word = ctx.matchBefore(/\w+/);
      if (memberTrigger === null && (word === null || (word.from === word.to && ctx.explicit === false))) return null;

      const lineObj = ctx.state.doc.lineAt(ctx.pos);
      const lspItems = await lspClient.getCompletions(lineObj.number - 1, ctx.pos - lineObj.from);
      const lspOpts: Completion[] = lspItems.map((it: any) => ({
        label: it.insertText || it.filterText || it.label.trim(),
        detail: it.detail || 'clangd',
        type: it.kind === 2 || it.kind === 3 ? 'method' : it.kind === 6 ? 'variable' : 'keyword',
        boost: 80,
      }));

      const userOpts = snippetsRef.current.map((s) => snippetCompletion(s.template, { label: s.trigger, detail: s.label, type: 'snippet', boost: 99 }));
      const from = word ? word.from : ctx.pos;
      return { from, options: memberTrigger ? lspOpts : [...userOpts, ...lspOpts, ...BUILTIN_SNIPPETS], validFor: /^\w*$/ };
    };

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          EditorState.allowMultipleSelections.of(true),
          lineNumbers(), lintGutter(), foldGutter(), highlightActiveLine(), highlightActiveLineGutter(),
          history(), indentOnInput(), bracketMatching(), closeBrackets(), cpp(),
          search({ top: true }), highlightSelectionMatches(),
          autocompletion({ override: [lspSource], activateOnTyping: true, maxRenderedOptions: 16 }),
          themeComp.of(THEME_MAP[settings.theme]),
          fontComp.of(makeFontTheme(settings.fontSize)),
          wrapComp.of(settings.wordWrap ? EditorView.lineWrapping : []),
          tabComp.of([EditorState.tabSize.of(settings.tabSize), indentUnit.of(' '.repeat(settings.tabSize))]),
          lintComp.of(makeLinter()),
          keymap.of([{ key: 'Mod-d', run: selectNextOccurrence, preventDefault: true }, ...searchKeymap, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
          EditorView.updateListener.of((u) => { if (u.docChanged) onChangeRef.current(u.state.doc.toString()); }),
        ],
      }),
      parent: containerRef.current,
    });
    viewRef.current = view;
    onViewReady?.(view);
    return () => { view.destroy(); viewRef.current = null; };
  }, []);

  useEffect(() => { viewRef.current?.dispatch({ effects: lintComp.reconfigure(makeLinter()) }); }, [diagnostics, lspDiags]);
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        themeComp.reconfigure(THEME_MAP[settings.theme]),
        fontComp.reconfigure(makeFontTheme(settings.fontSize)),
        wrapComp.reconfigure(settings.wordWrap ? EditorView.lineWrapping : []),
        tabComp.reconfigure([EditorState.tabSize.of(settings.tabSize), indentUnit.of(' '.repeat(settings.tabSize))]),
      ],
    });
  }, [settings]);

  useEffect(() => {
    const view = viewRef.current;
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
};

export const formatEditorCode = (v: EditorView | null) => { if (!v) return; v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }); indentSelection(v); v.dispatch({ selection: { anchor: 0 } }); };
export const openFindReplace = (v: EditorView | null) => { if (v) openSearchPanel(v); };
export const multiSelectNext = (v: EditorView | null) => { if (v) selectNextOccurrence(v); };
