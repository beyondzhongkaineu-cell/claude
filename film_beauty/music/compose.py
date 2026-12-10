#!/usr/bin/env python3
"""
《共振 · 什么是美》配乐 —— 63 秒，80 BPM（1 拍 0.75 s，1 小节 3 s），D 大调
全部音符来自 VSCO 2 CE（CC0）真实乐器录音：立式钢琴、竖琴、钟琴、小提琴组 / 大提琴组长音、吊镲渐强。
本脚本自带一个极简采样器：读取录音 → 实测基频校正八度 → 重采样移调 → 放到时间轴 → 卷积混响 → 响度定标。

结构（与画面同一张时间表，见 web/film.js 顶部）
  1–2   0–6 s    提问：钢琴动机
  3–6   6–18 s   秩序：葵花籽（钟琴）、雪花六臂（竖琴）、斐波那契方块（竖琴八分音符）
  7–10  18–30 s  残缺：机器圆 vs 一笔圆、花瓣落下（竖琴下行单音）
  11    30–33 s  留白：一个钢琴音
  12–15 33–45 s  共振：拨弦（竖琴 A3）→ 同音弦被“带响”；世界发出波纹，每拍一圈
  16–19 45–57 s  高潮：弦乐全奏 + 钢琴八度旋律 + 钟琴，标题
  20    57–63 s  终和弦与余音

用法：python3 compose.py <VSCO-2-CE 目录> <输出目录>
"""
import json
import os
import re
import sys
from functools import lru_cache

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve, resample_poly

SR = 48000
DUR = 63.0
BEAT = 0.75
BAR = 3.0
rng = np.random.default_rng(20261210)

NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def midi(nm):
    m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', nm)
    p = NOTE[m.group(1)] + (1 if m.group(2) == '#' else -1 if m.group(2) == 'b' else 0)
    return 12 * (int(m.group(3)) + 1) + p


def T(bar, beat=0.0):
    return (bar - 1) * BAR + beat * BEAT


# ------------------------------------------------------------------ 采样
def load(path):
    x, sr = sf.read(path, always_2d=True)
    x = x.astype(np.float32)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    if sr != SR:
        x = resample_poly(x, SR, sr, axis=0).astype(np.float32)
    # 去掉开头静音
    a = np.abs(x).max(axis=1)
    i0 = int(np.argmax(a > a.max() * 0.02))
    return x[max(0, i0 - 64):]


def f0_hps(x):
    """谐波乘积谱估计基频（只用来判断文件名标的八度对不对）。"""
    m = x.mean(axis=1)
    st = int(0.05 * SR)
    seg = m[st:st + int(0.6 * SR)]
    if len(seg) < 4096:
        seg = m[:int(0.6 * SR)]
    seg = seg * np.hanning(len(seg))
    nfft = 1 << 18
    sp = np.abs(np.fft.rfft(seg, nfft))
    hps = sp.copy()
    for h in (2, 3, 4):
        d = sp[::h]
        hps[:len(d)] *= d
    f = np.fft.rfftfreq(nfft, 1 / SR)
    ok = (f > 30) & (f < 3000)
    return f[ok][np.argmax(hps[ok])]


class Bank:
    """一种乐器：若干录音，每个带“实测音高”；演奏时挑最近的录音移调。"""

    def __init__(self, name, files, fname_note, force_off=None):
        self.name = name
        self.s = []
        for fpath in files:
            nm = fname_note(os.path.basename(fpath))
            if nm is None:
                continue
            x = load(fpath)
            m_file = midi(nm)
            f0 = f0_hps(x)
            m_meas = 69 + 12 * np.log2(f0 / 440.0)
            self.s.append([m_file, x, nm, round(float(m_meas), 1)])
        # 音级信文件名；八度取整件乐器实测偏移的中位数（单个样本的基频估计偶尔会错成泛音）
        off = int(np.median([round((meas - mf) / 12) for mf, _, _, meas in self.s])) if force_off is None else force_off
        for r in self.s:
            r[0] += 12 * off
        self.off = off
        self.s.sort(key=lambda r: r[0])

    def report(self):
        return ('octave offset', self.off, [(nm, true, meas) for true, _, nm, meas in self.s])

    def render(self, pitch, max_len=None):
        true, x, _, _ = min(self.s, key=lambda r: abs(r[0] - pitch) + (0.1 if r[0] > pitch else 0))
        semis = pitch - true
        if semis != 0:
            ratio = 2 ** (semis / 12.0)
            # 重采样移调：up/down 近似为整数比
            up, down = 1000, int(round(1000 * ratio))
            x = resample_poly(x, up, down, axis=0).astype(np.float32)
        if max_len is not None:
            x = x[:int(max_len * SR)]
        return x


