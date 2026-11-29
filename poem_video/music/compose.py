#!/usr/bin/env python3
"""
《肉宝迷人又可爱》藏头诗视频配乐 ——「杏林春暖」
全部音色来自真实乐手录音采样（没有任何振荡器合成音），本脚本只做“按谱摆放 + 混音”。

声源（均为 CC0 1.0 公有领域，真实乐器录音）：
  · VCSL — Versilian Community Sample Library  https://github.com/sgossner/VCSL
      Đàn Tranh（越南筝，与古筝同属筝族，五声音阶定弦：B C# D# F# G#）：单音 / 刮奏 / 摇指 / 揉弦
      手铃（Hand Chimes）、钟琴、风铃（Mark Trees）、铃树、大锣、手鼓、木鱼式木块
  · VSCO 2 CE — Versilian Chamber Orchestra 2 Community Edition  https://github.com/sgossner/VSCO-2-CE
      小提琴/中提琴/大提琴组（揉弦长音、拨弦、震音）、低音提琴、长笛、竖琴、定音鼓、吊镲渐强、锣

调式：B 宫五声（宫 B · 商 C# · 角 D# · 徵 F# · 羽 G#），80 BPM，4/4。
时间表与画面共用 ../timeline.json：每一句诗的 7 个字各落在一个古筝音上（字随音出）。

用法：
  python3 compose.py <VCSL 目录> <VSCO-2-CE 目录> <输出目录>
输出：
  bgm_master.wav（48 kHz / 24 bit，响度约 -14 LUFS，真峰值 ≤ -1 dBTP）
  envelope.json（每视频帧的音乐响度与古筝起音强度，供画面律动）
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

HERE = os.path.dirname(os.path.abspath(__file__))
TL = json.load(open(os.path.join(HERE, '..', 'timeline.json'), encoding='utf-8'))

SR = 48000
BEAT = TL['beat']
BAR = BEAT * 4
DUR = TL['duration']
TOTAL = int((DUR + 0.5) * SR)

rng = random.Random(20261128)

NOTE_INDEX = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6,
              'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def n(name):
    m = re.match(r'^([A-Ga-g](?:#|b)?)(-?\d)$', name)
    if not m:
        raise ValueError(name)
    p = m.group(1)
    p = p[0].upper() + p[1:]
    return 12 * (int(m.group(2)) + 1) + NOTE_INDEX[p]


def db(v):
    return 10 ** (v / 20.0)


# ---------------------------------------------------------------- 采样读取与处理
_file_cache = {}


def read(path):
    if path not in _file_cache:
        x, sr = sf.read(path, dtype='float32', always_2d=True)
        if sr != SR:
            g = math.gcd(SR, sr)
            x = resample_poly(x, SR // g, sr // g, axis=0).astype(np.float32)
        if x.shape[1] == 1:
            x = np.repeat(x, 2, axis=1)
        _file_cache[path] = x[:, :2]
    return _file_cache[path]


def trim_head(x, keep=0.004):
    env = np.abs(x).max(axis=1)
    thr = env.max() * 0.004
    idx = int(np.argmax(env > thr))
    idx = max(0, idx - int(keep * SR))
    return x[idx:]


def normalize(x, target_db=-20.0):
    mono = x.mean(axis=1).astype(np.float64)
    win = int(0.5 * SR)
    if len(mono) <= win:
        rms = float(np.sqrt((mono ** 2).mean()) + 1e-9)
    else:
        c = np.cumsum(np.concatenate([[0.0], mono ** 2]))
        rms = float(np.sqrt((c[win:] - c[:-win]).max() / win) + 1e-9)
    return (x * (db(target_db) / rms)).astype(np.float32)


def shift(x, semis):
    if abs(semis) < 1e-6:
        return x
    ratio = Fraction(2 ** (-semis / 12.0)).limit_denominator(500)
    return resample_poly(x, ratio.numerator, ratio.denominator, axis=0).astype(np.float32)


def bend(x, t_start, t_len, semis):
    """古筝按滑音：从 t_start 起在 t_len 秒内把音高平滑推高 semis 个半音（对真实录音做变速重采样）。"""
    L = len(x)
    t = np.arange(L) / SR
    k = np.clip((t - t_start) / max(t_len, 1e-3), 0, 1)
    k = k * k * (3 - 2 * k)
    rate = 2 ** (semis * k / 12.0)
    pos = np.cumsum(rate)
    pos = pos[pos < L - 1]
    i0 = pos.astype(np.int64)
    fr = (pos - i0)[:, None]
    return (x[i0] * (1 - fr) + x[i0 + 1] * fr).astype(np.float32)


class Bank:
    """一种乐器的采样集合：[(midi, layer, path)]。"""

    def __init__(self, label, entries, gain_by_layer=None):
        if not entries:
            raise RuntimeError(f'empty bank {label}')
        self.label = label
        self.entries = entries
        self.cache = {}
        self.gl = gain_by_layer or {}

    def pick(self, midi, layer):
        layers = sorted({e[1] for e in self.entries})
        lay = min(layers, key=lambda l: abs(l - layer))
        cands = [e for e in self.entries if e[1] == lay]
        best = min(cands, key=lambda e: (abs(e[0] - midi), e[0] > midi))
        same = [e for e in cands if e[0] == best[0]]
        return rng.choice(same)

    def render(self, midi, layer=2):
        lo, hi = self.range()
        while midi < lo - 3:
            midi += 12
        while midi > hi + 3:
            midi -= 12
        e = self.pick(midi, layer)
        s = midi - e[0]
        key = (e[2], s)
        if key not in self.cache:
            x = trim_head(read(e[2]))
            x = shift(x, s)
            x = normalize(x) * self.gl.get(e[1], 1.0)
            self.cache[key] = x
        return self.cache[key]

    def range(self):
        return min(e[0] for e in self.entries), max(e[0] for e in self.entries)


def bank(pattern, regex, offset, layer_fn, flags=0):
    out = []
    for p in glob.glob(pattern):
        m = re.match(regex, os.path.basename(p), flags)
        if not m:
            continue
        out.append((n(m.group('note')) + offset, layer_fn(m), p))
    return out


def load_banks(VC, VS):
    B = {}
    DT = f'{VC}/Chordophones/Zithers/Dan Tranh'
    dl = {'mf': 1, 'f': 2, 'ff': 3}
    # 实测：Đàn Tranh 文件名比实际音高低一个八度（B1..B4 → 实际 B2..B5）
    B['zheng'] = Bank('zheng', bank(f'{DT}/Normal/*.wav', r'(?P<note>[A-Ga-g]#?\d)_(?P<d>mf|f|ff)_\d\.wav', 12,
                                    lambda m: dl[m.group('d')]), {1: 1.0, 2: 1.12, 3: 1.25})
    B['zheng_vib'] = Bank('zheng_vib', bank(f'{DT}/Vibrato/*.wav', r'(?P<note>[A-G]#?\d)_vib_(?P<d>mf|ff)_\d\.wav', 12,
                                            lambda m: dl[m.group('d')]), {1: 1.0, 3: 1.2})
    B['zheng_trem'] = Bank('zheng_trem', bank(f'{DT}/Tremolo/*.wav', r'(?P<note>[A-G]#?\d)_Trem_\d\.wav', 12,
                                              lambda m: 1))
    S = f'{VS}/Strings'
    # 实测：VSCO 弦乐 / 长笛 文件名比实际低一个八度
    B['cello'] = Bank('cello', bank(f'{S}/Cello Section/susvib/*.wav', r'susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                    lambda m: int(m.group('v'))), {3: 1.15})
    B['viola'] = Bank('viola', bank(f'{S}/Viola Section/susvib/*.wav', r'ViolaEns_susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                    lambda m: int(m.group('v'))), {2: 1.1})
    B['violin'] = Bank('violin', bank(f'{S}/Violin Section/susVib/*.wav', r'VlnEns_susVib_(?P<note>[A-G]#?\d)_v(?P<v>\d)\.wav', 12,
                                      lambda m: int(m.group('v'))), {2: 1.1})
    B['vln_trem'] = Bank('vln_trem', bank(f'{S}/Violin Section/Trem/*.wav', r'VlnEns_Trem_(?P<note>[A-G]#?\d)_v(?P<v>\d)\.wav', 12,
                                          lambda m: int(m.group('v'))))
    B['bass'] = Bank('bass', bank(f'{S}/Solo Contrabass/SusNV/*.wav', r'BKCtbss_SusNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12,
                                  lambda m: int(m.group('v'))))
    B['vln_pizz'] = Bank('vln_pizz', bank(f'{S}/Violin Section/Pizz/*.wav', r'VlnEns_Pizz_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12,
                                          lambda m: int(m.group('v'))))
    B['vla_pizz'] = Bank('vla_pizz', bank(f'{S}/Viola Section/pizz/*.wav', r'ViolaEns_pizz_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12,
                                          lambda m: int(m.group('v'))))
    B['vc_pizz'] = Bank('vc_pizz', bank(f'{S}/Cello Section/pizzT/*.wav', r'pizzT_(?P<note>[A-G]#?\d)_v(?P<v>\d)_RR\d\.wav', 12,
                                        lambda m: int(m.group('v'))))
    hd = {'p': 1, 'mp': 1, 'mf': 2, 'f': 3}
    B['harp'] = Bank('harp', bank(f'{S}/Harp/*.wav', r'KSHarp_(?P<note>[A-G]#?\d)_(?P<d>[a-z]+)\.wav', 0,
                                  lambda m: hd.get(m.group('d'), 2)))
    B['flute'] = Bank('flute', bank(f'{VS}/Woodwinds/Flute/susvib/*.wav', r'LDFlute_susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                    lambda m: int(m.group('v'))))
    B['flute_nv'] = Bank('flute_nv', bank(f'{VS}/Woodwinds/Flute/susNV/*.wav', r'LDFlute_susNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                          lambda m: int(m.group('v'))))
    gd = {'soft': 1, 'medium': 2, 'loud': 3}
    B['glock'] = Bank('glock', bank(f'{VC}/Idiophones/Struck Idiophones/Glockenspiel/*.wav',
                                    r'glock_(?P<d>soft|medium|loud)_(?P<note>[A-G]#?\d)_\d+\.wav', 12,
                                    lambda m: gd[m.group('d')]))
    B['chime'] = Bank('chime', bank(f'{VC}/Idiophones/Struck Idiophones/Hand Chimes/*.wav',
                                    r'sus_(?P<note>[A-G]#?\d)_r01_main\.wav', 12, lambda m: 1))
    return B


def fx(path, semis=0.0, target=-20.0):
    x = trim_head(read(path))
    x = shift(x, semis)
    return normalize(x, target)


def landing_time(x, smooth=0.05):
    """刮奏 / 渐强类采样的“落点”：平滑包络最大值所在时刻。"""
    env = np.abs(x).mean(axis=1)
    k = int(smooth * SR)
    env = np.convolve(env, np.ones(k) / k, mode='same')
    return int(np.argmax(env)) / SR


# ---------------------------------------------------------------- 混音核心
buses = {}


def bus(name):
    if name not in buses:
        buses[name] = np.zeros((TOTAL, 2), dtype=np.float32)
    return buses[name]


def place(busname, audio, t, gain=1.0, pan=0.0, dur=None, attack=0.0, release=0.6, fade_curve=2.0):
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
        x[:a] *= (np.linspace(0, 1, a) ** fade_curve)[:, None]
    if dur is not None and int(dur * SR) < L:
        r0 = int(dur * SR)
        x[r0:] *= (np.cos(np.linspace(0, np.pi / 2, L - r0)) ** 2)[:, None]
    else:
        f = min(L, int(0.08 * SR))
        x[L - f:] *= np.linspace(1, 0, f)[:, None]
    ang = (pan + 1) * np.pi / 4
    gl, gr = np.cos(ang) * math.sqrt(2), np.sin(ang) * math.sqrt(2)
    if start < 0:
        x = x[-start:]
        start = 0
        if len(x) == 0:
            return
    if start >= TOTAL:
        return
    end = min(TOTAL, start + len(x))
    seg = x[:end - start]
    b = bus(busname)
    b[start:end, 0] += seg[:, 0] * gain * gl
    b[start:end, 1] += seg[:, 1] * gain * gr


def H(t, amt=0.008):
    """人性化：微小的时间抖动，避免机械感。"""
    return t + rng.uniform(-amt, amt)


# ---------------------------------------------------------------- 乐谱
LINE_STARTS = [ln['start'] for ln in TL['lines']]
CB = TL['charBeats']

# 每句 7 个字的古筝音（字随音出）。'v' = 揉弦采样，'t' = 摇指采样，'g' = 刮奏上滑落到该音，'b+2' = 按滑音上推 2 半音
LINE_MEL = [
    # 1 肉骨回春道艺贤 —— 回春：上行
    [('B3', ''), ('D#4', ''), ('F#4', ''), ('G#4', ''), ('B4', ''), ('C#5', ''), ('B4', 'v')],
    # 2 宝壶悬处杏林妍
    [('G#4', ''), ('B4', ''), ('C#5', ''), ('B4', ''), ('G#4', ''), ('F#4', ''), ('G#4', 'v')],
    # 3 迷疴妙手化云烟 —— 先暗后散：低音起，“化”刮奏上滑，“烟”摇指
    [('D#4', ''), ('C#4', ''), ('F#4', ''), ('G#4', ''), ('B4', 'g'), ('C#5', ''), ('D#5', 't')],
    # 4 人羡王君俊逸翩 —— 翩：按滑音
    [('F#4', ''), ('B4', ''), ('C#5', ''), ('D#5', ''), ('F#5', ''), ('D#5', ''), ('C#5', 'b+2')],
    # 5 又钦永胜美名传
    [('B4', ''), ('C#5', ''), ('D#5', ''), ('F#5', ''), ('G#5', ''), ('F#5', ''), ('D#5', 'v')],
    # 6 可夸潇洒玉堂仙 —— 仙：按滑音上推
    [('G#5', ''), ('F#5', ''), ('D#5', ''), ('C#5', ''), ('B4', ''), ('C#5', ''), ('D#5', 'b+3')],
    # 7 爱满仁心济世间 —— 高潮
    [('B4', 'g'), ('C#5', ''), ('D#5', ''), ('F#5', ''), ('G#5', ''), ('B5', ''), ('G#5', 'v')],
]

# 每句的和声：两小节，每小节一个和弦（bass, cello[], viola[], violin[]）
CH = {
    'B69':   dict(bass='B1', cello=['B2', 'F#3'], viola=['D#4', 'G#4'], violin=['C#5', 'F#5']),
    'G#m7':  dict(bass='G#1', cello=['G#2', 'D#3'], viola=['B3', 'F#4'], violin=['B4', 'D#5']),
    'Emaj9': dict(bass='E2', cello=['E2', 'B2'], viola=['G#3', 'D#4'], violin=['F#4', 'B4']),
    'F#sus': dict(bass='F#1', cello=['F#2', 'C#3'], viola=['B3', 'E4'], violin=['G#4', 'C#5']),
    'F#':    dict(bass='F#1', cello=['F#2', 'C#3'], viola=['A#3', 'E4'], violin=['A#4', 'C#5']),
    'C#m9':  dict(bass='C#2', cello=['C#3', 'G#3'], viola=['B3', 'E4'], violin=['D#5', 'G#5']),
    'Eadd9': dict(bass='E2', cello=['E2', 'B2'], viola=['G#3', 'F#4'], violin=['B4', 'F#5']),
    'D#m7':  dict(bass='D#2', cello=['D#2', 'A#2'], viola=['F#3', 'C#4'], violin=['A#4', 'C#5']),
}
LINE_CH = [
    ('B69', 'G#m7'),
    ('Emaj9', 'F#sus'),
    ('G#m7', 'Emaj9'),
    ('B69', 'C#m9'),
    ('G#m7', 'Emaj9'),
    ('C#m9', 'F#sus'),
    ('Eadd9', 'F#sus'),
]
# 每句整体强度（dB）
LINE_DB = [-4.0, -3.0, -2.5, -1.5, -1.0, -0.5, 0.8]


def strings_chord(name, t0, span, g=0.0, layer=1, violins=True, viola=True, attack=0.9):
    c = CH[name]
    place('bass', B['bass'].render(n(c['bass']), layer), H(t0, 0.02),
          gain=db(-12 + g), pan=0.25, dur=span + 0.2, attack=attack, release=1.6)
    for k, nn in enumerate(c['cello']):
        place('strings', B['cello'].render(n(nn), layer), H(t0 + 0.03 * k, 0.02),
              gain=db(-10.5 + g), pan=0.28 + 0.06 * k, dur=span + 0.15, attack=attack, release=1.6)
    if viola:
        for k, nn in enumerate(c['viola']):
            place('strings', B['viola'].render(n(nn), min(layer, 2)), H(t0 + 0.05 * k, 0.02),
                  gain=db(-13.5 + g), pan=-0.02 + 0.07 * k, dur=span + 0.15, attack=attack + 0.2, release=1.6)
    if violins:
        for k, nn in enumerate(c['violin']):
            place('strings', B['violin'].render(n(nn), min(layer, 2)), H(t0 + 0.07 * k, 0.03),
                  gain=db(-16.5 + g), pan=-0.35 - 0.08 * k, dur=span + 0.2, attack=attack + 0.4, release=2.0)


def zheng_note(t, note, art='', g=0.0, pan=-0.12, layer=2, grace=False, hold=None):
    m = n(note)
    if grace:
        # 倚音：下方相邻音轻拨，60–80 ms 后落到主音
        lower = {'B': 'G#', 'C#': 'B', 'D#': 'C#', 'F#': 'D#', 'G#': 'F#'}
        p = re.match(r'([A-G]#?)(\d)', note)
        lo = lower[p.group(1)] + (str(int(p.group(2)) - 1) if p.group(1) == 'C#' else p.group(2))
        place('zheng', B['zheng'].render(n(lo), 1), H(t - 0.07, 0.004), gain=db(-9 + g), pan=pan)
    if art == 'v':
        x = B['zheng_vib'].render(m, 3 if layer >= 3 else 1)
        place('zheng', x, H(t, 0.004), gain=db(-1.5 + g), pan=pan, dur=hold, release=1.2)
    elif art == 't':
        x = B['zheng_trem'].render(m, 1)
        place('zheng', x, t - 0.02, gain=db(-3 + g), pan=pan, dur=hold or 3.2, attack=0.05, release=1.4)
    elif art.startswith('b'):
        semis = float(art[1:])
        x = B['zheng'].render(m, layer)
        x = bend(x, 0.32, 0.38, semis)
        place('zheng', x, H(t, 0.004), gain=db(0 + g), pan=pan, dur=hold, release=1.2)
    else:
        x = B['zheng'].render(m, layer)
        place('zheng', x, H(t, 0.006), gain=db(0 + g), pan=pan, dur=hold, release=1.0)


def gliss(t_land, up=True, speed='Med', dyn='mf', g=0.0, pan=-0.1):
    """古筝刮奏：让刮奏的落点（最响处）对齐 t_land。"""
    cand = sorted(glob.glob(f"{VC}/Chordophones/Zithers/Dan Tranh/Gliss/Gliss_{'Up' if up else 'Dwn'}_{speed}_{dyn}_*.wav"))
    x = fx(cand[0], 0, -20)
    lt = landing_time(x)
    place('zheng', x, t_land - lt, gain=db(-2 + g), pan=pan)
    return lt


def write_score():
    G = f'{VC}/Idiophones/Struck Idiophones'
    gong_p = fx(f'{G}/Gong 1/gong_p.wav')
    gong_f = fx(f'{G}/Gong 1/gong_f.wav')
    gong_mf = fx(f'{G}/Gong 1/gong_mf.wav')
    marks_slow = fx(f'{G}/Mark Trees/Legacy/windchimes_slowAsc1.wav')
    marks_desc = fx(f'{G}/Mark Trees/Legacy/windchimes_slowDesc1.wav')
    marks_asc = fx(f'{G}/Mark Trees/Legacy/windchimes_asc1.wav')
    belltree = [fx(p) for p in sorted(glob.glob(f'{G}/Bell Tree/Stroke/*.wav'))]
    wood = [fx(p) for p in sorted(glob.glob(f'{G}/Woodblock/wood_click_pp_rr*.wav'))]
    frame = fx(sorted(glob.glob(f'{VC}/Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav'))[0])
    P = f'{VS}/Percussion'
    cym_long = fx(f'{P}/susCymb1-cresc-Long_v1.wav')
    cym_med = fx(f'{P}/susCymb1-cresc-Median_v1.wav')
    cym_short = fx(f'{P}/susCymb1-cresc-Short_v1.wav')
    cym_bow = fx(f'{P}/susCymb1-bow-1.wav')
    timp_B = [fx(p) for p in sorted(glob.glob(f'{P}/Timpani/Timpani2_Hit_v3_rr*_Sum.wav'))]     # 实测主音约 B2
    timp_B_soft = [fx(p) for p in sorted(glob.glob(f'{P}/Timpani/Timpani2_Hit_v1_rr*_Sum.wav'))]
    timp_E = [fx(p) for p in sorted(glob.glob(f'{P}/Timpani/Timpani4_Hit_v3_rr*_Sum.wav'))]     # 约 E3
    timp_roll = fx(f'{P}/Timpani/Rolls/Timpani2_Roll_v5_rr1_Sum.wav', -1.0)                  # C3 → B2 踏板音

    # ================= 引子 0–6 s：锣的远响、风铃、低音持续，古筝慢刮奏落在第一句
    place('perc', gong_p, 0.05, gain=db(-13), pan=0.1, attack=0.6)
    place('fx', marks_slow, 0.6, gain=db(-17), pan=-0.35)
    place('bass', B['bass'].render(n('B2'), 1), 0.2, gain=db(-15), pan=0.2, dur=5.6, attack=2.0, release=1.4)
    place('strings', B['cello'].render(n('B2'), 1), 0.4, gain=db(-14), pan=0.3, dur=5.4, attack=2.2, release=1.4)
    place('strings', B['cello'].render(n('F#3'), 1), 0.9, gain=db(-15.5), pan=0.36, dur=5.0, attack=2.2, release=1.4)
    place('strings', B['violin'].render(n('F#5'), 1), 1.4, gain=db(-22), pan=-0.4, dur=4.4, attack=2.4, release=1.6)
    # 标题落下时：手铃两声
    place('chime', B['chime'].render(n('F#5')), H(TL['intro']['titleIn']), gain=db(-14), pan=-0.25)
    place('chime', B['chime'].render(n('B5')), H(TL['intro']['subIn']), gain=db(-17), pan=0.3)
    place('fx', cym_short, 6.0 - landing_time(cym_short) + 0.05, gain=db(-22), pan=0.0)
    gliss(6.0, up=True, speed='Slw', dyn='mf', g=-4)

    # ================= 七句诗 6–48 s
    for i, t0 in enumerate(LINE_STARTS):
        g = LINE_DB[i]
        lay = 1 if i < 3 else (2 if i < 6 else 3)
        c1, c2 = LINE_CH[i]
        strings_chord(c1, t0, BAR, g=g - (3 if i == 0 else 0), layer=lay, violins=i >= 1, viola=True)
        strings_chord(c2, t0 + BAR, BAR, g=g - (3 if i == 0 else 0), layer=lay, violins=i >= 1, viola=True,
                      attack=0.6)
        # ---- 古筝：字随音出
        for k, (note, art) in enumerate(LINE_MEL[i]):
            tt = t0 + CB[k] * BEAT
            accent = 1.5 if k == 0 else (0.0 if k in (2, 4, 6) else -2.0)
            hold = (8 - CB[k]) * BEAT if k == 6 else None
            if art == 'g':
                gliss(tt, up=True, speed='Med', dyn='mf', g=g - 5)
                zheng_note(tt, note, '', g=g + accent - 1, layer=lay)
            else:
                zheng_note(tt, note, art, g=g + accent, layer=lay, hold=hold,
                           grace=(k in (2, 4) and i % 2 == 1))
            # 句首（藏头字）：手铃轻点，为结尾的藏头揭晓埋伏笔
            if k == 0:
                place('chime', B['chime'].render(n(note) + 12), H(tt + 0.01, 0.003),
                      gain=db(-17 + g * 0.5), pan=0.35)
        # ---- 第二小节的小过门（古筝低八度轻拨的五声音型）
        fill = [('F#4', 5.0), ('G#4', 5.5), ('B4', 6.0), ('D#5', 6.5), ('C#5', 7.0), ('B4', 7.5)]
        if i in (1, 4):
            fill = [('D#5', 5.0), ('C#5', 5.5), ('B4', 6.0), ('G#4', 6.5), ('F#4', 7.0), ('G#4', 7.5)]
        if i == 2:
            fill = []          # 摇指“烟”在延续
        if i == 6:
            fill = [('B4', 5.0), ('C#5', 5.33), ('D#5', 5.67), ('F#5', 6.0), ('G#5', 6.33), ('B5', 6.67)]
        for (note, bt) in fill:
            zheng_note(t0 + bt * BEAT, note, '', g=g - 8.5, pan=0.15, layer=1)

    # ---- 句与句之间的点缀（呼应画面）
    L = LINE_STARTS
    # 第 1 句 回春：花开时钟琴点点
    for k, (nt, bt) in enumerate([('D#6', 4.5), ('F#6', 5.25), ('B6', 6.0), ('G#6', 6.75)]):
        place('chime', B['glock'].render(n(nt), 1), H(L[0] + bt * BEAT), gain=db(-21), pan=-0.4 + 0.25 * k)
    # 第 2 句 悬壶：葫芦亮起，手铃 + 风铃
    place('chime', B['chime'].render(n('B5')), H(L[1] + 1.0 * BEAT), gain=db(-14), pan=-0.2)
    place('chime', B['chime'].render(n('F#5')), H(L[1] + 1.5 * BEAT), gain=db(-17), pan=-0.1)
    place('fx', marks_desc, L[1] + 4.2 * BEAT, gain=db(-20), pan=0.35)
    # 第 3 句 迷疴：小提琴震音的阴影 + 定音鼓滚奏，“化”处吊镲渐强散开
    for k, nn in enumerate(['G#4', 'D#5']):
        place('strings', B['vln_trem'].render(n(nn), 1), L[2] + 0.05, gain=db(-17), pan=-0.3 + 0.2 * k,
              dur=3 * BEAT, attack=0.5, release=1.0)
    place('perc', timp_roll, L[2] - 0.1, gain=db(-20), pan=0.1, dur=2.6, attack=1.2, release=0.8)
    place('fx', cym_med, L[2] + 3.0 * BEAT - landing_time(cym_med), gain=db(-18), pan=0.0)
    place('fx', marks_asc, L[2] + 3.2 * BEAT, gain=db(-18), pan=-0.3)
    # 第 4 句 俊逸翩：长笛（箫意）应答
    fl = [('F#5', 4.5, 1.0), ('G#5', 5.5, 0.5), ('F#5', 6.0, 0.5), ('D#5', 6.5, 1.8)]
    for (nn, bt, d) in fl:
        place('flute', B['flute'].render(n(nn), 1), H(L[3] + bt * BEAT, 0.01), gain=db(-9), pan=0.3,
              dur=d * BEAT + 0.05, attack=0.08, release=0.7)
    place('fx', belltree[0], L[3] + 4.0 * BEAT - 0.2, gain=db(-22), pan=-0.4)
    # 第 5 句 美名传：手铃回声（越来越远）
    for k, (nn, bt) in enumerate([('D#6', 4.5), ('D#6', 5.5), ('D#6', 6.5)]):
        place('chime', B['chime'].render(n(nn)), H(L[4] + bt * BEAT), gain=db(-13 - 5 * k), pan=[-0.4, 0.4, 0.0][k])
    for k, (nt, bt) in enumerate([('G#6', 5.0), ('F#6', 5.5), ('D#6', 6.0)]):
        place('chime', B['glock'].render(n(nt), 1), H(L[4] + bt * BEAT), gain=db(-22 - 2 * k), pan=0.3 - 0.3 * k)
    place('perc', timp_E[0], L[4] + 4 * BEAT, gain=db(-19), pan=0.1)
    # 第 6 句 玉堂仙：长笛高音长线 + 弓擦吊镲的仙气
    place('flute', B['flute'].render(n('B5'), 1), L[5] + 4.0 * BEAT, gain=db(-11), pan=0.32,
          dur=3.5 * BEAT, attack=0.5, release=1.0)
    place('flute', B['flute'].render(n('C#6'), 1), L[5] + 7.0 * BEAT, gain=db(-13), pan=0.32,
          dur=1.0 * BEAT, attack=0.1, release=0.6)
    place('fx', cym_bow, L[5] + 0.2, gain=db(-24), pan=-0.2, dur=5.0, attack=0.5, release=1.5)
    place('fx', belltree[2 % len(belltree)], L[5] + 3.8 * BEAT, gain=db(-21), pan=0.4)
    # 第 7 句 爱满仁心：定音鼓、长笛加入、高潮 → 刮奏推入结尾
    place('perc', timp_B[0], L[6], gain=db(-12), pan=0.05)
    place('flute', B['flute'].render(n('F#5'), 2), L[6] + 0.2, gain=db(-12), pan=0.3, dur=3.6, attack=0.4, release=0.8)
    place('flute', B['flute'].render(n('G#5'), 2), L[6] + 4.0 * BEAT, gain=db(-12), pan=0.3, dur=2.6, attack=0.2, release=0.8)
    place('perc', timp_roll, L[6] + 4.0 * BEAT, gain=db(-17), pan=0.1, dur=2.6, attack=1.5, release=0.4)
    place('fx', cym_long, TL['finale']['scrollIn'] - landing_time(cym_long), gain=db(-16), pan=0.0)
    gliss(TL['finale']['scrollIn'], up=True, speed='Med', dyn='ff', g=-3)

    # ================= 尾声 A 48–54 s：全诗成卷，句首字逐一点亮（上行音阶）
    F = TL['finale']
    t48 = F['scrollIn']
    place('perc', gong_mf, t48, gain=db(-16), pan=0.0)
    place('perc', timp_B[1 % len(timp_B)], t48, gain=db(-14), pan=0.05)
    place('fx', marks_slow, t48 + 0.1, gain=db(-17), pan=0.3)
    strings_chord('B69', t48, 2 * BAR, g=-4, layer=1, attack=0.3)
    # 古筝分解和弦（轻）
    arp = ['B3', 'F#4', 'B4', 'C#5', 'D#5', 'C#5', 'B4', 'F#4']
    for e in range(16):
        zheng_note(t48 + e * BEAT / 2, arp[e % 8], '', g=-13 + (2 if e % 4 == 0 else 0), pan=0.2, layer=1)
    head_notes = ['B4', 'C#5', 'D#5', 'F#5', 'G#5', 'B5', 'D#6']
    for k, th in enumerate(F['heads']):
        place('chime', B['glock'].render(n(head_notes[k]) + 12, 2), H(th, 0.003), gain=db(-14 + 0.6 * k), pan=-0.3 + 0.1 * k)
        place('chime', B['chime'].render(n(head_notes[k])), H(th, 0.003), gain=db(-13 + 0.5 * k), pan=0.25 - 0.08 * k)
        zheng_note(th, head_notes[k] if n(head_notes[k]) <= n('B5') else 'B5', '', g=-4 + 0.4 * k, pan=-0.1, layer=2)
    # “爱”落下：铃树 + 刮奏
    place('fx', belltree[1 % len(belltree)], F['heads'][-1] - 0.15, gain=db(-15), pan=0.0)
    gliss(F['flyStart'] + 0.9, up=True, speed='Med', dyn='mf', g=-7, pan=0.2)

    # ================= 尾声 B 54–60 s：“肉宝迷人又可爱”俏皮动机（拨弦 + 钟琴 + 木块）
    t54 = F['flyStart']
    strings_chord('B69', t54, BAR, g=-9, layer=1, violins=False, attack=0.8)
    # 拨弦低音的小前奏（55.5–57）
    for k, (nn, bt) in enumerate([('B2', 2.0), ('F#3', 2.5), ('B3', 3.0), ('D#4', 3.5)]):
        place('pizz', B['vc_pizz'].render(n(nn), 2), H(t54 + bt * BEAT, 0.006), gain=db(-8), pan=0.25)
    # 动机：每个字一个音，爱字高跳
    motif_notes = ['F#5', 'F#5', 'G#5', 'F#5', 'D#5', 'F#5', 'B5']
    motif_bass = [('B2', 0), ('F#2', 2), ('G#2', 3), ('E2', 4)]   # 拍
    t57 = F['motif'][0]
    for k, tm in enumerate(F['motif']):
        nn = motif_notes[k]
        place('pizz', B['vln_pizz'].render(n(nn), 2), H(tm, 0.004), gain=db(-6 if k < 6 else -4), pan=-0.25)
        place('chime', B['glock'].render(n(nn) + 12, 2 if k < 6 else 3), H(tm, 0.003), gain=db(-16 if k < 6 else -12), pan=0.3)
        zheng_note(tm, nn if n(nn) <= n('B5') else 'B5', '', g=-7 if k < 6 else -3, pan=-0.05, layer=1 if k < 6 else 2)
        if k < 6:
            place('perc', wood[k % len(wood)], H(tm, 0.003), gain=db(-21), pan=0.45)
    place('chime', B['chime'].render(n('B5')), F['motif'][-1] + 0.01, gain=db(-12), pan=0.0)
    place('fx', marks_asc, F['motif'][-1] - 0.2, gain=db(-19), pan=-0.3)
    for (nn, bt) in motif_bass:
        place('pizz', B['vc_pizz'].render(n(nn), 2), H(t57 + bt * BEAT, 0.006), gain=db(-7), pan=0.2)
        place('pizz', B['vla_pizz'].render(n(nn) + 19, 1), H(t57 + bt * BEAT + 0.375, 0.006), gain=db(-12), pan=-0.1)
    strings_chord('Eadd9', F['motif'][-1], 0.75, g=-10, layer=1, violins=True, attack=0.4)

    # ================= 过渡 60–66 s：爱 → 光漫开 → 凝成“博”（Emaj9 → G#m7 → F#sus → F#，推向 B）
    T = TL['transition']
    t60 = T['start']
    strings_chord('Emaj9', t60, 2 * BEAT, g=-8, layer=1, attack=1.0)
    strings_chord('G#m7', t60 + 2 * BEAT, 2 * BEAT, g=-6, layer=1, attack=0.6)
    strings_chord('F#sus', t60 + 4 * BEAT, 2 * BEAT, g=-3.5, layer=2, attack=0.5)
    strings_chord('F#', t60 + 6 * BEAT, 2 * BEAT, g=-1.5, layer=2, attack=0.4)
    zheng_note(t60, 'B4', 't', g=-6, pan=-0.15, hold=3.0)
    zheng_note(t60 + 4 * BEAT, 'F#5', 't', g=-5, pan=-0.15, hold=3.0)
    for k, tr in enumerate(T['ripples']):
        place('chime', B['chime'].render(n(['F#5', 'B5', 'D#6'][k])), H(tr, 0.003), gain=db(-12), pan=[-0.3, 0.3, 0.0][k])
        place('chime', B['glock'].render(n(['F#6', 'B6', 'D#7'][k]), 2), H(tr, 0.003), gain=db(-20), pan=[0.3, -0.3, 0.0][k])
    place('fx', marks_slow, T['ripples'][1] - 0.3, gain=db(-17), pan=0.2)
    place('fx', cym_long, TL['outro']['hit'] - landing_time(cym_long), gain=db(-13), pan=0.0)
    place('perc', timp_roll, T['boStart'] - 0.3, gain=db(-13), pan=0.05, dur=TL['outro']['hit'] - T['boStart'] + 0.2,
          attack=1.8, release=0.1)
    gliss(TL['outro']['hit'], up=True, speed='Med', dyn='ff', g=-2, pan=-0.1)

    # ================= 尾声 66–75.5 s：“博爱”落定（锣 + 全奏 B 和弦 + 古筝下行刮奏），印章、题字、长笛收束
    O = TL['outro']
    t66 = O['hit']
    place('perc', gong_f, t66, gain=db(-10), pan=0.0)
    place('perc', timp_B[0], t66, gain=db(-9), pan=0.05)
    place('perc', timp_B_soft[0], t66 + 0.75 * 2, gain=db(-20), pan=0.05)
    place('bass', B['bass'].render(n('B1'), 3), t66, gain=db(-10), pan=0.2, dur=7.0, attack=0.05, release=2.5)
    for k, nn in enumerate(['B2', 'F#3', 'B3']):
        place('strings', B['cello'].render(n(nn), 3), H(t66 + 0.02 * k), gain=db(-10), pan=0.3, dur=6.8, attack=0.06, release=2.5)
    for k, nn in enumerate(['D#4', 'F#4', 'B4']):
        place('strings', B['viola'].render(n(nn), 2), H(t66 + 0.02 * k), gain=db(-13), pan=0.0, dur=6.8, attack=0.08, release=2.5)
    for k, nn in enumerate(['D#5', 'F#5', 'B5']):
        place('strings', B['violin'].render(n(nn), 2), H(t66 + 0.03 * k), gain=db(-15), pan=-0.35, dur=6.8, attack=0.1, release=2.8)
    zheng_note(t66 + 0.02, 'B3', '', g=0, pan=-0.2, layer=3)
    zheng_note(t66 + 0.03, 'F#4', '', g=-3, pan=-0.1, layer=3)
    place('harp', B['harp'].render(n('B1'), 3), t66, gain=db(-8), pan=0.1)
    place('chime', B['chime'].render(n('B5')), t66 + 0.02, gain=db(-11), pan=0.2)
    gl = sorted(glob.glob(f"{VC}/Chordophones/Zithers/Dan Tranh/Gliss/Gliss_Dwn_Slw_mf_*.wav"))
    xg = fx(gl[0])
    place('zheng', xg, t66 + 0.15, gain=db(-7), pan=0.25)
    # 印章落下：手鼓闷击
    place('perc', frame, O['seal'], gain=db(-14), pan=0.1)
    # 题字：长笛（箫意）收束句
    fl = [('F#5', O['caption'], 1.5), ('D#5', O['caption'] + 1.5 * BEAT, 0.5), ('C#5', O['caption'] + 2.0 * BEAT, 1.0),
          ('B4', O['caption2'], 3.4)]
    for (nn, tt, d) in fl:
        place('flute', B['flute'].render(n(nn), 1), H(tt, 0.01), gain=db(-11), pan=0.3,
              dur=d * BEAT + (0.0 if d < 3 else 1.2), attack=0.12, release=1.2)
    zheng_note(O['caption'], 'B4', '', g=-9, pan=-0.2, layer=1)
    zheng_note(O['caption2'] + 0.75, 'F#4', 'v', g=-9, pan=-0.2, layer=1)
    strings_chord('B69', O['caption'], 6.0, g=-13, layer=1, attack=1.5)
    # 最后一声：手铃 + 钟琴 + 古筝低音
    place('chime', B['chime'].render(n('B5')), O['chime'], gain=db(-12), pan=0.0)
    place('chime', B['glock'].render(n('D#7'), 1), O['chime'] + 0.01, gain=db(-20), pan=0.3)
    zheng_note(O['chime'], 'B2', '', g=-3, pan=0.0, layer=2)
    zheng_note(O['chime'] + 0.012, 'B3', '', g=-6, pan=0.0, layer=2)
    place('fx', marks_desc, O['chime'] - 0.3, gain=db(-22), pan=-0.3)


# ---------------------------------------------------------------- 混响与母带
def make_ir(rt60=2.8, length=4.5, predelay=0.022, seed=7, bright=8500):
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
            cut = bright * math.exp(-(s / SR) / 1.5) + 1300
            sos = butter(2, min(cut, SR * 0.45) / (SR / 2), btype='low', output='sos')
            lo = max(0, s - 512)
            chunk = sosfilt(sos, noise[lo:s + seg])[s - lo:]
            out[s:s + len(chunk)] = chunk[:N - s]
        ir[:, c] = out * decay
    for k, (d, g) in enumerate([(0.011, 0.5), (0.019, 0.38), (0.027, 0.3), (0.041, 0.22), (0.053, 0.16)]):
        i = int(d * SR)
        ir[i, k % 2] += g
        ir[i + int(0.003 * SR), (k + 1) % 2] += g * 0.7
    pd = int(predelay * SR)
    ir = np.concatenate([np.zeros((pd, 2), np.float32), ir])
    ir /= np.sqrt((ir ** 2).sum(axis=0, keepdims=True))
    return ir


def filt(x, f, kind, order=2):
    sos = butter(order, f / (SR / 2), btype=kind, output='sos')
    return sosfilt(sos, x, axis=0).astype(np.float32)


def shelf_air(x, gain_db=2.0, f=7000):
    hi = filt(x, f, 'high')
    return (x + hi * (db(gain_db) - 1)).astype(np.float32)


def convolve(x, ir):
    out = np.zeros_like(x)
    for c in range(2):
        out[:, c] = fftconvolve(x[:, c], ir[:, c], mode='full')[:len(x)]
    return out


def true_peak_limit(x, ceiling_db=-2.0, look=0.004, release=0.12):
    from scipy.ndimage import minimum_filter1d
    up = np.abs(resample_poly(x, 4, 1, axis=0)).max(axis=1)
    n = len(x)
    up = up[:n * 4].reshape(-1, 4).max(axis=1) if len(up) >= n * 4 else np.pad(up, (0, n * 4 - len(up))).reshape(-1, 4).max(axis=1)
    pk = np.maximum(np.abs(x).max(axis=1), up)
    g = np.minimum(1.0, db(ceiling_db) / np.maximum(pk, 1e-9))
    L = max(2, int(look * SR))
    g = minimum_filter1d(g, size=2 * L + 1)
    g = np.convolve(g, np.ones(L) / L, mode='same')
    r = math.exp(-1.0 / (release * SR))
    out = np.empty_like(g)
    cur = 1.0
    for i in range(len(g)):
        v = g[i]
        cur = v if v < cur else cur + (v - cur) * (1 - r)
        out[i] = cur
    return (x * out[:, None]).astype(np.float32)


def main():
    global VC, VS, B
    VC, VS, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(out_dir, exist_ok=True)
    B = load_banks(VC, VS)
    for k, b in B.items():
        lo, hi = b.range()
        print(f'{k:10s} samples={len(b.entries):3d} midi {lo}..{hi}')
    write_score()

    # 各总线：干声电平 / 混响送量
    send = {'zheng': 0.30, 'strings': 0.42, 'bass': 0.25, 'flute': 0.40, 'chime': 0.55, 'fx': 0.50,
            'perc': 0.35, 'pizz': 0.22, 'harp': 0.35}
    level = {'zheng': db(0.0), 'strings': db(-1.0), 'bass': db(-1.5), 'flute': db(-0.5), 'chime': db(-1.0),
             'fx': db(-1.0), 'perc': db(-0.5), 'pizz': db(-0.5), 'harp': db(-1.0)}
    hall = make_ir(rt60=2.6, length=4.2, seed=11)
    long_ir = make_ir(rt60=4.2, length=6.0, seed=23, bright=7000)
    dry = np.zeros((TOTAL, 2), np.float32)
    wet_in = np.zeros((TOTAL, 2), np.float32)
    wet_long_in = np.zeros((TOTAL, 2), np.float32)
    for name, x in buses.items():
        x = x * level.get(name, 1.0)
        print(f'  bus {name:8s} rms {10 * math.log10(float((x ** 2).mean()) + 1e-12):6.1f} dB')
        if name in ('strings', 'bass'):
            x = filt(x, 38, 'high')
        if name == 'zheng':
            x = filt(x, 70, 'high')
        dry += x
        if name in ('chime', 'fx'):
            wet_long_in += x * send.get(name, 0.3)
        else:
            wet_in += x * send.get(name, 0.3)
    wet = convolve(filt(wet_in, 160, 'high'), hall) * 0.9
    wet += convolve(filt(wet_long_in, 250, 'high'), long_ir) * 0.9
    mix = dry + wet
    mix = shelf_air(mix, 1.5, 8000)
    mix = filt(mix, 28, 'high')

    # 结尾淡出
    O = TL['outro']
    fs, fe = int(O['fadeStart'] * SR), int(O['end'] * SR)
    fade = np.ones(TOTAL, np.float32)
    fade[fs:fe] = np.cos(np.linspace(0, np.pi / 2, fe - fs)) ** 1.5
    fade[fe:] = 0
    mix *= fade[:, None]
    mix = mix[:int(DUR * SR)]

    # 响度：目标 -14 LUFS；软限幅保证峰值
    try:
        import pyloudnorm as pyln
        meter = pyln.Meter(SR)
        lufs = meter.integrated_loudness(mix.astype(np.float64))
    except Exception:
        lufs = 20 * math.log10(float(np.sqrt((mix ** 2).mean())) + 1e-9) - 0.7
    target = -14.0
    # 前瞻式真峰值限幅（增益包络平滑变化，不做波形削顶）；AAC 编码会再抬高约 1–2 dB，故天花板取 -2 dBTP
    for it in range(3):
        mix = (mix * db(target - lufs)).astype(np.float32)
        mix = true_peak_limit(mix, ceiling_db=-2.0)
        lufs = meter.integrated_loudness(mix.astype(np.float64))
    up = resample_poly(mix, 4, 1, axis=0)
    tp = 20 * math.log10(float(np.abs(up).max()) + 1e-12)
    print(f'loudness {lufs:.1f} LUFS, true peak {tp:.2f} dBTP')
    sf.write(os.path.join(out_dir, 'bgm_master.wav'), mix, SR, subtype='PCM_24')

    # 每帧律动数据：整体响度（RMS，0..1）+ 古筝起音强度
    fps = TL['fps']
    nfr = int(round(DUR * fps))
    hop = SR / fps
    mono = mix.mean(axis=1)
    zb = buses.get('zheng', np.zeros((TOTAL, 2)))[:len(mono)].mean(axis=1)
    rms, onset = [], []
    prev = 0.0
    for f in range(nfr):
        a, b_ = int(f * hop), int((f + 1) * hop)
        seg = mono[a:b_]
        rms.append(float(np.sqrt((seg ** 2).mean() + 1e-12)) if len(seg) else 0.0)
        z = zb[a:b_]
        e = float(np.sqrt((z ** 2).mean() + 1e-12)) if len(z) else 0.0
        onset.append(max(0.0, e - prev))
        prev = e * 0.85 + prev * 0.15
    r = np.array(rms)
    r = r / (np.percentile(r, 98) + 1e-9)
    o = np.array(onset)
    o = o / (np.percentile(o, 99) + 1e-9)
    json.dump({'fps': fps, 'rms': [round(float(min(v, 1.5)), 4) for v in r],
               'onset': [round(float(min(v, 1.5)), 4) for v in o]},
              open(os.path.join(out_dir, 'envelope.json'), 'w'))
    print('wrote', out_dir)


if __name__ == '__main__':
    main()
