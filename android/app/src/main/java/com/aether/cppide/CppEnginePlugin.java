package com.aether.cppide;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.system.Os;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

@CapacitorPlugin(name = "CppEngine")
public class CppEnginePlugin extends Plugin {
    private Process activeProcess = null;
    private BufferedWriter activeStdin = null;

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
            for (String item : list) copyAssetsDir(am, assetPath + "/" + item, new File(outDir, item));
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
                        try { Os.symlink(new File(nativeDir, parts[1]).getAbsolutePath(), link.getAbsolutePath()); } catch (Throwable ignored) {}
                    }
                }
            }
        } catch (IOException ignored) {}
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) for (File c : children) deleteRecursive(c);
        }
        f.delete();
    }

    private List<File> writeWorkspaceFiles(File wsDir, JSObject filesObj, String fallbackCode, String activeFile) throws IOException {
        deleteRecursive(wsDir);
        wsDir.mkdirs();
        List<File> written = new ArrayList<>();
        if (filesObj != null && filesObj.length() > 0) {
            Iterator<String> keys = filesObj.keys();
            while (keys.hasNext()) {
                String rel = keys.next();
                String cleanRel = rel.replaceAll("^/+", "");
                if (cleanRel.isEmpty() || cleanRel.contains("..")) continue;
                File out = new File(wsDir, cleanRel);
                if (out.getParentFile() != null) out.getParentFile().mkdirs();
                try (FileWriter fw = new FileWriter(out)) { fw.write(filesObj.getString(rel, "")); }
                written.add(out);
            }
        }
        if (written.isEmpty()) {
            File out = new File(wsDir, (activeFile != null && !activeFile.isEmpty()) ? activeFile : "main.cpp");
            if (out.getParentFile() != null) out.getParentFile().mkdirs();
            try (FileWriter fw = new FileWriter(out)) { fw.write(fallbackCode != null ? fallbackCode : ""); }
            written.add(out);
        }
        return written;
    }

    private String ensureToolchain(File dir, File ndkDir, String nativeDir, File linkDir) throws Exception {
        File cacheDir = getContext().getCacheDir();
        if (!cacheDir.exists()) cacheDir.mkdirs();
        File marker = new File(ndkDir, ".extracted_final");
        if (!marker.exists()) { copyAssetsDir(getContext().getAssets(), "ndk", ndkDir); marker.createNewFile(); }
        File linkMarker = new File(linkDir, ".links_ready");
        String savedNative = linkMarker.exists() ? readFileText(linkMarker).trim() : "";
        if (!nativeDir.equals(savedNative)) {
            setupSymlinks(ndkDir, linkDir, nativeDir);
            try {
                File ldLink = new File(linkDir, "ld.lld");
                if (ldLink.exists()) ldLink.delete();
                Os.symlink(new File(nativeDir, "liblld_bin.so").getAbsolutePath(), ldLink.getAbsolutePath());
            } catch (Throwable ignored) {}
            try (FileWriter fw = new FileWriter(linkMarker)) { fw.write(nativeDir); }
        }
        String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir;
        String incRoot = new File(ndkDir, "include").getAbsolutePath();
        String resRoot = new File(ndkDir, "clang-res").getAbsolutePath();
        File clangBin = new File(nativeDir, "libclang_bin.so");
        String baseFlags = " --target=aarch64-linux-android24 -std=c++20 -O0 -resource-dir=" + resRoot + " --sysroot=" + ndkDir.getAbsolutePath() + " -isystem " + incRoot + "/c++/v1 -isystem " + resRoot + "/include -isystem " + incRoot + "/aarch64-linux-android -isystem " + incRoot;
        File pchHeader = new File(dir, "pch.hpp");
        File pchOut = new File(dir, "pch.hpp.pch");
        if (!pchOut.exists()) {
            try (FileWriter fw = new FileWriter(pchHeader)) { fw.write("#include <iostream>\n#include <vector>\n#include <string>\n#include <algorithm>\n#include <cmath>\n#include <map>\n#include <set>\n#include <unordered_map>\n#include <queue>\n#include <stack>\n"); }
            String pchCmd = "export TMPDIR=" + cacheDir.getAbsolutePath() + " LD_LIBRARY_PATH=" + ldPath + "; " + clangBin.getAbsolutePath() + baseFlags + " -x c++-header " + pchHeader.getAbsolutePath() + " -o " + pchOut.getAbsolutePath() + " 2>&1";
            new ProcessBuilder("/system/bin/sh", "-c", pchCmd).directory(dir).start().waitFor();
        }
        return baseFlags + (pchOut.exists() ? (" -include-pch " + pchOut.getAbsolutePath()) : "");
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "onFolderPicked");
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Folder selection cancelled");
            return;
        }
        Uri treeUri = result.getData().getData();
        new Thread(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                try { cr.takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Throwable ignored) {}
                String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                JSObject filesObj = new JSObject();
                JSArray treeArr = new JSArray();
                walkDocumentTree(cr, treeUri, rootDocId, "", filesObj, treeArr);
                JSObject res = new JSObject();
                res.put("files", filesObj);
                res.put("tree", treeArr);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject("Failed to read folder: " + t.getMessage());
            }
        }).start();
    }

    private void walkDocumentTree(ContentResolver cr, Uri treeUri, String parentDocId, String prefix, JSObject filesObj, JSArray treeArr) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE };
        try (Cursor c = cr.query(childrenUri, proj, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String docId = c.getString(0), name = c.getString(1), mime = c.getString(2);
                if (name == null || name.startsWith(".")) continue;
                String rel = prefix.isEmpty() ? name : (prefix + "/" + name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    JSArray subArr = new JSArray();
                    walkDocumentTree(cr, treeUri, docId, rel, filesObj, subArr);
                    if (subArr.length() > 0) {
                        JSObject fn = new JSObject();
                        fn.put("name", name); fn.put("path", rel); fn.put("kind", "folder"); fn.put("children", subArr);
                        treeArr.put(fn);
                    }
                } else if (name.matches("(?i).*\\.(cpp|cc|cxx|c|hpp|hh|hxx|h|txt|md|json)$")) {
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    try (InputStream in = cr.openInputStream(docUri)) {
                        if (in != null) {
                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            byte[] buf = new byte[4096]; int r;
                            while ((r = in.read(buf)) != -1) baos.write(buf, 0, r);
                            filesObj.put(rel, baos.toString("UTF-8"));
                            JSObject fn = new JSObject();
                            fn.put("name", name); fn.put("path", rel); fn.put("kind", "file");
                            treeArr.put(fn);
                        }
                    } catch (Throwable ignored) {}
                }
            }
        }
    }

    @PluginMethod
    public void checkSyntax(PluginCall call) {
        final String code = call.getString("code", ""), activeFile = call.getString("activeFile", "main.cpp");
        final JSObject filesObj = call.getObject("files", null);
        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir(), ndkDir = new File(dir, "ndk"), linkDir = new File(dir, "liblinks");
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File clangBin = new File(nativeDir, "libclang_bin.so");
                if (!clangBin.exists() || !new File(ndkDir, ".extracted_final").exists()) { ret.put("output", ""); call.resolve(ret); return; }
                File lintWs = new File(dir, "lint_ws");
                writeWorkspaceFiles(lintWs, filesObj, code, activeFile);
                File targetFile = new File(lintWs, activeFile.replaceAll("^/+", ""));
                if (!targetFile.exists()) { targetFile = new File(lintWs, "main.cpp"); try (FileWriter fw = new FileWriter(targetFile)) { fw.write(code); } }
                String flags = ensureToolchain(dir, ndkDir, nativeDir, linkDir);
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir, cachePath = getContext().getCacheDir().getAbsolutePath();
                String cmd = "export TMPDIR=" + cachePath + " LD_LIBRARY_PATH=" + ldPath + "; " + clangBin.getAbsolutePath() + flags + " -fsyntax-only -fno-color-diagnostics -I" + lintWs.getAbsolutePath() + " -x c++ " + targetFile.getAbsolutePath() + " 2>&1";
                Process proc = new ProcessBuilder("/system/bin/sh", "-c", cmd).directory(lintWs).redirectErrorStream(true).start();
                StringBuilder out = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream()))) { String line; while ((line = br.readLine()) != null) out.append(line).append("\n"); }
                proc.waitFor();
                ret.put("output", out.toString()); call.resolve(ret);
            } catch (Throwable t) { ret.put("output", ""); call.resolve(ret); }
        }).start();
    }

    @PluginMethod
    public void compileAndRun(PluginCall call) {
        final String code = call.getString("code", ""), activeFile = call.getString("activeFile", "main.cpp");
        final JSObject filesObj = call.getObject("files", null);
        stopActiveProcess();
        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir(), ndkDir = new File(dir, "ndk"), linkDir = new File(dir, "liblinks");
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                String flags = ensureToolchain(dir, ndkDir, nativeDir, linkDir);
                File wsDir = new File(dir, "workspace");
                List<File> allFiles = writeWorkspaceFiles(wsDir, filesObj, code, activeFile);
                File activeTarget = new File(wsDir, activeFile.replaceAll("^/+", ""));
                List<File> sourcesToCompile = new ArrayList<>();
                if (activeTarget.exists() && activeTarget.getName().matches("(?i).*\\.(cpp|cc|cxx|c)$")) sourcesToCompile.add(activeTarget);
                for (File f : allFiles) {
                    if (!f.equals(activeTarget) && f.getName().matches("(?i).*\\.(cpp|cc|cxx|c)$") && !readFileText(f).matches("(?s).*\\bint\\s+main\\s*\\(.*")) sourcesToCompile.add(f);
                }
                if (sourcesToCompile.isEmpty()) { File fb = new File(wsDir, "main.cpp"); try (FileWriter fw = new FileWriter(fb)) { fw.write(code); } sourcesToCompile.add(fb); }
                StringBuilder srcArgs = new StringBuilder();
                for (File s : sourcesToCompile) srcArgs.append(" \"").append(s.getAbsolutePath()).append("\"");
                File clangBin = new File(nativeDir, "libclang_bin.so"), bin = new File(dir, "app.out");
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir, libRoot = new File(ndkDir, "lib").getAbsolutePath(), resRoot = new File(ndkDir, "clang-res").getAbsolutePath(), cachePath = getContext().getCacheDir().getAbsolutePath();
                String shellCmd = "export TMPDIR=" + cachePath + " LD_LIBRARY_PATH=" + ldPath + "; " + clangBin.getAbsolutePath() + flags + " -I" + wsDir.getAbsolutePath() + " -B" + libRoot + "/aarch64-linux-android -B" + libRoot + " -L" + linkDir.getAbsolutePath() + " -L" + nativeDir + " -L" + libRoot + "/aarch64-linux-android -L" + libRoot + " -L" + resRoot + "/lib/linux -fuse-ld=" + new File(linkDir, "ld.lld").getAbsolutePath() + " -lc++_shared -lm -ldl -lc " + srcArgs.toString() + " -o \"" + bin.getAbsolutePath() + "\" 2>&1";
                Process compProc = new ProcessBuilder("/system/bin/sh", "-c", shellCmd).directory(wsDir).redirectErrorStream(true).start();
                StringBuilder compOut = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(compProc.getInputStream()))) { String line; while ((line = br.readLine()) != null) compOut.append(line).append("\n"); }
                int compExit = compProc.waitFor();
                if (compExit != 0) { ret.put("started", false); ret.put("exitCode", compExit); ret.put("output", compOut.toString() + "\n[COMPILE EXIT] " + compExit); call.resolve(ret); return; }
                ProcessBuilder runPb = new ProcessBuilder("/system/bin/linker64", bin.getAbsolutePath());
                runPb.directory(wsDir); runPb.environment().put("LD_LIBRARY_PATH", ldPath); runPb.environment().put("TMPDIR", cachePath); runPb.redirectErrorStream(true);
                Process runProc = runPb.start();
                activeProcess = runProc;
                activeStdin = new BufferedWriter(new OutputStreamWriter(runProc.getOutputStream(), StandardCharsets.UTF_8));
                ret.put("started", true); ret.put("exitCode", 0); ret.put("output", ""); call.resolve(ret);
                InputStream is = runProc.getInputStream();
                byte[] buf = new byte[1024]; int n;
                while ((n = is.read(buf)) != -1) { JSObject ev = new JSObject(); ev.put("text", new String(buf, 0, n, StandardCharsets.UTF_8)); notifyListeners("procOutput", ev); }
                int runExit = runProc.waitFor();
                stopActiveProcess();
                JSObject doneEv = new JSObject(); doneEv.put("exitCode", runExit); notifyListeners("procDone", doneEv);
            } catch (Throwable t) { stopActiveProcess(); ret.put("started", false); ret.put("exitCode", 1); ret.put("output", "[NATIVE ERROR] " + t.getClass().getSimpleName() + ": " + t.getMessage()); call.resolve(ret); }
        }).start();
    }

    @PluginMethod
    public void sendStdin(PluginCall call) {
        try {
            if (activeStdin != null) { activeStdin.write(call.getString("line", "")); activeStdin.newLine(); activeStdin.flush(); }
            call.resolve();
        } catch (Throwable t) { call.reject("Stdin failed: " + t.getMessage()); }
    }

    @PluginMethod
    public void killProcess(PluginCall call) {
        stopActiveProcess();
        JSObject doneEv = new JSObject(); doneEv.put("exitCode", 130); notifyListeners("procDone", doneEv);
        call.resolve();
    }

    private synchronized void stopActiveProcess() {
        try { if (activeStdin != null) activeStdin.close(); } catch (Throwable ignored) {}
        activeStdin = null;
        try { if (activeProcess != null) activeProcess.destroyForcibly(); } catch (Throwable ignored) {}
        activeProcess = null;
    }

    private String readFileText(File f) {
        try (BufferedReader br = new BufferedReader(new FileReader(f))) {
            StringBuilder sb = new StringBuilder(); String l;
            while ((l = br.readLine()) != null) sb.append(l).append("\n");
            return sb.toString();
        } catch (Throwable t) { return ""; }
    }
}

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "onFolderPicked");
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Folder selection cancelled");
            return;
        }
        Uri treeUri = result.getData().getData();
        new Thread(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                try { cr.takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Throwable ignored) {}
                String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                JSObject filesObj = new JSObject();
                JSArray treeArr = new JSArray();
                walkDocumentTree(cr, treeUri, rootDocId, "", filesObj, treeArr);
                JSObject res = new JSObject();
                res.put("files", filesObj);
                res.put("tree", treeArr);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject("Failed to read folder: " + t.getMessage());
            }
        }).start();
    }

    private void walkDocumentTree(ContentResolver cr, Uri treeUri, String parentDocId, String prefix, JSObject filesObj, JSArray treeArr) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE };
        try (Cursor c = cr.query(childrenUri, proj, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String docId = c.getString(0), name = c.getString(1), mime = c.getString(2);
                if (name == null || name.startsWith(".")) continue;
                String rel = prefix.isEmpty() ? name : (prefix + "/" + name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    JSArray subArr = new JSArray();
                    walkDocumentTree(cr, treeUri, docId, rel, filesObj, subArr);
                    if (subArr.length() > 0) {
                        JSObject fn = new JSObject();
                        fn.put("name", name); fn.put("path", rel); fn.put("kind", "folder"); fn.put("children", subArr);
                        treeArr.put(fn);
                    }
                } else if (name.matches("(?i).*\\.(cpp|cc|cxx|c|hpp|hh|hxx|h|txt|md|json)$")) {
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    try (InputStream in = cr.openInputStream(docUri)) {
                        if (in != null) {
                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            byte[] buf = new byte[4096]; int r;
                            while ((r = in.read(buf)) != -1) baos.write(buf, 0, r);
                            filesObj.put(rel, baos.toString("UTF-8"));
                            JSObject fn = new JSObject();
                            fn.put("name", name); fn.put("path", rel); fn.put("kind", "file");
                            treeArr.put(fn);
                        }
                    } catch (Throwable ignored) {}
                }
            }
        }
    }

    @PluginMethod
    public void checkSyntax(PluginCall call) {
        final String code = call.getString("code", ""), activeFile = call.getString("activeFile", "main.cpp");
        final JSObject filesObj = call.getObject("files", null);
        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir(), ndkDir = new File(dir, "ndk"), linkDir = new File(dir, "liblinks");
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                File clangBin = new File(nativeDir, "libclang_bin.so");
                if (!clangBin.exists() || !new File(ndkDir, ".extracted_final").exists()) { ret.put("output", ""); call.resolve(ret); return; }
                File lintWs = new File(dir, "lint_ws");
                writeWorkspaceFiles(lintWs, filesObj, code, activeFile);
                File targetFile = new File(lintWs, activeFile.replaceAll("^/+", ""));
                if (!targetFile.exists()) { targetFile = new File(lintWs, "main.cpp"); try (FileWriter fw = new FileWriter(targetFile)) { fw.write(code); } }
                String flags = ensureToolchain(dir, ndkDir, nativeDir, linkDir);
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir, cachePath = getContext().getCacheDir().getAbsolutePath();
                String cmd = "export TMPDIR=" + cachePath + " LD_LIBRARY_PATH=" + ldPath + "; " + clangBin.getAbsolutePath() + flags + " -fsyntax-only -fno-color-diagnostics -I" + lintWs.getAbsolutePath() + " -x c++ " + targetFile.getAbsolutePath() + " 2>&1";
                Process proc = new ProcessBuilder("/system/bin/sh", "-c", cmd).directory(lintWs).redirectErrorStream(true).start();
                StringBuilder out = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream()))) { String line; while ((line = br.readLine()) != null) out.append(line).append("\n"); }
                proc.waitFor();
                ret.put("output", out.toString()); call.resolve(ret);
            } catch (Throwable t) { ret.put("output", ""); call.resolve(ret); }
        }).start();
    }

    @PluginMethod
    public void compileAndRun(PluginCall call) {
        final String code = call.getString("code", ""), activeFile = call.getString("activeFile", "main.cpp");
        final JSObject filesObj = call.getObject("files", null);
        stopActiveProcess();
        new Thread(() -> {
            JSObject ret = new JSObject();
            try {
                File dir = getContext().getFilesDir(), ndkDir = new File(dir, "ndk"), linkDir = new File(dir, "liblinks");
                String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
                String flags = ensureToolchain(dir, ndkDir, nativeDir, linkDir);
                File wsDir = new File(dir, "workspace");
                List<File> allFiles = writeWorkspaceFiles(wsDir, filesObj, code, activeFile);
                File activeTarget = new File(wsDir, activeFile.replaceAll("^/+", ""));
                List<File> sourcesToCompile = new ArrayList<>();
                if (activeTarget.exists() && activeTarget.getName().matches("(?i).*\\.(cpp|cc|cxx|c)$")) sourcesToCompile.add(activeTarget);
                for (File f : allFiles) {
                    if (!f.equals(activeTarget) && f.getName().matches("(?i).*\\.(cpp|cc|cxx|c)$") && !readFileText(f).matches("(?s).*\\bint\\s+main\\s*\\(.*")) sourcesToCompile.add(f);
                }
                if (sourcesToCompile.isEmpty()) { File fb = new File(wsDir, "main.cpp"); try (FileWriter fw = new FileWriter(fb)) { fw.write(code); } sourcesToCompile.add(fb); }
                StringBuilder srcArgs = new StringBuilder();
                for (File s : sourcesToCompile) srcArgs.append(" \"").append(s.getAbsolutePath()).append("\"");
                File clangBin = new File(nativeDir, "libclang_bin.so"), bin = new File(dir, "app.out");
                String ldPath = linkDir.getAbsolutePath() + ":" + nativeDir, libRoot = new File(ndkDir, "lib").getAbsolutePath(), resRoot = new File(ndkDir, "clang-res").getAbsolutePath(), cachePath = getContext().getCacheDir().getAbsolutePath();
                String shellCmd = "export TMPDIR=" + cachePath + " LD_LIBRARY_PATH=" + ldPath + "; " + clangBin.getAbsolutePath() + flags + " -I" + wsDir.getAbsolutePath() + " -B" + libRoot + "/aarch64-linux-android -B" + libRoot + " -L" + linkDir.getAbsolutePath() + " -L" + nativeDir + " -L" + libRoot + "/aarch64-linux-android -L" + libRoot + " -L" + resRoot + "/lib/linux -fuse-ld=" + new File(linkDir, "ld.lld").getAbsolutePath() + " -lc++_shared -lm -ldl -lc " + srcArgs.toString() + " -o \"" + bin.getAbsolutePath() + "\" 2>&1";
                Process compProc = new ProcessBuilder("/system/bin/sh", "-c", shellCmd).directory(wsDir).redirectErrorStream(true).start();
                StringBuilder compOut = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(compProc.getInputStream()))) { String line; while ((line = br.readLine()) != null) compOut.append(line).append("\n"); }
                int compExit = compProc.waitFor();
                if (compExit != 0) { ret.put("started", false); ret.put("exitCode", compExit); ret.put("output", compOut.toString() + "\n[COMPILE EXIT] " + compExit); call.resolve(ret); return; }
                ProcessBuilder runPb = new ProcessBuilder("/system/bin/linker64", bin.getAbsolutePath());
                runPb.directory(wsDir); runPb.environment().put("LD_LIBRARY_PATH", ldPath); runPb.environment().put("TMPDIR", cachePath); runPb.redirectErrorStream(true);
                Process runProc = runPb.start();
                activeProcess = runProc;
                activeStdin = new BufferedWriter(new OutputStreamWriter(runProc.getOutputStream(), StandardCharsets.UTF_8));
                ret.put("started", true); ret.put("exitCode", 0); ret.put("output", ""); call.resolve(ret);
                InputStream is = runProc.getInputStream();
                byte[] buf = new byte[1024]; int n;
                while ((n = is.read(buf)) != -1) { JSObject ev = new JSObject(); ev.put("text", new String(buf, 0, n, StandardCharsets.UTF_8)); notifyListeners("procOutput", ev); }
                int runExit = runProc.waitFor();
                stopActiveProcess();
                JSObject doneEv = new JSObject(); doneEv.put("exitCode", runExit); notifyListeners("procDone", doneEv);
            } catch (Throwable t) { stopActiveProcess(); ret.put("started", false); ret.put("exitCode", 1); ret.put("output", "[NATIVE ERROR] " + t.getClass().getSimpleName() + ": " + t.getMessage()); call.resolve(ret); }
        }).start();
    }

    @PluginMethod
    public void sendStdin(PluginCall call) {
        try {
            if (activeStdin != null) { activeStdin.write(call.getString("line", "")); activeStdin.newLine(); activeStdin.flush(); }
            call.resolve();
        } catch (Throwable t) { call.reject("Stdin failed: " + t.getMessage()); }
    }

    @PluginMethod
    public void killProcess(PluginCall call) {
        stopActiveProcess();
        JSObject doneEv = new JSObject(); doneEv.put("exitCode", 130); notifyListeners("procDone", doneEv);
        call.resolve();
    }

    private synchronized void stopActiveProcess() {
        try { if (activeStdin != null) activeStdin.close(); } catch (Throwable ignored) {}
        activeStdin = null;
        try { if (activeProcess != null) activeProcess.destroyForcibly(); } catch (Throwable ignored) {}
        activeProcess = null;
    }

    private String readFileText(File f) {
        try (BufferedReader br = new BufferedReader(new FileReader(f))) {
            StringBuilder sb = new StringBuilder(); String l;
            while ((l = br.readLine()) != null) sb.append(l).append("\n");
            return sb.toString();
        } catch (Throwable t) { return ""; }
    }
}
