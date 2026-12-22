#!/usr/bin/env bash
# Put proot (for the phone's Linux box) where the Android build packages it.
#
# proot is built for Android by the Termux project and published as .deb files.
# This downloads proot and the two libraries it links against, checks each
# against a sha256 pinned in this script, and writes them under the names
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

# Pinned packages: "name version sha256 pool-filename". Versions do not float
# and the hashes are fixed here, not read from the (unsigned) index on the same
# host. To upgrade, download the new .deb, check it, and bump these lines.
PINS="
proot 5.1.107.105 da329490a50b9708d3be17357013cb3cd1c20b84c1849b51d437cb19ea2b1439 pool/main/p/proot/proot_5.1.107.105_aarch64.deb
libtalloc 2.6.0 9e1a28ccd53d96cf3f45ee51275f006f642cada4ee551dc38a1a96d4978d753d pool/main/libt/libtalloc/libtalloc_2.6.0_aarch64.deb
libandroid-shmem 0.7 0da3a24d558b93c92bcf8d611e0826a99ff96e396b148e6cdf33b47c47c57ff6 pool/main/liba/libandroid-shmem/libandroid-shmem_0.7_aarch64.deb
"

fetch() {
  local name="$1" ver="$2" sha="$3" fn="$4"
  if ! curl -fsSL "$base/$fn" -o "$work/$name.deb"; then
    echo "could not download pinned $name $ver ($base/$fn)." >&2
    echo "Termux may have removed that version from its pool: a maintainer must bump the PINS in $0 (version, sha256, filename)." >&2
    exit 1
  fi
  echo "$sha  $work/$name.deb" | sha256sum -c - >&2
  mkdir -p "$work/$name"
  dpkg-deb -x "$work/$name.deb" "$work/$name"
  echo "$name $ver: $fn" >&2
}

while read -r name ver sha fn; do
  [ -n "$name" ] || continue
  fetch "$name" "$ver" "$sha" "$fn"
done <<< "$PINS"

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
