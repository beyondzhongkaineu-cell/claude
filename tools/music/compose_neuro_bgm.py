#!/usr/bin/env python3
"""
Lumora Neural — 神经元版自适应配乐（全部为真实乐器录音采样编排，无任何合成音色）

声源：VS Chamber Orchestra 2: Community Edition（Versilian Studios，CC0 1.0），真实乐手录音。

与光纤版不同，这一版为“滚动叙事”服务：
  · 四条同步分轨（stems），网页按滚动所在场景实时调整各轨音量：
      pad    弦乐长音铺底（大提琴/中提琴/小提琴组 + 低音提琴）+ 长笛
      pulse  “放电节奏”：拨弦（小/中/大提琴组 pizzicato）+ 马林巴重音 + 跳跃式传导的马林巴/木琴快速上行
      melody 立式钢琴旋律 + 竖琴分解和弦
      spark  钟琴点缀、三角铁、铃树、尼泊尔铃（“突触连接”的闪光）
  · 导出事件表 events.json：每个拨弦/马林巴/钟琴音符的精确时刻，网页据此让动作电位、突触闪光“卡”在音符上。
  · 场景音效（one-shot，同样是真实录音）：竖琴+钟琴滑奏（生长）、定音鼓+镲（高潮）、锣刮（潜入轴突）、
    尼泊尔铃（新神经元苏醒）、单音钟琴（每一个新连接形成时，量化到 16 分音符播放）。
  · 完整混音 full.mp3：本地双击打开（file://）时的回退。

调性：D 自然小调；和声 Dm9 → Gm9 → B♭maj7(♯11) → A7sus4，每和弦 2 小节；80 BPM，32 小节循环（96 s）。

用法：python3 compose_neuro_bgm.py <VSCO-2-CE 目录> <输出目录>
"""
import os
import re
import sys
import json
import math
import glob
import random
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, fftconvolve, butter, sosfilt

SR = 44100
BPM = 80.0
BEAT = 60.0 / BPM          # 0.75 s
E8 = BEAT / 2              # 八分音符 0.375 s
E16 = BEAT / 4             # 十六分音符 0.1875 s
BAR = BEAT * 4             # 3 s
CYCLE_BARS = 8
CYCLES = 4
LOOP = CYCLE_BARS * CYCLES * BAR   # 96 s
TAIL = 7.0
TOTAL = int((LOOP + TAIL) * SR)

rng = random.Random(20261128)

NOTE_INDEX = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6,
              'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def name_to_midi(name):
    m = re.match(r'^([A-G](?:#|b)?)(-?\d)$', name)
    if not m:
        raise ValueError(name)
    return 12 * (int(m.group(2)) + 1) + NOTE_INDEX[m.group(1)]


n = name_to_midi


def db(v):
    return 10 ** (v / 20.0)


def normalize_loudness(x, target_db=-20.0):
    mono = x.mean(axis=1)
    win = int(SR * 0.4)
    if len(mono) <= win:
        rms = float(np.sqrt((mono ** 2).mean()) + 1e-9)
    else:
        c = np.cumsum(np.concatenate([[0.0], mono.astype(np.float64) ** 2]))
        rms = float(np.sqrt((c[win:] - c[:-win]).max() / win) + 1e-9)
    return (x * (10 ** (target_db / 20) / rms)).astype(np.float32)


def load_wav(path):
    x, sr = sf.read(path, dtype='float32', always_2d=True)
    if sr != SR:
        x = resample_poly(x, SR, sr, axis=0).astype(np.float32)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    return x[:, :2]


def shift(x, semis):
    if abs(semis) < 1e-6:
        return x
    ratio = Fraction(2 ** (-semis / 12.0)).limit_denominator(400)
    return resample_poly(x, ratio.numerator, ratio.denominator, axis=0).astype(np.float32)


def trim_lead(x):
    env = np.abs(x).max(axis=1)
    thr = env.max() * 0.004
    idx = int(np.argmax(env > thr))
    return x[max(0, idx - int(0.004 * SR)):]


