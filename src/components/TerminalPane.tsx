import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';

export interface TerminalHandle {
  write: (text: string) => void;
  clear: () => void;
  setAwaitingInput: (waiting: boolean) => void;
}

interface Props {
  onSubmitLine: (line: string) => void;
}

export const TerminalPane = forwardRef<TerminalHandle, Props>(({ onSubmitLine }, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lineBufferRef = useRef<string>('');
  const awaitingInputRef = useRef<boolean>(false);
  const onSubmitRef = useRef(onSubmitLine);
  onSubmitRef.current = onSubmitLine;

  useImperativeHandle(ref, () => ({
    write: (text: string) => termRef.current?.write(text),
    clear: () => {
      lineBufferRef.current = '';
      termRef.current?.clear();
    },
    setAwaitingInput: (waiting: boolean) => {
      awaitingInputRef.current = waiting;
      if (waiting) termRef.current?.focus();
    },
  }));

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"Courier Prime", "Courier New", Courier, monospace',
      theme: {
        background: '#000000',
        foreground: '#c0caf5',
        cursor: '#7aa2f7',
        red: '#f7768e',
        green: '#9ece6a',
        yellow: '#e0af68',
        blue: '#7aa2f7',
        magenta: '#bb9af7',
        cyan: '#7dcfff',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    fitAddon.fit();

    term.writeln('\x1b[34mAetherC++ Terminal Ready.\x1b[0m');

    term.onData((data) => {
      if (!awaitingInputRef.current) return;

      if (data === '\r') {
        term.write('\r\n');
        const line = lineBufferRef.current;
        lineBufferRef.current = '';
        awaitingInputRef.current = false;
        onSubmitRef.current(line);
      } else if (data === '\x7f') {
        if (lineBufferRef.current.length > 0) {
          lineBufferRef.current = lineBufferRef.current.slice(0, -1);
          term.write('\b \b');
        }
      } else if (data >= ' ') {
        lineBufferRef.current += data;
        term.write(data);
      }
    });

    const resizeObserver = new ResizeObserver(() => fitAddon.fit());
    resizeObserver.observe(containerRef.current);
    termRef.current = term;

    return () => {
      resizeObserver.disconnect();
      term.dispose();
    };
  }, []);

  return <div ref={containerRef} className="h-full w-full p-2" />;
});
