import { Capacitor, registerPlugin } from '@capacitor/core';

interface CppEngineInterface {
  compileAndRun(opts: { code: string }): Promise<{ output: string; exitCode?: number }>;
}

const CppEngine = registerPlugin<CppEngineInterface>('CppEngine');

export const isNativeApk = () => Capacitor.isNativePlatform();

export async function runNativeCpp(code: string): Promise<string> {
  const res = await CppEngine.compileAndRun({ code });
  return res.output || '';
}
