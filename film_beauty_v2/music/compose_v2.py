#!/usr/bin/env python3
"""
《无用之用 · 什么是美》配乐 —— 66 秒，3/4 拍，90 BPM（1 拍 2/3 s，1 小节 2 s），G 大调五声音阶为主
全部音符来自 VSCO 2 CE（CC0）真实乐器录音：长笛、竖琴、马林巴、钟琴、大提琴组（长音 / 跳弓 / 震音）、
小提琴组、圆号、木鼓、康加与通巴手鼓、大鼓、定音鼓、吊镲、锣、铃树。
采样器与第一版 film_beauty/music/compose.py 相同：实测基频校正八度 → 重采样移调 → 时间轴 → 卷积混响 → 响度定标（−14 LUFS，采样峰值 ≤ −2.5 dBFS）。

结构（与画面同一张时间表，见 web/film.js 顶部）
  1–3    0–6 s    夜：长笛独奏 + 大提琴持续音
  4–9    6–18 s   活下去：木鼓 / 手鼓“劳作”节奏，大提琴跳弓 Em–C–D；10.0 起四个“有用之物”每拍弹出一个
  10–15  18–30 s  洞穴：持续音、心跳大鼓；手印每拍一个（手鼓），野猪壁画（竖琴上行），圆号进入
  16–19  30–38 s  骨笛：长笛独奏 + 竖琴分解和弦，每个笛音放出一片纸花瓣
  20–22  38–44 s  留白：《庄子》，弦乐极弱，竖琴单音，竖琴刮奏 + 吊镲渐强送入
  23–29  44–58 s  花开：全奏 G–Em–C–D，每拍开一批纸花，52.0 标题
  30–33  58–66 s  终和弦与余音

用法：python3 compose_v2.py <VSCO-2-CE 目录> <输出目录>
"""
import glob
import json
import os
import re
import sys

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve, resample_poly

SR = 48000
DUR = 66.0
BEAT = 2.0 / 3.0
BAR = 2.0
rng = np.random.default_rng(20261211)

NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def midi(nm):
    if not isinstance(nm, str):
        return nm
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
    a = np.abs(x).max(axis=1)
    i0 = int(np.argmax(a > a.max() * 0.02))
    return x[max(0, i0 - 64):]


def f0_hps(x, lo=30, hi=3000):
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
    ok = (f > lo) & (f < hi)
    return f[ok][np.argmax(hps[ok])]


def shift(x, semis):
    if abs(semis) < 1e-3:
        return x
    ratio = 2 ** (semis / 12.0)
    up, down = 1000, int(round(1000 * ratio))
    return resample_poly(x, up, down, axis=0).astype(np.float32)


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
        off = int(np.median([round((meas - mf) / 12) for mf, _, _, meas in self.s])) if force_off is None else force_off
        for r in self.s:
            r[0] += 12 * off
        self.off = off
        self.s.sort(key=lambda r: r[0])

    def report(self):
        return ('octave offset', self.off, [(nm, true, meas) for true, _, nm, meas in self.s])

    def render(self, pitch, max_len=None):
        true, x, _, _ = min(self.s, key=lambda r: abs(r[0] - pitch) + (0.1 if r[0] > pitch else 0))
        x = shift(x, pitch - true)
        if max_len is not None:
            x = x[:int(max_len * SR)]
        return x


class Hits:
    """无固定音高的打击乐：同一种击法的几条轮换录音（round robin）。"""

    def __init__(self, files, semis=0.0):
        # semis：把鼓的主音调到调内音（木鼓、手鼓都有明显音高）
        self.x = [shift(load(f), semis) for f in files]
        self.k = 0

    def get(self):
        x = self.x[self.k % len(self.x)]
        self.k += 1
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


def play(bank, busname, nm, t, dur, gain_db, pan=0.0, attack=0.004, release=0.5, human=0.005):
    p = midi(nm)
    x = bank.render(p, max_len=dur + release + 0.1)
    place(busname, x, t + rng.uniform(-human, human), gain=db(gain_db), pan=pan, dur=dur, attack=attack, release=release)


