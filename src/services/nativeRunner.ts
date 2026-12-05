import { Capacitor, registerPlugin } from '@capacitor/core';

export interface CppEngineInterface {
  compileAndRun(opts: {
    code: string;
    activeFile: string;
    files: Record<string, string>;
  }): Promise<{ started?: boolean; output: string; exitCode?: number }>;
  sendStdin(opts: { line: string }): Promise<void>;
  killProcess(): Promise<void>;
  pickFolder(): Promise<{ files: Record<string, string>; tree: any[] }>;
  checkSyntax(opts: {
    code: string;
    activeFile: string;
    files: Record<string, string>;
  }): Promise<{ output: string }>;
  addListener(event: 'procOutput', cb: (data: { text: string }) => void): Promise<{ remove: () => void }>;
  addListener(event: 'procDone', cb: (data: { exitCode: number }) => void): Promise<{ remove: () => void }>;
}

export const CppEngine = registerPlugin<CppEngineInterface>('CppEngine');
export const isNativeApk = () => Capacitor.isNativePlatform();
