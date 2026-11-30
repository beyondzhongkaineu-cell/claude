#!/usr/bin/env bash
# 只下载配乐需要的 VSCO 2 CE 乐器（约 2.7 GB）并取出 SFZ 映射文件
# 用法：bash fetch_samples.sh <目标目录>   → <目标目录>/vsco（采样）与 <目标目录>/sfz（映射）
set -euo pipefail
DST="${1:?目标目录}"
mkdir -p "$DST"
cd "$DST"
if [ ! -d vsco/.git ]; then
  git clone --filter=blob:none --no-checkout --depth 1 https://github.com/sgossner/VSCO-2-CE.git vsco
fi
cd vsco
git sparse-checkout init --no-cone 2>/dev/null || true
cat > .git/info/sparse-checkout <<'LIST'
/Strings/Cello Section/spic/
/Strings/Cello Section/susvib/
/Strings/Cello Section/trem/
/Strings/Viola Section/spic/
/Strings/Viola Section/susvib/
/Strings/Violin Section/Spic/
/Strings/Violin Section/susVib/
/Strings/Violin Section/Trem/
/Strings/Solo Contrabass/Spic/
/Strings/Solo Contrabass/SusNV/
/Strings/Harp/
/Brass/
/Percussion/
/VSCO 1 Percussion/drums/
/Keys/Upright Nr1/
/Woodwinds/Flute/susNV/
/LICENSE*
/README.md
/Readme.txt
LIST
git checkout HEAD
git fetch --depth 1 --filter=blob:none origin SFZ
mkdir -p ../sfz
for f in $(git ls-tree -r --name-only FETCH_HEAD | grep -i "\.sfz$"); do git show "FETCH_HEAD:$f" > "../sfz/$f"; done
echo "samples: $DST/vsco   sfz: $DST/sfz ($(ls ../sfz | wc -l) files)"