def files_in(d, pat):
    return sorted(os.path.join(d, f) for f in os.listdir(d) if re.search(pat, f))


# ------------------------------------------------------------------ 混音总线
BUS = {}


def bus(name):
    if name not in BUS:
        BUS[name] = np.zeros((int((DUR + 4) * SR), 2), np.float32)
    return BUS[name]


def place(name, x, t, gain=1.0, pan=0.0, dur=None, attack=0.004, release=0.4):
    b = bus(name)
    x = x.copy()
    if dur is not None:
        n = int((dur + release) * SR)
        x = x[:n]
        nr = int(release * SR)
        nd = int(dur * SR)
        if len(x) > nd:
            r = np.ones(len(x), np.float32)
            r[nd:] = np.linspace(1, 0, len(x) - nd) ** 2
            x *= r[:, None]
    na = int(attack * SR)
    if na > 1:
        x[:na] *= np.linspace(0, 1, min(na, len(x)))[:, None]
    l = np.cos((pan + 1) * np.pi / 4)
    r_ = np.sin((pan + 1) * np.pi / 4)
    x[:, 0] *= l * 1.4142
    x[:, 1] *= r_ * 1.4142
    i = int(t * SR)
    if i < 0:
        x = x[-i:]
        i = 0
    n = min(len(x), len(b) - i)
    b[i:i + n] += x[:n] * gain


def db(v):
    return 10 ** (v / 20)


def play(bank, busname, nm, t, dur, gain_db, pan=0.0, attack=0.004, release=0.5, human=0.006):
    p = midi(nm) if isinstance(nm, str) else nm
    x = bank.render(p, max_len=dur + release + 0.1)
    place(busname, x, t + rng.uniform(-human, human), gain=db(gain_db), pan=pan, dur=dur, attack=attack, release=release)


EVENTS = []


def ev(kind, t, **kw):
    EVENTS.append(dict(kind=kind, t=round(t, 4), **kw))


# ------------------------------------------------------------------ 混响
def make_ir(rt60=2.6, length=3.4, pre=0.02):
    n = int(length * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2), np.float32)
    for c in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
        # 越往后越暗：分两段做一阶低通
        dark = np.convolve(noise, np.ones(6) / 6, mode='same')
        mixk = np.clip(t / length * 1.6, 0, 1)
        sig = noise * (1 - mixk) + dark * mixk
        ir[:, c] = sig * np.exp(-6.9 * t / rt60)
    ir[: int(pre * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum(axis=0, keepdims=True))
    return ir


def lufs(x):
    try:
        import pyloudnorm as pyln
        return pyln.Meter(SR).integrated_loudness(x)
    except Exception:
        return 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9) - 0.7