LAYER_GAIN = {1: 1.0, 2: 1.15, 3: 1.25}


class Bank:
    """一种乐器：[(midi, layer, path)]；offset 为“文件名音高 → 实测音高”的修正（逐一实测）。"""

    def __init__(self, label, entries):
        self.label = label
        self.entries = entries
        self.cache = {}
        if not entries:
            raise RuntimeError(f'empty bank {label}')

    def render(self, midi, layer=None):
        layers = sorted({e[1] for e in self.entries})
        lay = layers[0] if layer is None else min(layers, key=lambda l: abs(l - layer))
        cands = [e for e in self.entries if e[1] == lay]
        best = min(cands, key=lambda e: abs(e[0] - midi))
        same = [e for e in cands if e[0] == best[0]]
        e = rng.choice(same)
        key = (e[2], midi - e[0])
        if key not in self.cache:
            x = trim_lead(shift(load_wav(e[2]), midi - e[0]))
            self.cache[key] = normalize_loudness(x) * LAYER_GAIN.get(e[1], 1.0)
        return self.cache[key]


def bank_from(pattern, regex, offset, layer_fn, exclude=()):
    out = []
    for p in glob.glob(pattern):
        b = os.path.basename(p)
        if any(x in b for x in exclude):
            continue
        m = re.match(regex, b)
        if m:
            out.append((name_to_midi(m.group('note')) + offset, layer_fn(m), p))
    return out


