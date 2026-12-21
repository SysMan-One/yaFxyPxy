#!/bin/sh
# Packs the extension into <out>/yafxypxy-<version>.xpi (default out: ~/Scratch/build/yaFxyPxy).
set -e
src=$(cd "$(dirname "$0")" && pwd)
out=${1:-$HOME/Scratch/build/yaFxyPxy}
ver=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$src/manifest.json")
mkdir -p "$out"
rm -f "$out/yafxypxy-$ver.xpi"
(cd "$src" && zip -qr "$out/yafxypxy-$ver.xpi" manifest.json background.js lib popup options log icons _locales LICENSE NOTICE)
echo "$out/yafxypxy-$ver.xpi"
