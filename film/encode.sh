#!/usr/bin/env bash
# 合成配乐 + 压制两个版本：
#   高清版：1920×1080 横屏 30 fps，H.264 High（CRF 17，峰值 11 Mbps），AAC 320 kbps
#   社交版：720×1280 竖屏 30 fps，H.264 两遍编码约 1.6 Mbps，AAC 128 kbps（约 15 MB）
#   社交横屏版：1920×1080 横屏 30 fps，H.264 两遍编码约 3.4 Mbps，AAC 192 kbps（约 32 MB）
# 用法：bash encode.sh <横屏分段目录> <竖屏分段目录> <bgm.wav> <输出目录> <日期YYYYMMDD>
set -euo pipefail
L="$1"; P="$2"; A="$3"; O="$4"; D="$5"
mkdir -p "$O"
TMP=$(mktemp -d)
for x in L P; do
  dir=${!x}
  : > "$TMP/$x.txt"
  for f in $(ls "$dir"/seg_*.mkv | sort); do echo "file '$f'" >> "$TMP/$x.txt"; done
done
META=(-metadata title="蓝焰 BLUE FLAME" -metadata comment="主题：人该以怎样的态度面对生活。配乐由 VSCO 2 CE（CC0）真实乐器录音编排；字体 Noto Serif SC、Cinzel（SIL OFL）。")
HD="$O/蓝焰_BlueFlame_高清版_1080p_${D}.mp4"
SO="$O/蓝焰_BlueFlame_社交版_竖屏720p_${D}.mp4"
SL="$O/蓝焰_BlueFlame_社交版_横屏1080p_${D}.mp4"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" -i "$A" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -crf 17 -maxrate 11M -bufsize 22M -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -c:a aac -b:a 320k -ar 48000 -movflags +faststart "${META[@]}" -t 72 "$HD"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/P.txt" -vf scale=720:1280:flags=lanczos \
  -c:v libx264 -preset slow -b:v 1600k -maxrate 2400k -bufsize 3200k -profile:v high -pix_fmt yuv420p -g 60 \
  -pass 1 -passlogfile "$TMP/p" -an -f mp4 -t 72 /dev/null
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/P.txt" -i "$A" -map 0:v -map 1:a -vf scale=720:1280:flags=lanczos \
  -c:v libx264 -preset slow -b:v 1600k -maxrate 2400k -bufsize 3200k -profile:v high -pix_fmt yuv420p -g 60 \
  -pass 2 -passlogfile "$TMP/p" -c:a aac -b:a 128k -ar 48000 -movflags +faststart "${META[@]}" -t 72 "$SO"
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" \
  -c:v libx264 -preset slow -b:v 3400k -maxrate 6000k -bufsize 8000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -pass 1 -passlogfile "$TMP/l" -an -f mp4 -t 72 /dev/null
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" -i "$A" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -b:v 3400k -maxrate 6000k -bufsize 8000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -pass 2 -passlogfile "$TMP/l" -c:a aac -b:a 192k -ar 48000 -movflags +faststart "${META[@]}" -t 72 "$SL"
rm -rf "$TMP"
ls -la "$HD" "$SO" "$SL"
