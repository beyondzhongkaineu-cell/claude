#!/usr/bin/env bash
# 把渲染好的无损分段 + 配乐合成两个成品：高清版与社交媒体小体积版
# 用法：bash encode.sh <分段目录(a.mkv b.mkv c.mkv)> <bgm_master.wav> <输出目录> <日期YYYYMMDD>
set -euo pipefail
SEG="$1"; WAV="$2"; OUT="$3"; D="$4"
mkdir -p "$OUT"
LIST="$SEG/list.txt"
: > "$LIST"
for s in a b c; do echo "file '$SEG/$s.mkv'" >> "$LIST"; done
MASTER="$SEG/master.mkv"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$LIST" -c copy "$MASTER"

HD="$OUT/藏头诗_肉宝迷人又可爱_高清版_1080x1920_${D}.mp4"
SM="$OUT/藏头诗_肉宝迷人又可爱_社交媒体版_720x1280_${D}.mp4"

# 高清版：H.264 High 1080×1920 30fps，两遍编码 9 Mbps（成品约 88 MB，保证 < 100 MB 可推送到 GitHub），AAC 320k；aq-mode 3 保护暗部渐变
ffmpeg -y -loglevel error -i "$MASTER" -c:v libx264 -preset slow -b:v 9000k -maxrate 14M -bufsize 20M -profile:v high -level 4.2 -pix_fmt yuv420p \
  -x264-params "aq-mode=3:aq-strength=0.9:deblock=-1,-1" -pass 1 -passlogfile "$SEG/x264hd" -an -f mp4 /dev/null
ffmpeg -y -loglevel error -i "$MASTER" -i "$WAV" -map 0:v -map 1:a \
  -c:v libx264 -preset slow -b:v 9000k -maxrate 14M -bufsize 20M -profile:v high -level 4.2 -pix_fmt yuv420p \
  -x264-params "aq-mode=3:aq-strength=0.9:deblock=-1,-1" -pass 2 -passlogfile "$SEG/x264hd" \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
  -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart \
  -metadata title="杏林春暖 · 藏头诗「肉宝迷人又可爱」" "$HD"

# 社交媒体版：720×1280，两遍编码约 1.35 Mbps，AAC 128k
ffmpeg -y -loglevel error -i "$MASTER" -vf "scale=720:1280:flags=lanczos" -c:v libx264 -preset slow -b:v 1350k -maxrate 2200k -bufsize 3000k \
  -profile:v high -level 4.0 -pix_fmt yuv420p -x264-params "aq-mode=3" -pass 1 -passlogfile "$SEG/x264pass" -an -f mp4 /dev/null
ffmpeg -y -loglevel error -i "$MASTER" -i "$WAV" -map 0:v -map 1:a -vf "scale=720:1280:flags=lanczos" \
  -c:v libx264 -preset slow -b:v 1350k -maxrate 2200k -bufsize 3000k -profile:v high -level 4.0 -pix_fmt yuv420p \
  -x264-params "aq-mode=3" -pass 2 -passlogfile "$SEG/x264pass" \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
  -c:a aac -b:a 128k -ar 48000 -shortest -movflags +faststart \
  -metadata title="杏林春暖 · 藏头诗「肉宝迷人又可爱」" "$SM"

ls -la "$HD" "$SM"
