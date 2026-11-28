#!/usr/bin/env python3
"""
把 compose_neuro_bgm.py 输出的 WAV 处理成网页用的 mp3（与仓库现有文件完全相同的流程与码率），并同步事件表。

  1) 场景音效 sfx_*.wav：按“最响 0.6 s 窗口的 RMS”做响度归一（grow −21、surge −17、dive −23、awaken −21、
     钟琴单音 −27 dBFS），峰值不超过 0.95；
  2) 编码：pad / melody / full / 音效 128 kbps，pulse 112 kbps，spark 96 kbps（libmp3lame）；
  3) 目标目录是 public/neuro/audio 时，把 events.json 复制到 src/neuro/events.json。

用法：python3 tools/music/encode_neuro_audio.py <WAV 输出目录> [mp3 目标目录，默认 public/neuro/audio]
"""
import glob
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf

TARGETS = {'grow': -21, 'surge': -17, 'dive': -23, 'awaken': -21}
BITRATE = {'stem_pulse': '112k', 'stem_spark': '96k'}


def normalize_sfx(src, dst):
    x, sr = sf.read(src)
    m = x.mean(1)
    w = int(sr * 0.6)
    c = np.cumsum(np.concatenate([[0], m ** 2]))
    r = np.sqrt((c[w:] - c[:-w]).max() / w)
    name = os.path.basename(src)[4:-4]
    tgt = TARGETS.get(name, -27 if name.startswith('ping') else -22)
    y = x * (10 ** (tgt / 20) / r)
    pk = np.abs(y).max()
    if pk > 0.95:
        y *= 0.95 / pk
    sf.write(dst, y, sr, subtype='PCM_16')


def encode(wav, mp3, br):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', br, mp3], check=True)


def main():
    src = sys.argv[1]
    dst = sys.argv[2] if len(sys.argv) > 2 else 'public/neuro/audio'
    os.makedirs(dst, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for wav in sorted(glob.glob(os.path.join(src, '*.wav'))):
            name = os.path.basename(wav)[:-4]
            if name.startswith('sfx_'):
                normed = os.path.join(tmp, name + '.wav')
                normalize_sfx(wav, normed)
                wav = normed
            encode(wav, os.path.join(dst, name + '.mp3'), BITRATE.get(name, '128k'))
            print('encoded', name)
    if os.path.normpath(dst) == os.path.normpath('public/neuro/audio'):
        shutil.copyfile(os.path.join(src, 'events.json'), 'src/neuro/events.json')
        print('copied events.json → src/neuro/events.json')


if __name__ == '__main__':
    main()
