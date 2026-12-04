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
                File clangBin = new File(nativeDir, "libclang.so");

                if (!clangBin.exists()) {
                    ret.put("exitCode", 1);
                    ret.put("output", "[MISSING] libclang.so not found in " + nativeDir);
                    call.resolve(ret);
                    return;
                }

                List<String> cmd = new ArrayList<>();
                cmd.add(clangBin.getAbsolutePath());
                cmd.add("-x");
                cmd.add("c++");
                cmd.add("-std=c++20");
                cmd.add("-O1");
                cmd.add("--sysroot=" + ndkDir.getAbsolutePath());
                cmd.add("-isystem");
                cmd.add(new File(ndkDir, "include/c++/v1").getAbsolutePath());
                cmd.add("-isystem");
                cmd.add(new File(ndkDir, "include").getAbsolutePath());
                cmd.add("-L" + nativeDir);
                cmd.add("-L" + new File(ndkDir, "lib").getAbsolutePath());
                cmd.add("-fuse-ld=" + new File(nativeDir, "liblld.so").getAbsolutePath());
                cmd.add("-lc++_shared");
                cmd.add(src.getAbsolutePath());
                cmd.add("-o");
                cmd.add(bin.getAbsolutePath());

                ProcessBuilder compPb = new ProcessBuilder(cmd);
                compPb.directory(dir);
                Map<String, String> env = compPb.environment();
                env.put("LD_LIBRARY_PATH", nativeDir);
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
