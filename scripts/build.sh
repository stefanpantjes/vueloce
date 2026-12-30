#!/bin/sh
# Builds the native compiler for all systems, on a Mac with Docker. Needs `mite`: MITE=/path/to/mite scripts/build.sh
# Mite makes C of it, and that is the same for every system.
set -e
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
MITE_C="$work/vueloce.c" MITE_CFLAGS=-O0 "${MITE:-mite}" build compiler/vueloce.mite -o "$work/first"
flags="-std=gnu11 -fstrict-aliasing -w -O3"
for arch in arm64 x86_64; do
  extra=; [ $arch = arm64 ] && extra="-mllvm -aarch64-enable-ccmp=false"
  clang $flags $extra -arch $arch -mmacosx-version-min=13.0 -Wl,-stack_size,0x20000000 "$work/vueloce.c" -o "bin/vueloce-darwin-$(echo $arch | sed s/x86_64/x64/)"
done
for arch in amd64 arm64; do
  extra=; [ $arch = arm64 ] && extra="-mllvm -aarch64-enable-ccmp=false"
  # Static, so that it runs on every Linux, also Alpine
  docker run --rm --platform linux/$arch -v "$work":/w debian:12 sh -c "apt-get update -qq && apt-get install -y -qq --no-install-recommends clang libc6-dev >/dev/null 2>&1 && clang $flags $extra -fsigned-char -pthread -static /w/vueloce.c -lm -o /w/linux-$arch && strip /w/linux-$arch 2>/dev/null || true"
  cp "$work/linux-$arch" "bin/vueloce-linux-$(echo $arch | sed s/amd64/x64/)"
done
ls -l bin