def load_banks(V):
    B = {}
    B['cello'] = Bank('cello', bank_from(f'{V}/Strings/Cello Section/susvib/*.wav', r'susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12, lambda m: int(m.group('v'))))
    B['viola'] = Bank('viola', bank_from(f'{V}/Strings/Viola Section/susvib/*.wav', r'ViolaEns_susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12, lambda m: int(m.group('v'))))
    B['violin'] = Bank('violin', bank_from(f'{V}/Strings/Violin Section/susVib/*.wav', r'VlnEns_susVib_(?P<note>[A-G]#?\d)_v(?P<v>\d)\.wav', 12, lambda m: int(m.group('v'))))
    B['bass'] = Bank('bass', bank_from(f'{V}/Strings/Solo Contrabass/SusNV/*.wav', r'BKCtbss_SusNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12, lambda m: int(m.group('v'))))
    B['vln_pz'] = Bank('vln_pz', bank_from(f'{V}/Strings/Violin Section/Pizz/*.wav', r'VlnEns_Pizz_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12, lambda m: int(m.group('v'))))
    B['vla_pz'] = Bank('vla_pz', bank_from(f'{V}/Strings/Viola Section/pizz/*.wav', r'ViolaEns_pizz_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12, lambda m: int(m.group('v'))))
    B['vc_pz'] = Bank('vc_pz', bank_from(f'{V}/Strings/Cello Section/pizzT/*.wav', r'pizzT_(?P<note>[A-G]#?\d)_v(?P<v>\d)_RR\d\.wav', 12, lambda m: int(m.group('v'))))
    B['marimba'] = Bank('marimba', bank_from(f'{V}/Percussion/Marimba/*.wav', r'Marimba_hit_Outrigger_(?P<note>[A-G]#?\d)_loud_\d+\.wav', 12, lambda m: 1))
    B['xylo'] = Bank('xylo', bank_from(f'{V}/Percussion/Xylo/*.wav', r'Xylo_Medium_(?P<note>[A-G]#?\d)_ff_\d+_far\.wav', 12, lambda m: 1))
    pdyn = {'pp': 1, 'mf': 2, 'f': 3}
    B['piano'] = Bank('piano', bank_from(f'{V}/Keys/Upright Nr1/*.wav', r'UR1_(?P<note>[A-G]#?\d)_(?P<d>pp|mf|f)_RR\d\.wav', 0, lambda m: pdyn[m.group('d')]))
    B['harp'] = Bank('harp', bank_from(f'{V}/Strings/Harp/*.wav', r'KSHarp_(?P<note>[A-G]#?\d)_(?P<d>[a-z]+)\.wav', 0, lambda m: 1))
    B['glock'] = Bank('glock', bank_from(f'{V}/Percussion/Glock/*.wav', r'glock_medium_(?P<note>[A-G]#?\d)\.wav', 12, lambda m: 1))
    B['flute'] = Bank('flute', bank_from(f'{V}/Woodwinds/Flute/susNV/*.wav', r'LDFlute_susNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12, lambda m: int(m.group('v'))))
    return B


def fx(V, rel, semis=0.0, norm=True):
    x = shift(load_wav(os.path.join(V, rel)), semis)
    return normalize_loudness(x) if norm else x


# ───────────────────────────── 混音核心（按分轨） ─────────────────────────────
STEMS = ('pad', 'pulse', 'melody', 'spark')
buses = {s: {} for s in STEMS}       # stem → {bus: buffer}
EVENTS = {'pulse': [], 'run': [], 'spark': [], 'melody': [], 'bars': [], 'chords': []}


def bus(stem, name):
    d = buses[stem]
    if name not in d:
        d[name] = np.zeros((TOTAL, 2), dtype=np.float32)
    return d[name]


def place(stem, busname, audio, t, gain=1.0, pan=0.0, dur=None, attack=0.0, release=0.6, total=TOTAL, target=None):
    start = int(round(t * SR))
    x = audio
    if dur is not None:
        x = x[:int((dur + release) * SR)]
    x = x.copy()
    L = len(x)
    if L == 0:
        return
    if attack > 0:
        a = min(L, int(attack * SR))
        x[:a] *= (np.linspace(0, 1, a) ** 2)[:, None]
    if dur is not None:
        r0 = int(dur * SR)
        if r0 < L:
            x[r0:] *= (np.cos(np.linspace(0, np.pi / 2, L - r0)) ** 2)[:, None]
    else:
        f = min(L, int(0.06 * SR))
        x[L - f:] *= np.linspace(1, 0, f)[:, None]
    ang = (pan + 1) * np.pi / 4
    gl, gr = np.cos(ang) * math.sqrt(2), np.sin(ang) * math.sqrt(2)
    if start < 0:
        x = x[-start:]
        start = 0
        L = len(x)
    buf = target if target is not None else bus(stem, busname)
    end = min(len(buf), start + L)
    if end <= start:
        return
    seg = x[:end - start]
    buf[start:end, 0] += seg[:, 0] * gain * gl
    buf[start:end, 1] += seg[:, 1] * gain * gr


def human(t, amt=0.008):
    return t + rng.uniform(-amt, amt)


# ───────────────────────────── 乐谱 ─────────────────────────────
CHORDS = [
    dict(name='Dm9', root='D2', bass='D2', cello=['D3', 'A3'], viola=['F4', 'C5'],
         pz=['D4', 'F4', 'A4', 'C5', 'E5'], arp=['D4', 'A4', 'E5', 'F5'],
         mel=[('A5', 0, 5), ('G5', 5, 1), ('F5', 6, 2), ('E5', 8, 6), ('D5', 14, 2)]),
    dict(name='Gm9', root='G1', bass='G1', cello=['G2', 'D3'], viola=['Bb3', 'F4'],
         pz=['G3', 'Bb3', 'D4', 'F4', 'A4'], arp=['D4', 'Bb4', 'F5', 'A5'],
         mel=[('F5', 0, 4), ('D5', 4, 2), ('Bb4', 6, 2), ('A4', 8, 8)]),
    dict(name='Bbmaj7#11', root='Bb1', bass='Bb1', cello=['Bb2', 'F3'], viola=['D4', 'A4'],
         pz=['Bb3', 'D4', 'F4', 'A4', 'E5'], arp=['F4', 'A4', 'D5', 'E5'],
         mel=[('D5', 0, 3), ('E5', 3, 3), ('F5', 6, 2), ('A5', 8, 6), ('G5', 14, 2)]),
    dict(name='A7sus4', root='A1', bass='A1', cello=['A2', 'E3'], viola=['D4', 'G4'],
         pz=['A3', 'D4', 'E4', 'G4', 'A4'], arp=['E4', 'A4', 'D5', 'G5'],
         mel=[('E5', 0, 4), ('D5', 4, 2), ('E5', 6, 2), ('A4', 8, 8)]),
]

# “放电”节奏（每 2 小节 = 16 个八分音符；2 = 重音放电，1 = 普通放电，0 = 静息）
SPIKE_PATTERNS = [
    [2, 0, 0, 1, 0, 0, 1, 0, 2, 0, 0, 1, 0, 1, 0, 0],   # 稀疏
    [2, 0, 1, 1, 0, 1, 0, 1, 2, 0, 1, 0, 0, 1, 1, 0],   # 中等
    [2, 1, 0, 1, 1, 0, 1, 1, 2, 0, 1, 1, 0, 1, 1, 1],   # 密集
    [2, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 1, 0, 0, 1, 0],   # 回落
]
# 每个和弦段末尾的“簇状放电”（burst：4 个十六分音符）
BURST_AT = {0: [], 1: [3], 2: [1, 3], 3: [3]}
# 跳跃式传导：马林巴/木琴十六分音符快速上行（D 小调五声音阶）
RUN_NOTES = ['D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5', 'C6', 'D6', 'F6']
RUN_CYCLES = (1, 2, 3)


def write_score(B, V):
    belltree = [fx(V, f'Percussion/BellTree_Stroke{i}_v1_Sum.wav') for i in (1, 2, 3, 4)]
    tri = [fx(V, f'Percussion/Triangle3-Hit_v1_rr{i}_Sum.wav') for i in (1, 2)]
    cym_bow = [fx(V, f'Percussion/susCymb1-bow-{i}.wav') for i in (1, 2, 3, 4)]
    nep = fx(V, 'Miscellania Raw/Misc 2/NepaleseBells/fx3_short_r01_main.wav', semis=-2)   # E/B → D/A

    CYC_DB = [-4.0, -2.0, 0.0, -3.0]
    for cyc in range(CYCLES):
        cdb = CYC_DB[cyc]
        for ci, ch in enumerate(CHORDS):
            t0 = (cyc * CYCLE_BARS + ci * 2) * BAR
            span = 2 * BAR
            EVENTS['chords'].append([round(t0, 4), ch['name'], n(ch['root'])])
            EVENTS['bars'] += [round(t0, 4), round(t0 + BAR, 4)]

            # ═════ PAD：弦乐长音铺底 ═════
            place('pad', 'bass', B['bass'].render(n(ch['bass']), 1), human(t0, 0.02),
                  gain=db(-11 + cdb), pan=0.3, dur=span + 0.2, attack=0.9, release=1.6)
            for k, nn in enumerate(ch['cello']):
                place('pad', 'strings', B['cello'].render(n(nn), 1 if cyc != 2 else 3), human(t0 + 0.04 * k, 0.03),
                      gain=db(-10 + cdb), pan=0.2 + 0.06 * k, dur=span + 0.2, attack=0.8, release=1.8)
            for k, nn in enumerate(ch['viola']):
                place('pad', 'strings', B['viola'].render(n(nn), 1 if cyc != 2 else 2), human(t0 + 0.06 * k, 0.03),
                      gain=db(-13 + cdb), pan=-0.05 + 0.1 * k, dur=span + 0.2, attack=1.1, release=1.8)
            for k, nn in enumerate(['E5', 'A5']):
                place('pad', 'strings', B['violin'].render(n(nn), 1), human(t0 + 0.08 * k, 0.04),
                      gain=db(-17 + cdb), pan=-0.4 - 0.1 * k, dur=span + 0.3, attack=1.6, release=2.2)
            if cyc == 3:   # 回落轮：长笛的空气感长音
                for k, nn in enumerate(['A5', 'E5'] if ci % 2 == 0 else ['D5', 'A5']):
                    place('pad', 'flute', B['flute'].render(n(nn), 1), human(t0 + 0.3 * k, 0.03),
                          gain=db(-20), pan=0.45 - 0.25 * k, dur=span - 0.4, attack=1.4, release=1.8)

            # ═════ PULSE：拨弦“放电” ═════
            pat = SPIKE_PATTERNS[cyc]
            pz = ch['pz']
            for e in range(16):
                v = pat[e]
                if not v:
                    continue
                tt = human(t0 + e * E8, 0.004)
                acc = 0.0 if v == 2 else -3.5
                # 音高：在和弦音上“游走”，重音落根音附近
                idx = (e * 3 + ci + cyc) % len(pz) if v == 1 else 0
                note = n(pz[idx])
                inst = 'vln_pz' if note >= n('A4') else 'vla_pz'
                place('pulse', 'pizz', B[inst].render(note, 2 if v == 2 else 1), tt,
                      gain=db(-9 + acc + cdb * 0.5), pan=rng.uniform(-0.35, 0.35), release=0.5)
                if v == 2:
                    # 重音：大提琴拨弦根音 + 马林巴
                    place('pulse', 'pizz', B['vc_pz'].render(n(ch['cello'][0]), 2), tt,
                          gain=db(-8 + cdb * 0.5), pan=0.25, release=0.6)
                    place('pulse', 'mallet', B['marimba'].render(note + 12 if note < n('C5') else note), tt + 0.002,
                          gain=db(-15 + cdb * 0.5), pan=-0.2, release=0.8)
                EVENTS['pulse'].append([round(tt, 4), 1.0 if v == 2 else 0.62, note])
            # 簇状放电（burst）：本和弦段第 2 小节末拍的 4 个十六分音符
            for b in BURST_AT[cyc]:
                if b != ci:
                    continue
                base = t0 + BAR + 3 * BEAT
                for k in range(4):
                    tt = human(base + k * E16, 0.003)
                    note = n(pz[(k + 1) % len(pz)]) + (12 if k == 3 else 0)
                    place('pulse', 'pizz', B['vln_pz'].render(note, 1), tt, gain=db(-12 + cdb * 0.5),
                          pan=-0.3 + 0.2 * k, release=0.4)
                    EVENTS['pulse'].append([round(tt, 4), 0.5, note])
            # 跳跃式传导：A7sus4 段（第 7–8 小节）的第 2 小节，马林巴 + 木琴十六分音符上行
            if ci == 3 and cyc in RUN_CYCLES:
                base = t0 + BAR + BEAT
                for k, nn in enumerate(RUN_NOTES):
                    tt = base + k * E16
                    place('pulse', 'mallet', B['marimba'].render(n(nn)), tt, gain=db(-13 + 0.5 * k / 11 * 6),
                          pan=-0.5 + k / 11, release=0.7)
                    if k % 2 == 1:
                        place('pulse', 'mallet', B['xylo'].render(n(nn) + 12), tt + 0.003, gain=db(-22), pan=0.4, release=0.5)
                    EVENTS['run'].append([round(tt, 4), k, n(nn)])

            # ═════ MELODY：竖琴分解和弦 + 钢琴旋律 ═════
            for bar in range(2):
                for e in range(8):
                    tt = t0 + bar * BAR + e * E8
                    order = [0, 1, 2, 1, 3, 1, 2, 1] if bar == 0 else [0, 1, 2, 3, 2, 1, 2, 3]
                    note = n(ch['arp'][order[e]])
                    accd = 0.0 if e in (0, 4) else (-2.0 if e % 2 == 0 else -3.5)
                    place('melody', 'harp', B['harp'].render(note), human(tt, 0.01),
                          gain=db(-13 + accd + cdb), pan=-0.18, dur=BEAT * 2.2, release=1.6)
            if cyc >= 1:
                for (nn, s8, d8) in ch['mel']:
                    tt = human(t0 + s8 * E8, 0.012)
                    up = 12 if cyc == 3 else 0
                    acc = 0.0 if d8 >= 5 else -2.5
                    place('melody', 'piano', B['piano'].render(n(nn) + up, 1), tt,
                          gain=db(-7.5 + acc + cdb), pan=0.1, dur=max(d8 * E8, BEAT) + 0.6, release=1.8)
                    EVENTS['melody'].append([round(tt, 4), n(nn) + up, round(d8 * E8, 3)])

            # ═════ SPARK：钟琴闪光（突触连接） ═════
            # 每 2 小节的若干反拍上落下钟琴音（取和弦音中最亮的两个）
            spark_slots = {0: [7, 13], 1: [3, 7, 13], 2: [3, 7, 11, 13, 15], 3: [7, 13]}[cyc]
            bright = [x for x in pz if n(x) >= n('D4')][-3:]
            for j, e in enumerate(spark_slots):
                tt = human(t0 + e * E8, 0.004)
                note = n(bright[(j + ci) % len(bright)]) + 24
                place('spark', 'glock', B['glock'].render(note), tt, gain=db(-14 + cdb * 0.5),
                      pan=rng.uniform(-0.5, 0.5), release=1.4)
                EVENTS['spark'].append([round(tt, 4), 0.8, note])
        # 每轮开头：三角铁 + 弓擦吊镲；第 3 轮前铃树；第 1 轮尼泊尔铃（D/A）
        tc = cyc * CYCLE_BARS * BAR
        place('spark', 'metal', rng.choice(tri), tc + 0.003, gain=db(-22), pan=0.4)
        place('spark', 'metal', rng.choice(cym_bow), tc + 0.05, gain=db(-20), pan=rng.uniform(-0.4, 0.4), dur=6.0, attack=0.05, release=2.5)
        if cyc == 2:
            place('spark', 'metal', belltree[1], tc - 0.6, gain=db(-17), pan=-0.3)
        if cyc == 0:
            place('spark', 'metal', nep, tc + 0.01, gain=db(-19), pan=0.2)
            EVENTS['spark'].append([round(tc + 0.01, 4), 1.0, n('D6')])

    for k in EVENTS:
        if k != 'chords':
            EVENTS[k].sort(key=lambda e: e if isinstance(e, float) else e[0])


# ───────────────────────────── 场景音效（one-shot） ─────────────────────────────
def render_stingers(B, V):
    out = {}
    L = int(5.5 * SR)

    def buf():
        return np.zeros((L, 2), np.float32)

    # grow：竖琴五声音阶上行滑奏 + 钟琴五声滑奏（实录，降半音成 D 小调五声）
    g = buf()
    gl_notes = ['D3', 'F3', 'G3', 'A3', 'C4', 'D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5', 'C6', 'D6']
    for k, nn in enumerate(gl_notes):
        place(None, None, B['harp'].render(n(nn)), 0.02 + k * 0.06 * (1 - k / 40), gain=db(-9 - 0.15 * k), pan=-0.4 + 0.05 * k, release=1.5, target=g)
    gg = fx(V, 'Miscellania Raw/Misc 2/glock_glisses/glock_fx_up_pentatonic_med_01.wav', semis=-1)
    place(None, None, gg, 0.25, gain=db(-20), pan=0.3, dur=2.6, release=1.2, target=g)
    out['grow'] = g
    # surge：定音鼓（调到 D2）+ 吊镲 + 大提琴/低音提琴拨弦 D + 竖琴低音 D
    s = buf()
    place(None, None, fx(V, 'Percussion/Timpani/Timpani1_Hit_v3_rr1_Sum.wav', semis=-3.46), 0.0, gain=db(-6), target=s)
    place(None, None, fx(V, 'Percussion/cymbal-crash1_mf_rr1.wav'), 0.005, gain=db(-13), pan=0.2, target=s)
    place(None, None, B['vc_pz'].render(n('D3'), 2), 0.0, gain=db(-8), pan=-0.2, target=s)
    place(None, None, B['harp'].render(n('D2')), 0.0, gain=db(-10), target=s)
    out['surge'] = s
    # dive：锣刮（实录）
    d = buf()
    place(None, None, fx(V, 'Percussion/gongscrape_pp.wav'), 0.0, gain=db(-10), dur=4.6, release=0.8, target=d)
    out['dive'] = d
    # awaken：尼泊尔铃（降两个半音成 D/A）+ 钟琴 A6
    a = buf()
    place(None, None, fx(V, 'Miscellania Raw/Misc 2/NepaleseBells/fx3_short_r04_main.wav', semis=-2), 0.0, gain=db(-10), target=a)
    place(None, None, B['glock'].render(n('A6')), 0.01, gain=db(-15), pan=0.3, target=a)
    out['awaken'] = a
    # 单音钟琴（新连接形成时由网页量化播放）：D 小调五声音阶两个八度
    for nn in ['D6', 'F6', 'G6', 'A6', 'C7', 'D7', 'F7']:
        p = np.zeros((int(2.2 * SR), 2), np.float32)
        place(None, None, B['glock'].render(n(nn)), 0.0, gain=db(-12), release=1.0, target=p)
        out['ping_' + nn.replace('#', 's')] = p
    return out


# ───────────────────────────── 混响与母带 ─────────────────────────────
def make_ir(rt60=3.2, length=5.0, predelay=0.022, seed=11):
    r = np.random.default_rng(seed)
    N = int(length * SR)
    t = np.arange(N) / SR
    decay = np.exp(-6.907755 * t / rt60)
    ir = np.zeros((N, 2), dtype=np.float32)
    for c in range(2):
        noise = r.standard_normal(N).astype(np.float32)
        out = np.zeros(N, dtype=np.float32)
        seg = int(0.25 * SR)
        for s in range(0, N, seg):
            cut = 9000 * math.exp(-(s / SR) / 1.6) + 1400
            sos = butter(2, min(cut, SR * 0.45) / (SR / 2), btype='low', output='sos')
            lo = max(0, s - 512)
            chunk = sosfilt(sos, noise[lo:s + seg])[s - lo:]
            out[s:s + len(chunk)] = chunk[:N - s]
        ir[:, c] = out * decay
    for k, (dl, gn) in enumerate([(0.011, 0.5), (0.019, 0.38), (0.027, 0.3), (0.041, 0.22), (0.053, 0.16)]):
        i = int(dl * SR)
        ir[i, k % 2] += gn
        ir[i + int(0.003 * SR), (k + 1) % 2] += gn * 0.7
    ir = np.concatenate([np.zeros((int(predelay * SR), 2), np.float32), ir])
    ir /= np.sqrt((ir ** 2).sum(axis=0, keepdims=True))
    return ir


def hp(x, f):
    return sosfilt(butter(2, f / (SR / 2), btype='high', output='sos'), x, axis=0).astype(np.float32)


def lp(x, f):
    return sosfilt(butter(2, f / (SR / 2), btype='low', output='sos'), x, axis=0).astype(np.float32)


BUS_HP = {'bass': 40, 'strings': 62, 'flute': 200, 'pizz': 90, 'mallet': 110, 'harp': 120, 'piano': 120,
          'glock': 300, 'metal': 90}
BUS_SEND = {'bass': 0.3, 'strings': 0.5, 'flute': 0.6, 'pizz': 0.34, 'mallet': 0.4, 'harp': 0.46, 'piano': 0.5,
            'glock': 0.62, 'metal': 0.7}


def process(dry_bus_dict, ir, total):
    dry = np.zeros((total, 2), np.float32)
    wet_in = np.zeros((total, 2), np.float32)
    for name, b in dry_bus_dict.items():
        x = hp(b, BUS_HP.get(name, 40))
        if name == 'bass':
            x = lp(x, 2200)
        dry += x
        wet_in += x * BUS_SEND.get(name, 0.4)
    wet = np.stack([fftconvolve(wet_in[:, c], ir[:, c])[:total] for c in range(2)], axis=1).astype(np.float32)
    mix = hp(dry + wet * 0.62, 36)
    mix = mix + 0.26 * hp(hp(mix, 5000), 5000)
    return mix


def main():
    V, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    B = load_banks(V)
    for k, b in B.items():
        print(f'{k:8s} samples={len(b.entries):3d} range={min(e[0] for e in b.entries)}..{max(e[0] for e in b.entries)}')
    write_score(B, V)
    ir = make_ir()
    stems = {}
    for s in STEMS:
        print('processing stem', s)
        stems[s] = process(buses[s], ir, TOTAL)
    # 统一电平：完整混音（各轨增益 1）RMS ≈ -19.5 dBFS；所有分轨同一系数，保持相对平衡。
    # 拨弦/马林巴的瞬态让叠加峰值可能略超 0 dBFS——网页端在总线上有限幅器兜底；单轨峰值保证 < -1 dBFS。
    full = sum(stems.values())
    rms = float(np.sqrt((full[:int(LOOP * SR)] ** 2).mean()))
    k = 10 ** (-19.5 / 20) / rms
    stem_peak = max(float(np.abs(x).max()) for x in stems.values()) * k
    if stem_peak > 0.89:
        k *= 0.89 / stem_peak
    fade = int(1.2 * SR)
    for s in STEMS:
        stems[s] *= k
        stems[s][-fade:] *= np.linspace(1, 0, fade)[:, None]
        sf.write(os.path.join(out_dir, f'stem_{s}.wav'), stems[s], SR, subtype='PCM_16')
    full = sum(stems.values())
    print(f'full mix: rms {20*np.log10(np.sqrt((full[:int(LOOP*SR)]**2).mean())):.1f} dBFS, peak {20*np.log10(np.abs(full).max()):.1f} dBFS')
    # 回退用完整混音（各轨取典型权重，与网页默认场景接近）
    fb = stems['pad'] * 0.95 + stems['pulse'] * 0.8 + stems['melody'] * 0.9 + stems['spark'] * 0.8
    fb = (np.tanh(fb / 0.9) * 0.9).astype(np.float32)   # 回退混音单独软限幅
    sf.write(os.path.join(out_dir, 'full.wav'), fb, SR, subtype='PCM_16')
    print(f'fallback mix: rms {20*np.log10(np.sqrt((fb[:int(LOOP*SR)]**2).mean())):.1f} dBFS, peak {20*np.log10(np.abs(fb).max()):.1f} dBFS')

    # 音效
    sting = render_stingers(B, V)
    for name, x in sting.items():
        L = len(x)
        y = process({'glock' if name.startswith('ping') else 'harp': x}, ir, L)
        y *= k * (1.6 if name.startswith('ping') else 1.0)
        pk = float(np.abs(y).max())
        if pk > 0.9:
            y *= 0.9 / pk
        f = int(0.3 * SR)
        y[-f:] *= np.linspace(1, 0, f)[:, None]
        sf.write(os.path.join(out_dir, f'sfx_{name}.wav'), y, SR, subtype='PCM_16')

    meta = dict(bpm=BPM, beat=BEAT, bar=BAR, loop=LOOP, tail=TAIL, sampleRate=SR,
                chords=EVENTS['chords'], bars=sorted(set(EVENTS['bars'])),
                pulse=EVENTS['pulse'], run=EVENTS['run'], spark=EVENTS['spark'], melody=EVENTS['melody'],
                source='VS Chamber Orchestra 2: Community Edition (CC0 1.0) — Versilian Studios',
                url='https://github.com/sgossner/VSCO-2-CE')
    with open(os.path.join(out_dir, 'events.json'), 'w') as fh:
        json.dump(meta, fh, ensure_ascii=False)
    print('events: pulse', len(EVENTS['pulse']), 'run', len(EVENTS['run']), 'spark', len(EVENTS['spark']), 'melody', len(EVENTS['melody']))


if __name__ == '__main__':
    main()
