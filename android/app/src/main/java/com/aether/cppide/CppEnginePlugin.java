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
        try {
            File dir = getContext().getFilesDir();
            File src = new File(dir, "main.cpp");
            File bin = new File(dir, "app.out");
            try (FileWriter fw = new FileWriter(src)) { fw.write(code); }

            // Android 10+ allows executing binaries placed inside nativeLibraryDir
            String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
            File clangBin = new File(nativeDir, "libclang.so");

            JSObject ret = new JSObject();
            if (!clangBin.exists()) {
                ret.put("output", "[SETUP] Native ARM64 libclang.so not bundled yet.\nPath: " + clangBin.getAbsolutePath());
                call.resolve(ret);
                return;
            }

            ProcessBuilder pb = new ProcessBuilder(clangBin.getAbsolutePath(), "-std=c++20", src.getAbsolutePath(), "-o", bin.getAbsolutePath());
            pb.redirectErrorStream(true);
            Process p = pb.start();
            StringBuilder out = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) out.append(line).append("\n");
            }
            int exit = p.waitFor();
            ret.put("exitCode", exit);
            ret.put("output", out.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
