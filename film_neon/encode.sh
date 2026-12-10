#!/usr/bin/env bash
# 合成配乐 + 压制三个版本（与《蓝焰》交付规格一致）：
#   1) 高清版        1920×1080 横屏 30 fps，H.264 High CRF 17（峰值 11 Mbps），AAC 320 kbps  —— 约 75 MB / 72 s
#   2) 社交版·横屏    1920×1080 横屏 30 fps，H.264 两遍编码约 3.4 Mbps，AAC 192 kbps          —— 约 32 MB / 72 s
#   3) 社交版·竖屏    720×1280 竖屏 30 fps，H.264 两遍编码约 1.6 Mbps，AAC 128 kbps           —— 约 16 MB / 72 s
#      （环境变量 PORT1080=1 时改为 1080×1920、约 3.4 Mbps，约 32 MB）
# 用法：bash encode.sh <横屏分段目录> <竖屏分段目录> <bgm.wav> <输出目录> <文件名前缀> <YYYYMMDD> [片名] [时长秒]
# 例：  bash encode.sh out/land out/port music/bgm.wav video 蓝焰_BlueFlame 20261129 "蓝焰 BLUE FLAME" 72
set -euo pipefail
L="$1"; P="$2"; A="$3"; O="$4"; NAME="$5"; D="$6"; TITLE="${7:-$5}"; DUR="${8:-72}"
mkdir -p "$O"
TMP=$(mktemp -d)
for x in L P; do
  dir=${!x}
  : > "$TMP/$x.txt"
  for f in $(ls "$dir"/seg_*.mkv | sort); do echo "file '$(cd "$(dirname "$f")" && pwd)/$(basename "$f")'" >> "$TMP/$x.txt"; done
done
META=(-metadata title="$TITLE" -metadata comment="粉丝自制概念宣传片，非 Google 官方出品。配乐由 VSCO 2 CE（CC0）真实乐器录音编排；字体 Noto Serif SC、Cinzel（SIL OFL）。")
HD="$O/${NAME}_高清版_1080p_${D}.mp4"
SL="$O/${NAME}_社交版_横屏1080p_${D}.mp4"
if [ "${PORT1080:-0}" = "1" ]; then SO="$O/${NAME}_社交版_竖屏1080p_${D}.mp4"; VS="scale=1080:1920:flags=lanczos"; VB=3400k; VM=6000k; VBUF=8000k; AB=192k;
else SO="$O/${NAME}_社交版_竖屏720p_${D}.mp4"; VS="scale=720:1280:flags=lanczos"; VB=1600k; VM=2400k; VBUF=3200k; AB=128k; fi

# 1) 高清版
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" -i "$A" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -crf 17 -maxrate 11M -bufsize 22M -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -c:a aac -b:a 320k -ar 48000 -movflags +faststart "${META[@]}" -t "$DUR" "$HD"
# 2) 社交版·横屏（两遍编码，控制体积）
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" \
  -c:v libx264 -preset slow -b:v 3400k -maxrate 6000k -bufsize 8000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -pass 1 -passlogfile "$TMP/l" -an -f mp4 -t "$DUR" /dev/null
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/L.txt" -i "$A" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -b:v 3400k -maxrate 6000k -bufsize 8000k -profile:v high -level 4.1 -pix_fmt yuv420p -g 60 \
  -pass 2 -passlogfile "$TMP/l" -c:a aac -b:a 192k -ar 48000 -movflags +faststart "${META[@]}" -t "$DUR" "$SL"
# 3) 社交版·竖屏（两遍编码）
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/P.txt" -vf "$VS" \
  -c:v libx264 -preset slow -b:v $VB -maxrate $VM -bufsize $VBUF -profile:v high -pix_fmt yuv420p -g 60 \
  -pass 1 -passlogfile "$TMP/p" -an -f mp4 -t "$DUR" /dev/null
ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i "$TMP/P.txt" -i "$A" -map 0:v -map 1:a -vf "$VS" \
  -c:v libx264 -preset slow -b:v $VB -maxrate $VM -bufsize $VBUF -profile:v high -pix_fmt yuv420p -g 60 \
  -pass 2 -passlogfile "$TMP/p" -af "alimiter=limit=0.75:attack=5:release=60:latency=1:level=disabled" -c:a aac -b:a $AB -ar 48000 -movflags +faststart "${META[@]}" -t "$DUR" "$SO"
# 竖屏小码率 AAC 会把真峰值顶高约 0.5 dB，上面给它加了限幅（ceiling −2.5 dBFS），保证真峰值 ≤ −1 dBFS
rm -rf "$TMP"
ls -la "$HD" "$SL" "$SO"
