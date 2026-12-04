package com.aether.cppide;

import android.content.res.AssetManager;
import android.system.Os;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;

@CapacitorPlugin(name = "CppEngine")
public class CppEnginePlugin extends Plugin {

    private void copyAssetsDir(AssetManager am, String assetPath, File outDir) throws IOException {
        String[] list = am.list(assetPath);
        if (list == null || list.length == 0) {
            File parent = outDir.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            try (InputStream in = am.open(assetPath); OutputStream out = new FileOutputStream(outDir)) {
                byte[] buf = new byte[8192];
                int r;
                while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
            } catch (FileNotFoundException ignored) {}
        } else {
            if (!outDir.exists()) outDir.mkdirs();
            for (String item : list) {
                copyAssetsDir(am, assetPath + "/" + item, new File(outDir, item));
            }
        }
    }

    private void setupSymlinks(File ndkDir, File linkDir, String nativeDir) {
        if (!linkDir.exists()) linkDir.mkdirs();
        File symFile = new File(ndkDir, "symlinks.txt");
        if (!symFile.exists()) return;
        try (BufferedReader br = new BufferedReader(new FileReader(symFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                String[] parts = line.trim().split("=");
                if (parts.length == 2) {
                    File link = new File(linkDir, parts[0]);
                    if (!link.exists()) {
                        try {
                            Os.symlink(new File(nativeDir, parts[1]).getAbsolutePath(), link.getAbsolutePath());
                        } catch (Throwable ignored) {}
                    }
                }
            }
        } catch (IOException ignored) {}
    }

    
    @PluginMethod
    public void checkSyntax(PluginCall call) {
        final String code = call.getString("code", "");
        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir();
                File ndkDir = new File(dir, "ndk");
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File linkDir = new File(dir, "liblinks");
                File clangBin = new File(nativeDir, "libclang_bin.so");
                if (!clangBin.exists() || !new File(ndkDir, ".extracted_final").exists()) {
                    ret.put("output", "");
                    call.resolve(ret);
                    return;
                }
                File src = new File(dir, "lint_tmp.cpp");
                try (FileWriter fw = new FileWriter(src)) { fw.write(code); }
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir;
                String incRoot = new File(ndkDir, "include").getAbsolutePath();
                String resRoot = new File(ndkDir, "clang-res").getAbsolutePath();
                File pchOut = new File(dir, "pch.hpp.pch");
                String pchFlag = pchOut.exists() ? (" -include-pch " + pchOut.getAbsolutePath()) : "";
                String cmd =
                    "mkdir -p " + getContext().getCacheDir().getAbsolutePath() + " && export TMPDIR=" + getContext().getCacheDir().getAbsolutePath() + " LD_LIBRARY_PATH=" + ldPath + "; " +
                    clangBin.getAbsolutePath() +
                    " --target=aarch64-linux-android24 -std=c++20 -fsyntax-only -fno-color-diagnostics" +
                    " -resource-dir=" + resRoot +
                    " --sysroot=" + ndkDir.getAbsolutePath() +
                    " -isystem " + incRoot + "/c++/v1" +
                    " -isystem " + resRoot + "/include" +
                    " -isystem " + incRoot + "/aarch64-linux-android" +
                    " -isystem " + incRoot + pchFlag +
                    " -x c++ " + src.getAbsolutePath() + " 2>&1";
                Process proc = new ProcessBuilder("/system/bin/sh", "-c", cmd).directory(dir).redirectErrorStream(true).start();
                StringBuilder out = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                    String line;
                    while ((line = br.readLine()) != null) out.append(line).append("\n");
                }
                proc.waitFor();
                ret.put("output", out.toString());
                call.resolve(ret);
            } catch (Throwable t) {
                ret.put("output", "");
                call.resolve(ret);
            }
        }).start();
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
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File linkDir = new File(dir, "liblinks");

                File marker = new File(ndkDir, ".extracted_final");
                if (!marker.exists()) {
                    copyAssetsDir(getContext().getAssets(), "ndk", ndkDir);
                    marker.createNewFile();
                }

                // Cache symlinks once per nativeLibraryDir path
                File linkMarker = new File(linkDir, ".links_ready");
                String savedNative = "";
                if (linkMarker.exists()) {
                    try (BufferedReader r = new BufferedReader(new FileReader(linkMarker))) {
                        savedNative = r.readLine();
                    } catch (Throwable ignored) {}
                }
                if (!nativeDir.equals(savedNative)) {
                    setupSymlinks(ndkDir, linkDir, nativeDir);
                    try {
                        File ldLink = new File(linkDir, "ld.lld");
                        if (ldLink.exists()) ldLink.delete();
                        Os.symlink(new File(nativeDir, "liblld_bin.so").getAbsolutePath(), ldLink.getAbsolutePath());
                    } catch (Throwable ignored) {}
                    try (FileWriter fw = new FileWriter(linkMarker)) { fw.write(nativeDir); }
                }

                File clangBin = new File(nativeDir, "libclang_bin.so");
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir;
                String incRoot = new File(ndkDir, "include").getAbsolutePath();
                String libRoot = new File(ndkDir, "lib").getAbsolutePath();
                String resRoot = new File(ndkDir, "clang-res").getAbsolutePath();

                String baseFlags =
                    " --target=aarch64-linux-android24" +
                    " -std=c++20 -O0" +
                    " -resource-dir=" + resRoot +
                    " --sysroot=" + ndkDir.getAbsolutePath() +
                    " -isystem " + incRoot + "/c++/v1" +
                    " -isystem " + resRoot + "/include" +
                    " -isystem " + incRoot + "/aarch64-linux-android" +
                    " -isystem " + incRoot;

                // Build Precompiled Header (PCH) once for instant < 0.4s compiles
                File pchHeader = new File(dir, "pch.hpp");
                File pchOut = new File(dir, "pch.hpp.pch");
                if (!pchOut.exists()) {
                    try (FileWriter fw = new FileWriter(pchHeader)) {
                        fw.write("#include <iostream>\n#include <vector>\n#include <string>\n#include <algorithm>\n#include <cmath>\n#include <map>\n#include <set>\n#include <unordered_map>\n#include <queue>\n#include <stack>\n");
                    }
                    String pchCmd =
                        "mkdir -p " + getContext().getCacheDir().getAbsolutePath() + " && export TMPDIR=" + getContext().getCacheDir().getAbsolutePath() + " LD_LIBRARY_PATH=" + ldPath + "; " +
                        clangBin.getAbsolutePath() + baseFlags +
                        " -x c++-header " + pchHeader.getAbsolutePath() +
                        " -o " + pchOut.getAbsolutePath() + " 2>&1";
                    Process pchProc = new ProcessBuilder("/system/bin/sh", "-c", pchCmd).directory(dir).start();
                    pchProc.waitFor();
                }

                File src = new File(dir, "main.cpp");
                File bin = new File(dir, "app.out");
                try (FileWriter fw = new FileWriter(src)) { fw.write(code); }

                String pchFlag = pchOut.exists() ? (" -include-pch " + pchOut.getAbsolutePath()) : "";
                String shellCmd =
                    "mkdir -p " + getContext().getCacheDir().getAbsolutePath() + " && export TMPDIR=" + getContext().getCacheDir().getAbsolutePath() + " LD_LIBRARY_PATH=" + ldPath + "; " +
                    clangBin.getAbsolutePath() + baseFlags + pchFlag +
                    " -x c++" +
                    " -B" + libRoot + "/aarch64-linux-android" +
                    " -B" + libRoot +
                    " -L" + linkDir.getAbsolutePath() +
                    " -L" + nativeDir +
                    " -L" + libRoot + "/aarch64-linux-android" +
                    " -L" + libRoot +
                    " -L" + resRoot + "/lib/linux" +
                    " -fuse-ld=" + new File(linkDir, "ld.lld").getAbsolutePath() +
                    " -lc++_shared -lm -ldl -lc " +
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

                ProcessBuilder runPb = new ProcessBuilder("/system/bin/linker64", bin.getAbsolutePath());
                runPb.directory(dir);
                runPb.environment().put("LD_LIBRARY_PATH", ldPath);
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