# ------------------------------------------------------------------ 乐谱
def score(B):
    pno, harp, glk, vc, vln = B['piano'], B['harp'], B['glock'], B['cello'], B['violin']

    def piano(nm, t, beats, g=-10, pan=0.05, oct_double=False):
        play(pno, 'piano', nm, t, beats * BEAT + 0.3, g, pan=pan, release=1.6)
        if oct_double:
            play(pno, 'piano', midi(nm) - 12, t + 0.003, beats * BEAT + 0.3, g - 6, pan=-0.05, release=1.6)

    def chord_pad(inst, notes, t, dur, g, attack=0.8, release=1.5, pan=0.0):
        for k, nm in enumerate(notes):
            play(inst, 'strings', nm, t + 0.02 * k, dur, g, pan=pan + 0.15 * (k - 1), attack=attack, release=release)

    # ---------- A：提问（0–6 s）
    play(vc, 'strings', 'D2', 0.0, 6.4, -14, pan=0.2, attack=2.5, release=2.0)
    for nm, b, d, g in (('A4', 1, 1, -11), ('D5', 2, 1, -11), ('E5', 3, 1, -12), ('F#5', 4, 2, -10), ('E5', 6, 1, -13), ('D5', 7, 1, -14)):
        piano(nm, b * BEAT, d, g)
        ev('piano', b * BEAT, note=nm)
    piano('D3', 0.0, 4, -16)
    piano('A3', 2 * BEAT, 2, -18)
    piano('G2', T(2), 4, -16)
    piano('D3', T(2, 2), 2, -18)

    # ---------- B：秩序（6–18 s），和弦 D | Bm | G | A
    chords = {3: ('D', ['D3', 'A3', 'F#4'], 'D2'), 4: ('Bm', ['B2', 'F#3', 'D4'], 'B1'),
              5: ('G', ['G2', 'D3', 'B3'], 'G1'), 6: ('A', ['A2', 'E3', 'C#4'], 'A1')}
    mel = {3: [(0, 'F#5', 2), (2, 'A5', 1), (3, 'F#5', 1)],
           4: [(0, 'D5', 2), (2, 'F#5', 1), (3, 'B5', 1)],
           5: [(0, 'B5', 1.5), (1.5, 'A5', 0.5), (2, 'G5', 1), (3, 'D5', 1)],
           6: [(0, 'E5', 2), (2, 'C#5', 1), (3, 'A4', 1)]}
    for bar in range(3, 7):
        name, tones, bass = chords[bar]
        t0 = T(bar)
        piano(bass, t0, 4, -15)
        for e in range(8):   # 左手分解和弦
            piano(tones[[0, 1, 2, 1, 0, 1, 2, 1][e]], t0 + e * BEAT / 2, 1, -19 + (2 if e == 0 else 0))
        for b, nm, d in mel[bar]:
            piano(nm, t0 + b * BEAT, d, -11)
        chord_pad(vc, [bass, tones[0]], t0, BAR, -17 + (bar - 3), attack=0.6)
        if bar >= 5:
            chord_pad(vln, [tones[2]], t0, BAR, -21, attack=0.9)
    # 葵花籽：6.0–10.5 s 每半拍一颗钟琴（随和弦）
    gl = {3: ['D6', 'F#6', 'A6', 'F#6'], 4: ['B5', 'D6', 'F#6', 'D6']}
    k = 0
    t = 6.0
    while t < 10.49:
        bar = 3 if t < 9 else 4
        nm = gl[bar][k % 4]
        play(glk, 'glock', nm, t, 0.4, -15 - 4 * (k % 2), pan=-0.4 + 0.8 * ((k * 0.37) % 1), release=1.2, human=0)
        ev('seed', t, i=k)
        k += 1
        t += BEAT / 2
    # 雪花六臂：10.5 起每拍一臂（竖琴）
    for i, nm in enumerate(['B4', 'D5', 'B4', 'D5', 'G5', 'B5']):
        tt = 10.5 + i * BEAT
        play(harp, 'harp', nm, tt, 1.5, -9, pan=-0.3 + 0.12 * i, release=1.2, human=0)
        ev('arm', tt, i=i)
    # 斐波那契方块：15.0 起每 8 分音符一块（竖琴 A 和弦上行），16.5 起画螺旋
    for i, nm in enumerate(['A4', 'C#5', 'E5', 'A5', 'C#6', 'E6']):
        tt = 15.0 + i * BEAT / 2
        play(harp, 'harp', nm, tt, 1.5, -10, pan=0.3 - 0.1 * i, release=1.4, human=0)
        ev('square', tt, i=i)
    play(glk, 'glock', 'A6', 17.25, 0.6, -14, pan=0.0, release=1.6, human=0)

    # ---------- C：残缺（18–30 s），Bm | G | Em | A
    chords = {7: (['B2', 'F#3', 'D4'], 'B1'), 8: (['G2', 'D3', 'B3'], 'G1'),
              9: (['E3', 'B3', 'G4'], 'E2'), 10: (['A2', 'E3', 'C#4'], 'A1')}
    mel = {7: [(0, 'D5', 2), (2, 'C#5', 1), (3, 'B4', 1)],
           8: [(0, 'D5', 3), (3, 'E5', 1)],
           9: [(0, 'G5', 2), (2, 'F#5', 1), (3, 'E5', 1)],
           10: [(0, 'E5', 3), (3, 'C#5', 1)]}
    for bar in range(7, 11):
        tones, bass = chords[bar]
        t0 = T(bar)
        piano(bass, t0, 4, -16)
        for e in range(4):
            piano(tones[[0, 1, 2, 1][e]], t0 + e * BEAT, 1, -20)
        for b, nm, d in mel[bar]:
            play(vln, 'strings', nm, t0 + b * BEAT, d * BEAT, -13, pan=-0.25, attack=0.25, release=0.9)
            piano(nm, t0 + b * BEAT, d, -19)
        chord_pad(vc, [bass, tones[0]], t0, BAR, -15, attack=0.5)
    # 机器圆（快、冷）与一笔圆（慢）
    play(glk, 'glock', 'B5', 18.75, 0.4, -19, release=0.8, human=0)
    ev('compass', 18.75)
    play(pno, 'piano', 'B1', 21.0, 3.0, -15, release=2.0)
    ev('enso', 21.0)
    # 花瓣落下：竖琴下行单音
    for i, (tt, nm) in enumerate(((25.5, 'B5'), (26.25, 'G5'), (27.0, 'E5'), (27.75, 'C#5'), (28.5, 'A4'))):
        play(harp, 'harp', nm, tt, 1.6, -11, pan=0.35 - 0.15 * i, release=1.6, human=0)
        ev('petal', tt, i=i)

    # ---------- D：留白（30–33 s）
    piano('E5', 30.0, 3, -16)
    piano('A3', 30.0, 3, -22)
    play(vc, 'strings', 'A2', 30.0, 2.6, -22, attack=0.6, release=1.2)
    ev('silence', 30.0)

    # ---------- E：共振（33–45 s），G | D/F# | Em | A
    play(harp, 'harp', 'A3', 33.0, 4.0, -4, pan=-0.35, release=2.5, human=0)
    play(harp, 'harp', 'A2', 33.0, 4.0, -12, pan=-0.35, release=2.5, human=0)
    ev('pluck', 33.0)
    # 同音的另一根弦被“带响”：同一音高、慢起音、右声道
    play(harp, 'harp', 'A3', 33.6, 3.6, -12, pan=0.4, attack=0.9, release=2.5, human=0)
    play(vln, 'strings', 'A4', 33.9, 3.0, -20, pan=0.4, attack=1.4, release=1.6)
    ev('sympathy', 33.6)
    chords = {12: (['G2', 'D3', 'B3'], 'G1'), 13: (['F#2', 'D3', 'A3'], 'F#1'),
              14: (['E2', 'B2', 'G3'], 'E1'), 15: (['A2', 'E3', 'C#4'], 'A1')}
    mel = {13: [(0, 'F#5', 2), (2, 'E5', 1), (3, 'D5', 1)],
           14: [(0, 'G5', 1.5), (1.5, 'F#5', 0.5), (2, 'E5', 2)],
           15: [(0, 'E5', 2), (2, 'A5', 1), (3, 'C#6', 1)]}
    for bar in range(12, 16):
        tones, bass = chords[bar]
        t0 = T(bar)
        if bar >= 13:
            piano(bass, t0, 4, -14, oct_double=False)
            for e in range(8):
                piano(tones[[0, 1, 2, 1, 0, 1, 2, 1][e]], t0 + e * BEAT / 2, 1, -18)
        for b, nm, d in mel.get(bar, []):
            piano(nm, t0 + b * BEAT, d, -10, oct_double=True)
        chord_pad(vc, [bass, tones[0], tones[1]], t0, BAR, -15 + (bar - 12) * 1.0, attack=0.7)
        chord_pad(vln, [tones[2], midi(tones[1]) + 12], t0, BAR, -20 + (bar - 12) * 1.5, attack=0.9)
    # 世界的波纹：38.25 起每拍一圈
    t = 38.25
    while t < 44.99:
        ev('wave', t)
        t += BEAT
    # 送入高潮：竖琴上行刮奏 + 吊镲渐强
    for i, nm in enumerate(['A3', 'C#4', 'E4', 'A4', 'C#5', 'E5', 'A5', 'C#6', 'E6', 'A6']):
        play(harp, 'harp', nm, 44.25 + i * 0.075, 1.2, -9, pan=-0.4 + 0.08 * i, release=1.2, human=0)

    # ---------- F：高潮（45–57 s），D | A | Bm | G A
    chords = {16: (['D3', 'A3', 'F#4'], 'D2'), 17: (['A2', 'E3', 'C#4'], 'A1'),
              18: (['B2', 'F#3', 'D4'], 'B1'), 19: (['G2', 'D3', 'B3'], 'G1')}
    mel = {16: [(0, 'F#5', 1.5), (1.5, 'E5', 0.5), (2, 'D5', 1), (3, 'A5', 1)],
           17: [(0, 'E5', 2), (2, 'C#5', 1), (3, 'E5', 1)],
           18: [(0, 'D5', 1.5), (1.5, 'F#5', 0.5), (2, 'B5', 2)],
           19: [(0, 'B5', 1), (1, 'A5', 1), (2, 'G5', 1), (3, 'E5', 1)]}
    for bar in range(16, 20):
        tones, bass = chords[bar]
        t0 = T(bar)
        piano(bass, t0, 4, -11, oct_double=True)
        for e in range(8):
            piano(tones[[0, 1, 2, 1, 0, 1, 2, 1][e]], t0 + e * BEAT / 2, 1, -16)
        for b, nm, d in mel[bar]:
            piano(nm, t0 + b * BEAT, d, -7, oct_double=True)
            play(vln, 'strings', nm, t0 + b * BEAT, d * BEAT, -11, pan=-0.3, attack=0.12, release=0.8)
        if bar == 19:
            # 后两拍换到 A
            chord_pad(vc, ['G1', 'G2', 'D3'], t0, BAR / 2, -10, attack=0.2, release=0.4)
            chord_pad(vc, ['A1', 'A2', 'E3'], t0 + BAR / 2, BAR / 2, -10, attack=0.2, release=0.6)
            chord_pad(vln, ['B4', 'D5'], t0, BAR / 2, -14, attack=0.2, release=0.4)
            chord_pad(vln, ['C#5', 'E5'], t0 + BAR / 2, BAR / 2, -14, attack=0.2, release=0.6)
        else:
            chord_pad(vc, [bass, tones[0], tones[1]], t0, BAR, -10, attack=0.2)
            chord_pad(vln, [tones[2], midi(tones[1]) + 12, midi(tones[2]) + 12], t0, BAR, -14, attack=0.3)
        # 钟琴：每拍一下
        gls = {16: ['D6', 'F#6', 'A6', 'F#6'], 17: ['C#6', 'E6', 'A6', 'E6'], 18: ['B5', 'D6', 'F#6', 'D6'], 19: ['B5', 'D6', 'C#6', 'E6']}
        for e in range(4):
            play(glk, 'glock', gls[bar][e], t0 + e * BEAT, 0.5, -17, pan=0.45, release=1.2, human=0)
            ev('beat', t0 + e * BEAT, v=1.0 if e == 0 else 0.6)
    ev('climax', 45.0)
    ev('title', T(17, 2))

    # ---------- 终章（57 s 起）
    tf = T(20)
    for nm in ('D3', 'A3', 'F#4', 'A4', 'D5'):
        piano(nm, tf, 7, -10)
    piano('D2', tf, 7, -11)
    chord_pad(vc, ['D2', 'A2', 'D3'], tf, 5.0, -10, attack=0.15, release=2.2)
    chord_pad(vln, ['F#4', 'A4', 'D5'], tf, 5.0, -14, attack=0.2, release=2.2)
    play(harp, 'harp', 'D6', tf + 1.5, 3.0, -10, pan=0.3, release=3.0, human=0)
    play(glk, 'glock', 'D7', tf + 1.5, 1.0, -17, pan=-0.3, release=2.5, human=0)
    ev('final', tf)


