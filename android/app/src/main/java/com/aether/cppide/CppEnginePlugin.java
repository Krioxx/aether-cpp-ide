package com.aether.cppide;

import android.content.res.AssetManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.util.*;

@CapacitorPlugin(name = "CppEngine")
public class CppEnginePlugin extends Plugin {

    private void copyAssetsDir(AssetManager am, String assetPath, File outDir) throws IOException {
        String[] list = am.list(assetPath);
        if (list == null || list.length == 0) {
            try (InputStream in = am.open(assetPath); OutputStream out = new FileOutputStream(outDir)) {
                byte[] buf = new byte[8192];
                int r;
                while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
            }
        } else {
            if (!outDir.exists()) outDir.mkdirs();
            for (String item : list) {
                copyAssetsDir(am, assetPath + "/" + item, new File(outDir, item));
            }
        }
    }

    @PluginMethod
    public void compileAndRun(PluginCall call) {
        final String code = call.getString("code", "");
        final String stdinData = call.getString("stdin", "");

        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir();
                File ndkDir = new File(dir, "ndk");
                File marker = new File(ndkDir, ".extracted");
                if (!marker.exists()) {
                    copyAssetsDir(getContext().getAssets(), "ndk", ndkDir);
                    marker.createNewFile();
                }

                File src = new File(dir, "main.cpp");
                File bin = new File(dir, "app.out");
                try (FileWriter fw = new FileWriter(src)) { fw.write(code); }

                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File clangBin = new File(nativeDir, "libclang_bin.so");

                String shellCmd =
                    "export LD_LIBRARY_PATH=" + nativeDir + ":$LD_LIBRARY_PATH; " +
                    "echo '=== CLANG VERSION ==='; " +
                    clangBin.getAbsolutePath() + " --version 2>&1; " +
                    "echo 'VER_EXIT='$?; " +
                    "echo '=== COMPILE ==='; " +
                    clangBin.getAbsolutePath() +
                    " -x c++ -std=c++20 -O1" +
                    " --sysroot=" + ndkDir.getAbsolutePath() +
                    " -isystem " + new File(ndkDir, "include/c++/v1").getAbsolutePath() +
                    " -isystem " + new File(ndkDir, "include").getAbsolutePath() +
                    " -L" + nativeDir +
                    " -L" + new File(ndkDir, "lib").getAbsolutePath() +
                    " -fuse-ld=" + new File(nativeDir, "liblld_bin.so").getAbsolutePath() +
                    " -lc++_shared " +
                    src.getAbsolutePath() + " -o " + bin.getAbsolutePath() + " 2>&1";

                ProcessBuilder compPb = new ProcessBuilder("/system/bin/sh", "-c", shellCmd);
                compPb.directory(dir);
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
                    ret.put("output", out.toString() + "\n[COMPILE EXIT] " + compExit);
                    call.resolve(ret);
                    return;
                }

                bin.setExecutable(true);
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
