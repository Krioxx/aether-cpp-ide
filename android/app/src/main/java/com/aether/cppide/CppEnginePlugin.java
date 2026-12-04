package com.aether.cppide;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;

@CapacitorPlugin(name = "CppEngine")
public class CppEnginePlugin extends Plugin {
    @PluginMethod
    public void compileAndRun(PluginCall call) {
        String code = call.getString("code", "");
        String stdinData = call.getString("stdin", "");
        try {
            File dir = getContext().getFilesDir();
            File src = new File(dir, "main.cpp");
            File bin = new File(dir, "app.out");
            try (FileWriter fw = new FileWriter(src)) { fw.write(code); }

            String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
            File clangBin = new File(nativeDir, "libclang.so");
            File lldBin = new File(nativeDir, "liblld.so");

            JSObject ret = new JSObject();
            if (!clangBin.exists()) {
                ret.put("exitCode", 1);
                ret.put("output", "[MISSING] libclang.so not found in " + nativeDir + "\nPush the updated GitHub Actions workflow to bundle native ARM64 clang.");
                call.resolve(ret);
                return;
            }

            ProcessBuilder compPb = new ProcessBuilder(
                clangBin.getAbsolutePath(),
                "-std=c++20",
                "-O1",
                src.getAbsolutePath(),
                "-o",
                bin.getAbsolutePath()
            );
            compPb.directory(dir);
            compPb.environment().put("PATH", nativeDir + ":" + System.getenv("PATH"));
            if (lldBin.exists()) {
                compPb.environment().put("LD", lldBin.getAbsolutePath());
            }
            compPb.redirectErrorStream(true);

            Process compProc = compPb.start();
            StringBuilder out = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(compProc.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) out.append(line).append("\n");
            }
            int compExit = compProc.waitFor();
            if (compExit != 0) {
                ret.put("exitCode", compExit);
                ret.put("output", out.toString());
                call.resolve(ret);
                return;
            }

            ProcessBuilder runPb = new ProcessBuilder(bin.getAbsolutePath());
            runPb.directory(dir);
            runPb.redirectErrorStream(true);
            Process runProc = runPb.start();

            if (stdinData != null && !stdinData.isEmpty()) {
                try (BufferedWriter bw = new BufferedWriter(new OutputStreamWriter(runProc.getOutputStream()))) {
                    bw.write(stdinData);
                    if (!stdinData.endsWith("\n")) bw.newLine();
                    bw.flush();
                }
            } else {
                runProc.getOutputStream().close();
            }

            try (BufferedReader br = new BufferedReader(new InputStreamReader(runProc.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) out.append(line).append("\n");
            }
            int runExit = runProc.waitFor();
            ret.put("exitCode", runExit);
            ret.put("output", out.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