def hit(h, busname, t, gain_db, pan=0.0, dur=None, release=0.3, semis=0.0):
    x = h.get()
    if semis:
        x = shift(x, semis)
    place(busname, x, t, gain=db(gain_db), pan=pan, dur=dur, release=release)


EVENTS = []


def ev(kind, t, **kw):
    EVENTS.append(dict(kind=kind, t=round(t, 4), **kw))


# ------------------------------------------------------------------ 混响
def make_ir(rt60=2.4, length=3.2, pre=0.02):
    n = int(length * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2), np.float32)
    for c in range(2):
        noise = rng.standard_normal(n).astype(np.float32)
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
def score(B, P):
    fl, hp, vc, vcs, vct, vn, hn, mar, glk, tim = (B[k] for k in ('flute', 'harp', 'cello', 'cspic', 'ctrem', 'violin', 'horn', 'marimba', 'glock', 'timp'))

    def flute(nm, t, beats, g=-9, pan=0.12, attack=0.06, release=0.6):
        play(fl, 'flute', nm, t, beats * BEAT, g, pan=pan, attack=attack, release=release)

    def pad(inst, notes, t, dur, g, attack=0.6, release=1.4, pan=0.0, busn='strings'):
        for k, nm in enumerate(notes):
            play(inst, busn, nm, t + 0.015 * k, dur, g, pan=pan + 0.14 * (k - (len(notes) - 1) / 2), attack=attack, release=release)

    # ================= A：夜（0–6 s）
    play(vc, 'strings', 'G2', 0.0, 6.2, -16, pan=-0.15, attack=2.2, release=1.8)
    play(vc, 'strings', 'D3', 0.4, 5.8, -19, pan=0.15, attack=2.4, release=1.8)
    hit(P['belltree'], 'fx', 0.05, -18, pan=0.4)
    for b, nm, d in ((1, 'D5', 1), (2, 'E5', 1), (3, 'G5', 2), (5, 'A5', 1), (6, 'E5', 1), (7, 'D5', 2.6)):
        flute(nm, b * BEAT, d, g=-10)
        ev('fnote', b * BEAT, note=nm)
    play(hp, 'harp', 'G3', T(2), 2.0, -14, pan=-0.3, release=1.6, human=0)
    play(hp, 'harp', 'D4', T(3), 2.0, -15, pan=-0.2, release=1.6, human=0)
    ev('q', 0.6)

    # ================= B：活下去（6–18 s），Em | C | D | Em | C | D
    chords = {4: ('E2', 'B2'), 5: ('C2', 'G2'), 6: ('D2', 'A2'), 7: ('E2', 'B2'), 8: ('C2', 'G2'), 9: ('D2', 'A2')}
    arp = {4: ['E4', 'G4', 'B4', 'E5', 'B4', 'G4'], 5: ['C4', 'E4', 'G4', 'C5', 'G4', 'E4'], 6: ['D4', 'F#4', 'A4', 'D5', 'A4', 'F#4'],
           7: ['E4', 'G4', 'B4', 'E5', 'B4', 'G4'], 8: ['C4', 'E4', 'G4', 'C5', 'G4', 'E4'], 9: ['D4', 'A4', 'D5', 'A4', 'D4', 'A3']}
    for bar in range(4, 10):
        t0 = T(bar)
        root, fifth = chords[bar]
        lvl = {4: -3, 5: -1, 6: 0, 7: 0, 8: -2, 9: -8}[bar]
        # 大提琴跳弓：每八分音符一个，根音 / 五度交替
        for e in range(6):
            nm = [root, root, fifth, root, midi(root) + 12, fifth][e]
            play(vcs, 'strings', nm, t0 + e * BEAT / 2, 0.25, -8 + lvl + (2 if e == 0 else 0), pan=-0.2, release=0.15, human=0.004)
        # 木鼓：低 1 拍，高 2、3 拍与 3 拍后半
        if bar <= 8:
            hit(P['logLo'], 'drums', t0, -1 + lvl, pan=-0.1)
            hit(P['logHi'], 'drums', t0 + BEAT, -5 + lvl, pan=0.25)
            hit(P['logHi'], 'drums', t0 + 2 * BEAT, -5 + lvl, pan=0.25)
            hit(P['logHi'], 'drums', t0 + 2.5 * BEAT, -9 + lvl, pan=0.3)
            hit(P['conga'], 'drums', t0 + 1.5 * BEAT, -8 + lvl, pan=-0.35)
            if bar >= 5:
                hit(P['shaker'], 'drums', t0 + 0.5 * BEAT, -18 + lvl, pan=0.45)
                hit(P['shaker'], 'drums', t0 + 1.5 * BEAT, -20 + lvl, pan=0.45)
        for e in range(3):
            ev('pulse', t0 + e * BEAT, v=1.0 if e == 0 else 0.55)
        # 马林巴分解和弦（第 5 小节起）
        if bar >= 5:
            for e, nm in enumerate(arp[bar]):
                play(mar, 'mallet', nm, t0 + e * BEAT / 2, 0.5, -7 + lvl - (3 if e % 2 else 0), pan=0.3, release=0.8, human=0.003)
        # 弦乐长音垫底
        pad(vc, [root, fifth], t0, BAR, -20 + lvl, attack=0.4, release=0.8)
    # 四个“有用之物”：火、水、粮、屋顶，10.0 起每拍一个
    for i, (tt, nm) in enumerate(((10.0, 'D6'), (10.0 + BEAT, 'E6'), (10.0 + 2 * BEAT, 'G6'), (12.0, 'A6'))):
        play(glk, 'glock', nm, tt, 0.5, -16, pan=-0.3 + 0.2 * i, release=1.0, human=0)
        play(mar, 'mallet', midi(nm) - 12, tt, 0.6, -8, pan=-0.3 + 0.2 * i, release=0.9, human=0)
        ev('pop', tt, i=i)
    # 洞口：大提琴震音渐强（16–18 s），18.0 锣（弱）+ 定音鼓
    play(vct, 'strings', 'D2', 16.0, 2.1, -14, pan=0.0, attack=1.9, release=0.4)
    play(vct, 'strings', 'A2', 16.0, 2.1, -17, pan=0.1, attack=1.9, release=0.4)

    # ================= C：洞穴（18–30 s），Em Em | C Am | C D
    hit(P['gong_p'], 'fx', 18.0, -10, pan=0.0)
    play(tim, 'drums', 'E3', 18.0, 1.5, -6, pan=0.0, release=1.2, human=0)
    ev('cave', 18.0)
    cave = {10: ('E2', 'B2', ['E4', 'B4']), 11: ('E2', 'B2', ['G4', 'B4']), 12: ('C2', 'G2', ['E4', 'G4']),
            13: ('A1', 'E2', ['E4', 'A4']), 14: ('C2', 'G2', ['E4', 'G4', 'C5']), 15: ('D2', 'A2', ['F#4', 'A4', 'D5'])}
    for bar in range(10, 16):
        t0 = T(bar)
        root, fifth, top = cave[bar]
        g = -18 if bar < 14 else -14
        pad(vc, [midi(root) + 12, midi(fifth) + 12], t0, BAR, g, attack=0.7 if bar == 10 else 0.25, release=0.7)
        pad(vn, top, t0, BAR, -23 if bar < 14 else -17, attack=0.8 if bar in (10, 14) else 0.3, release=0.8)
        if bar <= 13:  # 心跳：lub–dub
            hit(P['bdrum'], 'drums', t0, -14, pan=0.0)
            hit(P['bdrum'], 'drums', t0 + 0.32, -20, pan=0.0)
            ev('heart', t0)
    # 手印：19.333 起每拍一只手（手鼓 + 竖琴）
    for i, nm in enumerate(['E4', 'G4', 'B4', 'E5']):
        tt = T(10, 2) + i * BEAT
        hit(P['tumba'] if i % 2 == 0 else P['conga'], 'drums', tt, -7, pan=-0.25 + 0.15 * i)
        play(hp, 'harp', nm, tt, 1.5, -12, pan=-0.25 + 0.15 * i, release=1.4, human=0)
        ev('hand', tt, i=i)
    # 野猪壁画：22.667 起竖琴缓慢上行（C 大三和弦 → A 小）
    for i, nm in enumerate(['C4', 'E4', 'G4', 'C5', 'E5', 'G5', 'A5', 'E5', 'C5']):
        tt = T(12, 1) + i * BEAT / 2
        play(hp, 'harp', nm, tt, 1.2, -15 - (i % 2), pan=0.3 - 0.06 * i, release=1.4, human=0)
    ev('paint', T(12, 1))
    # 圆号：“他们还是画了”（26.667）
    for b, nm, d, g in ((T(14, 1), 'E4', 2, -16), (T(15), 'F#4', 1.5, -15), (T(15, 1.5), 'A4', 1.5, -15)):
        play(hn, 'horn', nm, b, d * BEAT, g, pan=0.15, attack=0.25, release=0.9)
    play(hn, 'horn', 'C4', T(14, 1), 2 * BEAT, -20, pan=-0.15, attack=0.3, release=0.9)
    play(hn, 'horn', 'D4', T(15), 3 * BEAT, -20, pan=-0.15, attack=0.3, release=0.9)
    ev('still', T(14, 1))

    # ================= D：骨笛（30–38 s），G | Em | C | D
    bone = {16: ('G2', ['G3', 'D4', 'G4', 'B4', 'G4', 'D4']), 17: ('E2', ['E3', 'B3', 'E4', 'G4', 'E4', 'B3']),
            18: ('C2', ['C3', 'G3', 'C4', 'E4', 'C4', 'G3']), 19: ('D2', ['D3', 'A3', 'D4', 'F#4', 'D4', 'A3'])}
    mel = {16: [(0, 'B4', 1), (1, 'D5', 1), (2, 'E5', 1)],
           17: [(0, 'G5', 2), (2, 'E5', 1)],
           18: [(0, 'D5', 1), (1, 'E5', 0.5), (1.5, 'D5', 0.5), (2, 'B4', 1)],
           19: [(0, 'A4', 1.5), (1.5, 'B4', 0.5), (2, 'D5', 1.3)]}
    k = 0
    for bar in range(16, 20):
        t0 = T(bar)
        root, ar = bone[bar]
        for e, nm in enumerate(ar):
            play(hp, 'harp', nm, t0 + e * BEAT / 2, 0.9, -15 - (2 if e % 2 else 0), pan=-0.3, release=1.0, human=0.003)
        play(vc, 'strings', midi(root) + 12, t0, BAR, -20, pan=-0.1, attack=0.5, release=0.9)
        for b, nm, d in mel[bar]:
            flute(nm, t0 + b * BEAT, d, g=-7, pan=0.1)
            ev('note', t0 + b * BEAT, i=k, p=midi(nm))
            k += 1

    # ================= E：留白（38–44 s）
    pad(vc, ['E2', 'B2'], 38.0, 5.6, -22, attack=1.2, release=1.0)
    pad(vn, ['G4', 'B4', 'F#5'], 38.0, 5.6, -26, attack=1.5, release=1.0)
    for tt, nm in ((38.0, 'E5'), (39.333, 'B4'), (40.667, 'G4'), (42.0, 'F#4')):
        play(hp, 'harp', nm, tt, 1.5, -12, pan=0.2, release=1.8, human=0)
        ev('drop', tt)
    play(glk, 'glock', 'B6', 41.333, 0.5, -24, pan=-0.3, release=1.6, human=0)
    ev('quiet', 38.0)
    # 刮奏：43.0–43.9 G 大调上行
    gl = ['G3', 'A3', 'B3', 'D4', 'E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'G5', 'A5', 'B5', 'D6']
    for i, nm in enumerate(gl):
        play(hp, 'harp', nm, 43.0 + i * 0.065, 1.0, -11, pan=-0.45 + 0.065 * i, release=1.2, human=0)

    # ================= F：花开（44–58 s），G Em C D | G C D
    climax = {23: ('G2', ['G3', 'D4'], ['B4', 'D5', 'G5'], ['G3', 'B3', 'D4', 'G4', 'D4', 'B3']),
              24: ('E2', ['E3', 'B3'], ['B4', 'E5', 'G5'], ['E4', 'G4', 'B4', 'E5', 'B4', 'G4']),
              25: ('C2', ['C3', 'G3'], ['C5', 'E5', 'G5'], ['C4', 'E4', 'G4', 'C5', 'G4', 'E4']),
              26: ('D2', ['D3', 'A3'], ['A4', 'D5', 'F#5'], ['D4', 'F#4', 'A4', 'D5', 'A4', 'F#4']),
              27: ('G2', ['G3', 'D4'], ['B4', 'D5', 'G5'], ['G4', 'B4', 'D5', 'G5', 'D5', 'B4']),
              28: ('C2', ['C3', 'G3'], ['C5', 'E5', 'G5'], ['C5', 'E5', 'G5', 'C6', 'G5', 'E5']),
              29: ('D2', ['D3', 'A3'], ['A4', 'D5', 'F#5'], ['D5', 'F#5', 'A5', 'D6', 'A5', 'F#5'])}
    mel = {23: [(0, 'D6', 1.5), (1.5, 'B5', 0.5), (2, 'D6', 1)],
           24: [(0, 'E6', 2), (2, 'D6', 1)],
           25: [(0, 'G5', 1), (1, 'A5', 1), (2, 'B5', 1)],
           26: [(0, 'A5', 3)],
           27: [(0, 'D6', 1.5), (1.5, 'B5', 0.5), (2, 'D6', 1)],
           28: [(0, 'E6', 1), (1, 'G6', 1), (2, 'E6', 1)],
           29: [(0, 'D6', 1), (1, 'B5', 1), (2, 'A5', 1)]}
    ev('climax', 44.0)
    hit(P['crash'], 'fx', 44.0, -14, pan=0.2)
    for bar in range(23, 30):
        t0 = T(bar)
        root, low, high, ar = climax[bar]
        pad(vc, [root, midi(root) + 12] + low, t0, BAR, -9, attack=0.12, release=0.6)
        pad(vn, high, t0, BAR, -13, attack=0.2, release=0.6)
        pad(hn, [midi(low[0]), midi(low[1])], t0, BAR, -13, attack=0.15, release=0.6, busn='horn')
        for b, nm, d in mel[bar]:
            flute(nm, t0 + b * BEAT, d, g=-6, pan=0.15, attack=0.04, release=0.5)
            play(vn, 'strings', midi(nm) - 12, t0 + b * BEAT, d * BEAT, -10, pan=-0.25, attack=0.08, release=0.6)
        for e, nm in enumerate(ar):
            play(mar, 'mallet', nm, t0 + e * BEAT / 2, 0.5, -10 - (3 if e % 2 else 0), pan=0.35, release=0.8, human=0.003)
        for e in range(3):
            play(glk, 'glock', high[e], t0 + e * BEAT, 0.4, -19, pan=-0.4, release=1.0, human=0)
            ev('bloom', t0 + e * BEAT, bar=bar, b=e)
        # 节奏组
        hit(P['bdrum'], 'drums', t0, -6, pan=0.0)
        play(tim, 'drums', midi(root) + 12, t0, 1.2, -8, pan=0.0, release=0.8, human=0)
        hit(P['logLo'], 'drums', t0, -10, pan=-0.1)
        hit(P['logHi'], 'drums', t0 + BEAT, -12, pan=0.25)
        hit(P['logHi'], 'drums', t0 + 2 * BEAT, -12, pan=0.25)
        hit(P['logHi'], 'drums', t0 + 2.5 * BEAT, -16, pan=0.3)
        hit(P['conga'], 'drums', t0 + 1.5 * BEAT, -12, pan=-0.35)
        hit(P['shaker'], 'drums', t0 + 0.5 * BEAT, -20, pan=0.45)
        hit(P['shaker'], 'drums', t0 + 1.5 * BEAT, -22, pan=0.45)
    ev('title', 52.0)
    hit(P['crash'], 'fx', 52.0, -17, pan=-0.2)

    # ================= G：终章（58–66 s）
    tf = T(30)
    pad(vc, ['G2', 'D3', 'G3'], tf, 6.0, -10, attack=0.1, release=2.0)
    pad(vn, ['B4', 'D5', 'G5'], tf, 6.0, -14, attack=0.15, release=2.2)
    pad(hn, ['G3', 'D4'], tf, 5.0, -14, attack=0.15, release=2.0, busn='horn')
    play(tim, 'drums', 'G3', tf, 2.0, -7, release=1.5, human=0)
    hit(P['bdrum'], 'drums', tf, -8)
    hit(P['gong_p'], 'fx', tf, -14)
    flute('G5', tf, 6, g=-8, attack=0.05, release=1.8)
    for i, nm in enumerate(['G4', 'B4', 'D5', 'G5', 'B5', 'D6']):
        play(hp, 'harp', nm, tf + 2.0 + i * BEAT / 2, 3.0, -11, pan=-0.3 + 0.12 * i, release=2.5, human=0)
    play(glk, 'glock', 'G6', tf + 4.0, 1.0, -18, pan=0.3, release=2.5, human=0)
    play(fl, 'flute', 'D6', tf + 4.0, 2.4, -16, pan=0.1, attack=0.3, release=1.5)
    ev('final', tf)


# ------------------------------------------------------------------ 主程序
def main(V, OUT):
    os.makedirs(OUT, exist_ok=True)
    pk = lambda pat: (lambda f: (re.search(pat, f).group(1) if re.search(pat, f) else None))
    S = lambda *p: os.path.join(V, *p)
    B = {
        'flute': Bank('flute', files_in(S('Woodwinds/Flute/susNV'), r'_v1_1\.wav$'), pk(r'susNV_([A-G]#?\d)_')),
        'harp': Bank('harp', files_in(S('Strings/Harp'), r'\.wav$'), pk(r'KSHarp_([A-G]#?\d)_')),
        'cello': Bank('cello', files_in(S('Strings/Cello Section/susvib'), r'_v1_1\.wav$'), pk(r'susvib_([A-G]#?\d)_')),
        'cspic': Bank('cspic', files_in(S('Strings/Cello Section/spic'), r'_v1_RR1\.wav$'), pk(r'spic_([A-G]#?\d)_')),
        'ctrem': Bank('ctrem', files_in(S('Strings/Cello Section/trem'), r'_v1_1\.wav$'), pk(r'trem_([A-G]#?\d)_')),
        'violin': Bank('violin', files_in(S('Strings/Violin Section/susVib'), r'_v1\.wav$'), pk(r'susVib_([A-G]#?\d)_')),
        # 圆号：低音样本基频弱，单看谐波乘积谱会高估一个八度；按谐波间距核对过，整体比文件名高一个八度（中位数结果与之一致）
        'horn': Bank('horn', files_in(S('Brass/F Horn/sus'), r'(_v2_1|D4_v1_1|F4_v1_1)\.wav$'), pk(r'sus_([A-G]#?\d)_')),
        'marimba': Bank('marimba', files_in(S('Percussion/Marimba'), r'\.wav$'), pk(r'Outrigger_([A-G]#?\d)_')),
        'glock': Bank('glock', files_in(S('Percussion/Glock'), r'medium'), pk(r'_([A-G]#?\d)\.wav'), force_off=1),
    }
    # 定音鼓：文件名不带音名。音高取 (1,1) 主振模（其上约 1.5 倍、2 倍处各有一个强峰），
    # 由频谱峰值人工核对得出；谐波乘积谱在这里会落到不存在的低频上，不能用
    TIMP = {1: 41.5, 2: 46.8, 3: 49.5, 4: 52.4, 5: 54.5}
    tim = Bank.__new__(Bank)
    tim.name, tim.s, tim.off = 'timp', [], 0
    for k, m in TIMP.items():
        x = load(S('Percussion/Timpani', f'Timpani{k}_Hit_v3_rr1_Sum.wav'))
        tim.s.append([m, x, f'Timpani{k}', m])
    tim.s.sort(key=lambda r: r[0])
    B['timp'] = tim
    for k, b in B.items():
        print(k, b.report())

    P = {
        # 实测主音：低木鼓 A2−0.4、高木鼓 D#3+0.0、康加 E3−0.1、通巴 C#3−0.0、大鼓 E2+0.2
        'logLo': Hits(files_in(S('Percussion'), r'^LogDrumLo_MedM_v2_rr[12]_Sum'), semis=43 - 44.63),   # → G2
        'logHi': Hits(files_in(S('Percussion'), r'^LogDrumHi_MedM_v2_rr[12]_Sum'), semis=52 - 51.02),   # → E3
        'conga': Hits(files_in(S('Percussion'), r'^Conga-HitN_v2_rr[12]_Sum')),
        'tumba': Hits(files_in(S('Percussion'), r'^Tumba-HitN_v2_rr[12]_Sum'), semis=47 - 48.96),       # → B2
        'shaker': Hits(files_in(S('Percussion'), r'^Tamb1-Shake_v1_rr[12]_Sum')),
        'bdrum': Hits(files_in(S('Percussion'), r'^BDrumNewhit_v4_rr[12]_Sum')),
        'belltree': Hits(files_in(S('Percussion'), r'^BellTree_Stroke2_v1_Sum')),
        'gong_p': Hits([S('Percussion/gongHit_p.wav')]),
        'crash': Hits([S('Percussion/cymbal-crash1_mp_rr1.wav')]),
    }
    score(B, P)
    # 吊镲渐强：最响处对齐 44.0（进入花开）与 52.0（标题）
    cym = load(S('Percussion/susCymb1-cresc-Short_v1.wav'))
    env = np.convolve(np.abs(cym).mean(axis=1), np.ones(960) / 960, mode='same')
    pkx = int(np.argmax(env))
    seg = cym[:pkx + int(0.04 * SR)]
    for t_end, g in ((44.0, -14), (52.0, -19)):
        place('fx', seg, t_end - pkx / SR, gain=db(g), attack=0.3, release=0.05)

    gains = {'flute': 0.0, 'harp': 6.0, 'strings': 1.0, 'horn': 0.0, 'mallet': 0.0, 'glock': 12.0, 'drums': 0.0, 'fx': 2.0}
    gains.update(json.loads(os.environ.get('GAINS', '{}')))
    sends = {'flute': 0.32, 'harp': 0.35, 'strings': 0.38, 'horn': 0.4, 'mallet': 0.25, 'glock': 0.4, 'drums': 0.18, 'fx': 0.3}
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
    nf = int(1.5 * SR)
    mix[-nf:] *= np.linspace(1, 0, nf)[:, None] ** 2
    target = -14.0
    g = db(target - lufs(mix))
    mix *= g
    pk_ = np.abs(mix).max()
    ceil = db(-2.5)   # AAC 编码后真峰值会比采样峰值高约 1.2 dB，留够余量
    if pk_ > ceil * 0.8:
        knee = ceil * 0.8
        over = np.abs(mix) > knee
        mix = np.where(over, np.sign(mix) * (knee + (ceil - knee) * np.tanh((np.abs(mix) - knee) / (ceil - knee))), mix)
    print('LUFS', round(lufs(mix), 2), 'peak dBFS', round(20 * np.log10(np.abs(mix).max()), 2))
    sf.write(os.path.join(OUT, 'bgm.wav'), mix, SR, subtype='PCM_24')
    os.makedirs(os.path.join(OUT, 'stems'), exist_ok=True)
    for k, y in stems.items():
        sf.write(os.path.join(OUT, 'stems', k + '.wav'), (y[:int(DUR * SR)] * g).astype(np.float32), SR, subtype='FLOAT')
    EVENTS.sort(key=lambda e: e['t'])
    with open(os.path.join(OUT, 'events.json'), 'w') as f:
        json.dump({'duration': DUR, 'bpm': 90, 'meter': '3/4', 'events': EVENTS}, f, ensure_ascii=False)
    print('events', len(EVENTS))


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