# ------------------------------------------------------------------ 主程序
def main(V, OUT):
    os.makedirs(OUT, exist_ok=True)
    pk = lambda pat: (lambda f: (re.search(pat, f).group(1) if re.search(pat, f) else None))
    B = {
        'piano': Bank('piano', files_in(os.path.join(V, 'Keys/Upright Nr1'), r'_mf_RR1\.wav$'), pk(r'UR1_([A-G]#?\d)_')),
        'harp': Bank('harp', files_in(os.path.join(V, 'Strings/Harp'), r'\.wav$'), pk(r'KSHarp_([A-G]#?\d)_')),
        'glock': Bank('glock', files_in(os.path.join(V, 'Percussion/Glock'), r'medium'), pk(r'_([A-G]#?\d)\.wav'), force_off=1),  # 钟琴：C5、C6、G5 三个样本实测都高八度，高音样本泛音干扰估计
        'cello': Bank('cello', files_in(os.path.join(V, 'Strings/Cello Section/susvib'), r'_v1_1\.wav$'), pk(r'susvib_([A-G]#?\d)_')),
        'violin': Bank('violin', files_in(os.path.join(V, 'Strings/Violin Section/susVib'), r'_v1\.wav$'), pk(r'susVib_([A-G]#?\d)_')),
    }
    for k, b in B.items():
        print(k, b.report())
    score(B)
    # 吊镲渐强：最响处对齐 45.0 与 57.0
    cym = load(os.path.join(V, 'Percussion/susCymb1-cresc-Short_v1.wav'))
    env = np.convolve(np.abs(cym).mean(axis=1), np.ones(960) / 960, mode='same')
    pkx = int(np.argmax(env))
    seg = cym[:pkx + int(0.04 * SR)]
    for t_end, g in ((45.0, -16), (57.0, -19)):
        place('fx', seg, t_end - pkx / SR, gain=db(g), attack=0.3, release=0.05)

    gains = {'piano': 0.0, 'harp': 6.0, 'glock': 12.0, 'strings': 1.0, 'fx': 2.0}
    sends = {'piano': 0.28, 'harp': 0.35, 'glock': 0.4, 'strings': 0.38, 'fx': 0.3}
    ir = make_ir()
    n = int((DUR + 4) * SR)
    dry = np.zeros((n, 2), np.float32)
    wet_in = np.zeros((n, 2), np.float32)
    stems = {}
    for k, x in BUS.items():
        y = x * db(gains.get(k, 0))
        stems[k] = y
        dry += y
        wet_in += y * sends.get(k, 0.3)
    wet = np.stack([fftconvolve(wet_in[:, c], ir[:, c])[:n] for c in range(2)], axis=1).astype(np.float32)
    mix = dry + wet * 0.9
    mix = mix[:int(DUR * SR)]
    # 尾部 1.2 s 淡出
    nf = int(1.2 * SR)
    mix[-nf:] *= np.linspace(1, 0, nf)[:, None] ** 2
    # 响度定标到 −14 LUFS，峰值不超过 −1.5 dBFS（软削顶只在极少数峰上起作用）
    target = -14.0
    g = db(target - lufs(mix))
    mix *= g
    pk_ = np.abs(mix).max()
    ceil = db(-1.5)
    if pk_ > ceil:
        over = np.abs(mix) > ceil * 0.8
        knee = ceil * 0.8
        mix = np.where(over, np.sign(mix) * (knee + (ceil - knee) * np.tanh((np.abs(mix) - knee) / (ceil - knee))), mix)
    print('LUFS', round(lufs(mix), 2), 'peak dBFS', round(20 * np.log10(np.abs(mix).max()), 2))
    sf.write(os.path.join(OUT, 'bgm.wav'), mix, SR, subtype='PCM_24')
    os.makedirs(os.path.join(OUT, 'stems'), exist_ok=True)
    for k, y in stems.items():
        sf.write(os.path.join(OUT, 'stems', k + '.wav'), (y[:int(DUR * SR)] * g).astype(np.float32), SR, subtype='FLOAT')
    EVENTS.sort(key=lambda e: e['t'])
    with open(os.path.join(OUT, 'events.json'), 'w') as f:
        json.dump({'duration': DUR, 'bpm': 80, 'events': EVENTS}, f, ensure_ascii=False)
    print('events', len(EVENTS))


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
