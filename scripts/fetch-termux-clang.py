import os, urllib.request, subprocess, shutil

BASE = "https://packages-cf.termux.dev/apt/termux-main/"
INDEX_URL = BASE + "dists/stable/main/binary-aarch64/Packages"
PKGS = ["clang", "lld", "libllvm", "libc++", "ndk-sysroot", "libcompiler-rt", "zlib", "zstd", "libxml2", "libffi"]

os.makedirs("/tmp/tmx-debs", exist_ok=True)
os.makedirs("/tmp/tmx-root", exist_ok=True)

print("Downloading Termux aarch64 Packages index...")
data = urllib.request.urlopen(INDEX_URL).read().decode("utf-8", errors="ignore")

pkg_map = {}
cur_pkg = None
for line in data.splitlines():
    if line.startswith("Package: "):
        cur_pkg = line.split(": ", 1)[1].strip()
    elif line.startswith("Filename: ") and cur_pkg:
        pkg_map[cur_pkg] = line.split(": ", 1)[1].strip()

for p in PKGS:
    if p in pkg_map:
        url = BASE + pkg_map[p]
        out = f"/tmp/tmx-debs/{p}.deb"
        print(f"Fetching {p} -> {url}")
        urllib.request.urlretrieve(url, out)
        subprocess.run(["dpkg-deb", "-x", out, "/tmp/tmx-root"], check=True)
    else:
        print(f"[WARN] {p} not found in index")

jni_dir = "android/app/src/main/jniLibs/arm64-v8a"
ndk_dir = "android/app/src/main/assets/ndk"
os.makedirs(jni_dir, exist_ok=True)
os.makedirs(ndk_dir, exist_ok=True)

usr = "/tmp/tmx-root/data/data/com.termux/files/usr"
bin_dir = os.path.join(usr, "bin")
lib_dir = os.path.join(usr, "lib")
inc_dir = os.path.join(usr, "include")

def copy_real(src, dst):
    real = os.path.realpath(src)
    if os.path.isfile(real):
        shutil.copy2(real, dst)
        os.chmod(dst, 0o755)
        print(f"Copied {real} -> {dst}")

for name in ["clang-20", "clang-19", "clang-21", "clang++", "clang"]:
    p = os.path.join(bin_dir, name)
    if os.path.exists(p):
        copy_real(p, os.path.join(jni_dir, "libclang.so"))
        break

for name in ["lld", "ld.lld"]:
    p = os.path.join(bin_dir, name)
    if os.path.exists(p):
        copy_real(p, os.path.join(jni_dir, "liblld.so"))
        break

if os.path.isdir(lib_dir):
    for f in os.listdir(lib_dir):
        full = os.path.join(lib_dir, f)
        if f.endswith(".so") or ".so." in f:
            real = os.path.realpath(full)
            if os.path.isfile(real):
                target_name = f if f.endswith(".so") else f.split(".so")[0] + ".so"
                shutil.copy2(real, os.path.join(jni_dir, target_name))

if os.path.isdir(inc_dir):
    shutil.copytree(inc_dir, os.path.join(ndk_dir, "include"), dirs_exist_ok=True)

if os.path.isdir(lib_dir):
    os.makedirs(os.path.join(ndk_dir, "lib"), exist_ok=True)
    for f in os.listdir(lib_dir):
        if f.endswith((".o", ".a")):
            shutil.copy2(os.path.join(lib_dir, f), os.path.join(ndk_dir, "lib", f))
