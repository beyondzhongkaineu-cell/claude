#!/bin/bash
# 用法：encode.sh <帧目录> <输出.mp4>
set -e
DIR=$1; OUT=$2
N=$(ls $DIR | wc -l)
DUR=$(python3 -c "print(round($N/30,3))")
FO=$(python3 -c "print(round($N/30-3,3))")
VF=$(python3 -c "print(round($N/30-1.2,3))")
ffmpeg -y -loglevel error -framerate 30 -i $DIR/%05d.jpg -i /home/user/claude/public/audio/bgm.mp3 \
  -filter_complex "[0:v]fade=t=in:st=0:d=0.4,fade=t=out:st=$VF:d=1.2,format=yuv420p[v];[1:a]atrim=0:$DUR,afade=t=in:d=1.5,afade=t=out:st=$FO:d=3,volume=0.9[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -profile:v high -level 4.2 -preset slow -crf 21 -maxrate ${MAXRATE:-5M} -bufsize 10M -r 30 -g 60 \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart $OUT
ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of compact $OUT
