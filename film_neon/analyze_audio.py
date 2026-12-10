#!/usr/bin/env python3
"""
配乐体检（云端听不到声音时用信号代替耳朵）：
  1) 逐小节：近似响度、峰值、最强的 4 个音级（核对和声是否按和弦表走）
  2) 每 0.5 s 的短时响度（3 s 窗），看“寂静 → 积蓄 → 爆发 → 终章”的响度弧线
  3) 可选 --stems <目录>：各分轨逐小节 RMS，找出过响 / 过轻的声部
用法：python3 analyze_audio.py <bgm.wav> [--bar 2.0] [--stems <stems 目录>]
另配：ffmpeg -i bgm.wav -af ebur128=peak=true -f null -    （整体响度与真峰值）
     ffmpeg -i bgm.wav -lavfi showspectrumpic=s=1800x600:fscale=log spec.png   （频谱图）
"""
import os
import sys
import glob
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, lfilter

NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def kfilter(x, sr):
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]
    a1 = [1.0, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]
    a2 = [1.0, -1.99004745483398, 0.99007225036621]
    if sr != 48000:  # 近似：其他采样率用简化滤波
        s1 = butter(2, 60, 'high', fs=sr, output='sos')
        s2 = butter(2, 1500, 'high', fs=sr, output='sos')
        y = sosfilt(s1, x, axis=0)
        return y + sosfilt(s2, y, axis=0) * 0.58
    return lfilter(b2, a2, lfilter(b1, a1, x, axis=0), axis=0)


def main():
    path = sys.argv[1]
    BAR = float(sys.argv[sys.argv.index('--bar') + 1]) if '--bar' in sys.argv else 2.0
    x, sr = sf.read(path, always_2d=True)
    m = x.mean(1)
    k = kfilter(x, sr)
    print('== 逐小节（bar 从 1 起）')
    print('bar   t(s)   LUFS~   peak   主要音级')
    for b in range(int(len(m) / sr / BAR) + 1):
        a, e = int(b * BAR * sr), int(min(len(m), (b + 1) * BAR * sr))
        if e - a < sr * 0.2:
            break
        lu = -0.691 + 10 * np.log10((k[a:e] ** 2).mean(0).sum() + 1e-12)
        pk = np.abs(x[a:e]).max()
        s = m[a:e] * np.hanning(e - a)
        sp = np.abs(np.fft.rfft(s))
        fr = np.fft.rfftfreq(e - a, 1 / sr)
        sel = (fr > 60) & (fr < 2000)
        ch = np.zeros(12)
        np.add.at(ch, np.round(69 + 12 * np.log2(fr[sel] / 440)).astype(int) % 12, sp[sel] ** 2)
        top = np.argsort(ch)[::-1][:4]
        print(f'{b + 1:3d} {b * BAR:6.1f}  {lu:6.1f}  {pk:5.2f}   ' + ' '.join(f'{NAMES[i]}:{ch[i] / ch.max():.2f}' for i in top))
    print('\n== 短时响度（3 s 窗，每 0.5 s 一格）')
    W, hop = int(3 * sr), int(0.5 * sr)
    out = [-0.691 + 10 * np.log10((k[s:s + W] ** 2).mean(0).sum() + 1e-12) for s in range(0, len(k) - W, hop)]
    for i in range(0, len(out), 8):
        print(f'{i * 0.5:5.1f}s ' + ' '.join(f'{v:6.1f}' for v in out[i:i + 8]))
    if '--stems' in sys.argv:
        d = sys.argv[sys.argv.index('--stems') + 1]
        st = {os.path.basename(p)[:-4]: sf.read(p, always_2d=True)[0].mean(1) for p in sorted(glob.glob(os.path.join(d, '*.wav')))}
        print('\n== 分轨逐小节 RMS (dB)')
        print('bar  ' + ' '.join(f'{n:>6s}' for n in st))
        for b in range(int(len(m) / sr / BAR)):
            a, e = int(b * BAR * sr), int((b + 1) * BAR * sr)
            row = []
            for s in st.values():
                r = 20 * np.log10(np.sqrt((s[a:e] ** 2).mean()) + 1e-9) if len(s[a:e]) else -99
                row.append(f'{r:6.1f}' if r > -60 else '     .')
            print(f'{b + 1:3d}  ' + ' '.join(row))


if __name__ == '__main__':
    main()
