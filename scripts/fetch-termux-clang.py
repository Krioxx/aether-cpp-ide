import os, re, urllib.request, subprocess, shutil
from collections import deque

MIRRORS = [
    "https://packages-cf.termux.dev/apt/termux-main/",
    "https://packages.termux.dev/apt/termux-main/",
    "https://grimler.se/termux/termux-main/",
]
HEADERS = {"User-Agent": "Debian APT-HTTP/1.3 (2.6.1) non-interactive"}
ROOT_PKGS = ["clang", "lld", "libllvm", "libc++", "ndk-sysroot", "libcompiler-rt"]

os.makedirs("/tmp/tmx-debs", exist_ok=True)
os.makedirs("/tmp/tmx-root", exist_ok=True)

def fetch_bytes(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()

BASE, data = None, None
for m in MIRRORS:
    try:
        print(f"Trying mirror: {m}")
        data = fetch_bytes(m + "dists/stable/main/binary-aarch64/Packages").decode("utf-8", errors="ignore")
        BASE = m
        break
    except Exception as e:
        print(f"Mirror failed ({m}): {e}")

if not BASE or not data:
    raise RuntimeError("All Termux mirrors failed!")

pkg_map, dep_map = {}, {}
cur_pkg = None
for line in data.splitlines():
    if line.startswith("Package: "):
        cur_pkg = line.split(": ", 1)[1].strip()
    elif line.startswith("Filename: ") and cur_pkg:
        pkg_map[cur_pkg] = line.split(": ", 1)[1].strip()
    elif line.startswith("Depends: ") and cur_pkg:
        deps = []
        for part in line.split(": ", 1)[1].split(","):
            name = part.split("|")[0].strip()
            name = re.sub(r"\s*\(.*?\)", "", name).strip()
            if name:
                deps.append(name)
        dep_map[cur_pkg] = deps

to_fetch, seen, q = [], set(), deque(ROOT_PKGS)
while q:
    p = q.popleft()
    if p in seen or p not in pkg_map:
        continue
    seen.add(p)
    to_fetch.append(p)
    for d in dep_map.get(p, []):
        if d not in seen:
            q.append(d)

print(f"Resolved {len(to_fetch)} packages: {to_fetch}")
for p in to_fetch:
    url = BASE + pkg_map[p]
    out = f"/tmp/tmx-debs/{p}.deb"
    with open(out, "wb") as f:
        f.write(fetch_bytes(url))
    subprocess.run(["dpkg-deb", "-x", out, "/tmp/tmx-root"], check=True)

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

for name in ["clang-21", "clang-20", "clang-19", "clang++", "clang"]:
    p = os.path.join(bin_dir, name)
    if os.path.exists(p):
        copy_real(p, os.path.join(jni_dir, "libclang_bin.so"))
        break

for name in ["lld", "ld.lld"]:
    p = os.path.join(bin_dir, name)
    if os.path.exists(p):
        copy_real(p, os.path.join(jni_dir, "liblld_bin.so"))
        break

symlinks = set()
if os.path.isdir(lib_dir):
    for f in os.listdir(lib_dir):
        full = os.path.join(lib_dir, f)
        if f.endswith(".so") or ".so." in f:
            real = os.path.realpath(full)
            if os.path.isfile(real):
                target_name = f if f.endswith(".so") else f.split(".so.")[0] + ".so"
                shutil.copy2(real, os.path.join(jni_dir, target_name))
                if f != target_name:
                    symlinks.add(f"{f}={target_name}")

with open(os.path.join(ndk_dir, "symlinks.txt"), "w") as sf:
    for line in sorted(symlinks):
        sf.write(line + "\n")

if os.path.isdir(inc_dir):
    shutil.copytree(inc_dir, os.path.join(ndk_dir, "include"), dirs_exist_ok=True)

if os.path.isdir(lib_dir):
    os.makedirs(os.path.join(ndk_dir, "lib"), exist_ok=True)
    for f in os.listdir(lib_dir):
        if f.endswith((".o", ".a")):
            shutil.copy2(os.path.join(lib_dir, f), os.path.join(ndk_dir, "lib", f))

clang_lib_root = os.path.join(lib_dir, "clang")
if os.path.isdir(clang_lib_root):
    for ver in sorted(os.listdir(clang_lib_root), reverse=True):
        ver_path = os.path.join(clang_lib_root, ver)
        if os.path.isdir(ver_path):
            shutil.copytree(ver_path, os.path.join(ndk_dir, "clang-res"), dirs_exist_ok=True)
            print(f"Copied clang resource dir: {ver_path}")
            break
