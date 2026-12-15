#!/usr/bin/env bash
# Put proot (for the phone's Linux box) where the Android build packages it.
#
# proot is built for Android by the Termux project and published as .deb files.
# This downloads proot and the two libraries it links against, checks each
# against the hash in Termux's package index, and writes them under the names
# Android requires of native libraries ("lib*.so", so they're extracted next to
# the app where it may execute them):
#
#   libproot.so          the proot executable
#   libproot-loader.so   proot's loader (PROOT_LOADER points at it)
#   libtalloc.so         proot's dependency (LGPL)
#   libandroid-shmem.so  proot's dependency
#
# The executable's DT_NEEDED entries and RPATH point into Termux's directories;
# patchelf rewrites them to the renamed files next to it.
#
# Needs: curl, dpkg-deb, patchelf, sha256sum.
# Usage: scripts/fetch-proot-android.sh <dest-dir>   (e.g. .../jniLibs/arm64-v8a)
set -euo pipefail

dest="${1:?usage: $0 <dest-dir>}"
base="https://packages.termux.dev/apt/termux-main"
usr="data/data/com.termux/files/usr"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$dest"

curl -fsSL "$base/dists/stable/main/binary-aarch64/Packages" -o "$work/Packages"

# "Filename sha256" of a package in the index.
lookup() {
  awk -v want="$1" '
    $0 == "Package: " want { on = 1; fn = ""; sha = "" ; next }
    on && /^Filename:/     { fn = $2 }
    on && /^SHA256:/       { sha = $2 }
    on && /^$/             { if (fn != "") { print fn, sha; done = 1; exit } on = 0 }
    END { if (!done && on && fn != "") print fn, sha }
  ' "$work/Packages"
}

fetch() {
  local name="$1" fn sha
  read -r fn sha < <(lookup "$name")
  [ -n "${fn:-}" ] || { echo "package $name is not in the Termux index" >&2; exit 1; }
  curl -fsSL "$base/$fn" -o "$work/$name.deb"
  echo "$sha  $work/$name.deb" | sha256sum -c - >&2
  mkdir -p "$work/$name"
  dpkg-deb -x "$work/$name.deb" "$work/$name"
  echo "$name: $fn" >&2
}

for p in proot libtalloc libandroid-shmem; do fetch "$p"; done

# Newest real file for a library (the .so symlinks don't survive the copy).
lib() { find "$work/$1/$usr/lib" -maxdepth 1 -name "$2" ! -type l | sort | tail -n1; }

cp "$work/proot/$usr/bin/proot"                  "$dest/libproot.so"
cp "$work/proot/$usr/libexec/proot/loader"       "$dest/libproot-loader.so"
cp "$(lib libtalloc 'libtalloc.so.*')"           "$dest/libtalloc.so"
cp "$(lib libandroid-shmem 'libandroid-shmem.so*')" "$dest/libandroid-shmem.so"
chmod 755 "$dest"/libproot.so "$dest"/libproot-loader.so "$dest"/libtalloc.so "$dest"/libandroid-shmem.so

patchelf --replace-needed libtalloc.so.2 libtalloc.so --set-rpath '$ORIGIN' "$dest/libproot.so"
patchelf --set-rpath '$ORIGIN' "$dest/libtalloc.so" "$dest/libandroid-shmem.so"

echo "--- $dest" >&2
ls -l "$dest" >&2
for f in libproot.so libtalloc.so libandroid-shmem.so; do
  echo "$f needs: $(readelf -d "$dest/$f" | awk '/NEEDED|RUNPATH|RPATH/{printf "%s ", $NF}')" >&2
done
