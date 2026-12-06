#!/usr/bin/env bash
# 《初次见面》合成配乐 + 压制三个版本
#   高清版        1920×1080 横屏 60 fps，H.264 High CRF 16，AAC 320 kbps
#   社交版·横屏    1920×1080 横屏 30 fps，H.264 两遍编码约 2 Mbps，AAC 160 kbps（约 21 MB）
#   社交版·竖屏    1080×1920 竖屏 30 fps，H.264 两遍编码约 2 Mbps，AAC 160 kbps（约 21 MB）
#   扁平图形与文字很好压，所以两个社交版都保持 1080p，手机与电脑上都清晰
# 用法：bash encode.sh <横屏分段目录（60 fps）> <竖屏分段目录（30 fps）> <bgm.wav> <输出目录> <YYYYMMDD>
set -euo pipefail
L="$1"; P="$2"; A="$3"; O="$4"; D="$5"; DUR=80
mkdir -p "$O"
TMP=$(mktemp -d)
for x in L P; do
  dir=${!x}
  : > "$TMP/$x.txt"
  for f in $(ls "$dir"/seg_*.mkv | sort); do echo "file '$(cd "$(dirname "$f")" && pwd)/$(basename "$f")'" >> "$TMP/$x.txt"; done
done
META=(-metadata title="初次见面 NICE TO MEET YOU, LIFE" -metadata comment="主题：人该以怎样的态度面对生活（Claude 的第二个回答）。配乐由 VSCO 2 CE（CC0）真实乐器录音编排；字体 Noto Sans SC、站酷快乐体、马善政楷书、Space Grotesk、Space Mono（SIL OFL）。")
HD="$O/初次见面_NiceToMeetYouLife_高清版_1080p60_${D}.mp4"
SL="$O/初次见面_NiceToMeetYouLife_社交版_横屏1080p_${D}.mp4"
SO="$O/初次见面_NiceToMeetYouLife_社交版_竖屏1080p_${D}.mp4"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" -i "$A" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -crf 16 -maxrate 14M -bufsize 28M -profile:v high -level 4.2 -pix_fmt yuv420p -g 120 \
  -c:a aac -b:a 320k -ar 48000 -movflags +faststart "${META[@]}" -t $DUR "$HD"
for v in L P; do
  if [ $v = L ]; then IN="$TMP/L.txt"; OUT="$SL"; VF="fps=30"; else IN="$TMP/P.txt"; OUT="$SO"; VF="null"; fi
  ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$IN" -vf "$VF" \
    -c:v libx264 -preset slow -b:v 2000k -maxrate 4000k -bufsize 6000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
    -pass 1 -passlogfile "$TMP/$v" -an -f mp4 -t $DUR /dev/null
  ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$IN" -i "$A" -map 0:v -map 1:a -vf "$VF" \
    -c:v libx264 -preset slow -b:v 2000k -maxrate 4000k -bufsize 6000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
    -pass 2 -passlogfile "$TMP/$v" -c:a aac -b:a 160k -ar 48000 -movflags +faststart "${META[@]}" -t $DUR "$OUT"
done
rm -rf "$TMP"
ls -la "$HD" "$SL" "$SO"
