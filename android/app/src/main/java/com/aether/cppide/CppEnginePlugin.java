package com.aether.cppide;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.util.*;

@CapacitorPlugin(name = "CppEngine")
public class CppEnginePlugin extends Plugin {
    @PluginMethod
    public void compileAndRun(PluginCall call) {
        final String code = call.getString("code", "");
        final String stdinData = call.getString("stdin", "");

        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir();
                File src = new File(dir, "main.cpp");
                File bin = new File(dir, "app.out");
                try (FileWriter fw = new FileWriter(src)) {
                    fw.write(code);
                }

                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File clangBin = new File(nativeDir, "libclang.so");
                File lldBin = new File(nativeDir, "liblld.so");

                if (!clangBin.exists()) {
                    ret.put("exitCode", 1);
                    ret.put("output", "[MISSING] libclang.so not found in " + nativeDir);
                    call.resolve(ret);
                    return;
                }

                List<String> cmd = new ArrayList<>();
                cmd.add(clangBin.getAbsolutePath());
                cmd.add("-std=c++20");
                cmd.add("-O1");

                File incRoot = new File(dir, "ndk-inc");
                if (incRoot.exists()) {
                    File[] incDirs = incRoot.listFiles();
                    if (incDirs != null) {
                        for (File d : incDirs) {
                            if (d.isDirectory()) {
                                cmd.add("-isystem");
                                cmd.add(d.getAbsolutePath());
                            }
                        }
                    }
                }

                if (lldBin.exists()) {
                    cmd.add("-fuse-ld=lld");
                }
                cmd.add(src.getAbsolutePath());
                cmd.add("-o");
                cmd.add(bin.getAbsolutePath());

                ProcessBuilder compPb = new ProcessBuilder(cmd);
                compPb.directory(dir);
                Map<String, String> env = compPb.environment();
                String oldLdPath = env.get("LD_LIBRARY_PATH");
                env.put("LD_LIBRARY_PATH", nativeDir + (oldLdPath != null && !oldLdPath.isEmpty() ? ":" + oldLdPath : ""));
                env.put("PATH", nativeDir + ":" + env.get("PATH"));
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
                    ret.put("output", out.toString().isEmpty() ? "[COMPILE FAILED] exit " + compExit : out.toString());
                    call.resolve(ret);
                    return;
                }

                ProcessBuilder runPb = new ProcessBuilder(bin.getAbsolutePath());
                runPb.directory(dir);
                runPb.environment().put("LD_LIBRARY_PATH", nativeDir);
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
            } catch (Throwable t) {
                ret.put("exitCode", 1);
                ret.put("output", "[NATIVE ERROR] " + t.getClass().getSimpleName() + ": " + t.getMessage());
                call.resolve(ret);
            }
        }).start();
    }
}
