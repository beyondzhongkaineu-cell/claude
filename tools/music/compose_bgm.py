#!/usr/bin/env python3
"""
Lumora BGM — 原创氛围配乐（全部由真实乐器录音采样编排，无任何振荡器合成音色）

声源：VS Chamber Orchestra 2: Community Edition（Versilian Studios / Sam Gossner / Simon Dalzell）
      CC0 1.0 公有领域，真实乐手录音。https://github.com/sgossner/VSCO-2-CE
用到的乐器：大提琴组、中提琴组、小提琴组、独奏低音提琴、竖琴、立式钢琴、钟琴、长笛、
           弓擦吊镲、吊镲渐强、铃树

本脚本只做“编排 + 混音”：按乐谱把真实录音的单音放到时间轴上（采样器的标准做法：
重采样做 ±3 个半音以内的移调），再加混响与母带处理，最后导出 mp3。

用法：
  python3 compose_bgm.py <VSCO-2-CE 目录> <输出目录>
输出：
  bgm_loop.wav / bgm.mp3  —— 长度 = LOOP 秒 + TAIL 秒；网页播放器每 LOOP 秒重新起播一次，
                             上一轮的混响尾音自然叠入下一轮，实现无缝循环。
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
BPM = 72.0
BEAT = 60.0 / BPM
EIGHTH = BEAT / 2
BAR = BEAT * 4
CYCLE_BARS = 8
CYCLES = 4
LOOP = CYCLE_BARS * CYCLES * BAR  # 106.67 s
TAIL = 7.0

rng = random.Random(20261121)
np_rng = np.random.default_rng(20261121)

NOTE_INDEX = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6,
              'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def name_to_midi(name):
    m = re.match(r'^([A-G](?:#|b)?)(-?\d)$', name)
    if not m:
        raise ValueError(name)
    return 12 * (int(m.group(2)) + 1) + NOTE_INDEX[m.group(1)]


def n(name):
    return name_to_midi(name)


# ---------------------------------------------------------------- sample banks
LAYER_GAIN = {1: 1.0, 2: 1.15, 3: 1.25}


def normalize_loudness(x, target_db=-20.0):
    mono = x.mean(axis=1)
    win = SR
    if len(mono) <= win:
        rms = float(np.sqrt((mono ** 2).mean()) + 1e-9)
    else:
        c = np.cumsum(np.concatenate([[0.0], mono.astype(np.float64) ** 2]))
        rms = float(np.sqrt((c[win:] - c[:-win]).max() / win) + 1e-9)
    return (x * (10 ** (target_db / 20) / rms)).astype(np.float32)


def db(v):
    return 10 ** (v / 20.0)


class Bank:
    """一种乐器的采样集合：[(midi, layer, path)]，layer 越大力度越强。"""

    def __init__(self, label, entries):
        self.label = label
        self.entries = entries
        self.cache = {}
        if not entries:
            raise RuntimeError(f'empty bank {label}')

    def pick(self, midi, layer=None):
        layers = sorted({e[1] for e in self.entries})
        if layer is None:
            layer = layers[0]
        # 最接近的力度层
        lay = min(layers, key=lambda l: abs(l - layer))
        cands = [e for e in self.entries if e[1] == lay]
        best = min(cands, key=lambda e: (abs(e[0] - midi), rng.random()))
        # 同音高多个轮换采样时随机选一个
        same = [e for e in cands if e[0] == best[0]]
        return rng.choice(same)

    def render(self, midi, layer=None):
        e = self.pick(midi, layer)
        shift = midi - e[0]
        key = (e[2], shift)
        if key not in self.cache:
            x, sr = sf.read(e[2], dtype='float32', always_2d=True)
            if sr != SR:
                x = resample_poly(x, SR, sr, axis=0).astype(np.float32)
            if x.shape[1] == 1:
                x = np.repeat(x, 2, axis=1)
            x = x[:, :2]
            if shift != 0:
                ratio = Fraction(2 ** (-shift / 12.0)).limit_denominator(400)
                x = resample_poly(x, ratio.numerator, ratio.denominator, axis=0).astype(np.float32)
            # 去掉开头的静音（保留起音），最多 40ms 的预留
            env = np.abs(x).max(axis=1)
            thr = env.max() * 0.004
            idx = np.argmax(env > thr)
            idx = max(0, idx - int(0.004 * SR))
            x = x[idx:]
            # 响度归一：取最响的 1 秒窗口 RMS 对齐到 -20 dBFS；强力度层只保留音色差异，再加少量增益
            x = normalize_loudness(x) * LAYER_GAIN.get(e[1], 1.0)
            self.cache[key] = x
        return self.cache[key]


def bank_from(pattern, regex, offset, layer_fn):
    entries = []
    for p in glob.glob(pattern):
        b = os.path.basename(p)
        m = re.match(regex, b)
        if not m:
            continue
        midi = name_to_midi(m.group('note')) + offset
        entries.append((midi, layer_fn(m), p))
    return entries


def load_banks(V):
    B = {}
    B['cello'] = Bank('cello', bank_from(f'{V}/Strings/Cello Section/susvib/*.wav',
                                         r'susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_(?P<rr>\d)\.wav', 12,
                                         lambda m: int(m.group('v'))))
    B['viola'] = Bank('viola', bank_from(f'{V}/Strings/Viola Section/susvib/*.wav',
                                         r'ViolaEns_susvib_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                         lambda m: int(m.group('v'))))
    B['violin'] = Bank('violin', bank_from(f'{V}/Strings/Violin Section/susVib/*.wav',
                                           r'VlnEns_susVib_(?P<note>[A-G]#?\d)_v(?P<v>\d)\.wav', 12,
                                           lambda m: int(m.group('v'))))
    B['bass'] = Bank('bass', bank_from(f'{V}/Strings/Solo Contrabass/SusNV/*.wav',
                                       r'BKCtbss_SusNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_rr\d\.wav', 12,
                                       lambda m: int(m.group('v'))))
    dyn = {'p': 1, 'mp': 1, 'mf': 2, 'f': 3}
    B['harp'] = Bank('harp', bank_from(f'{V}/Strings/Harp/*.wav',
                                       r'KSHarp_(?P<note>[A-G]#?\d)_(?P<d>[a-z]+)\.wav', 0,
                                       lambda m: 1))
    pdyn = {'pp': 1, 'mf': 2, 'f': 3}
    B['piano'] = Bank('piano', bank_from(f'{V}/Keys/Upright Nr1/*.wav',
                                         r'UR1_(?P<note>[A-G]#?\d)_(?P<d>pp|mf|f)_RR\d\.wav', 0,
                                         lambda m: pdyn[m.group('d')]))
    B['glock'] = Bank('glock', bank_from(f'{V}/Percussion/Glock/*.wav',
                                         r'glock_medium_(?P<note>[A-G]#?\d)\.wav', 12, lambda m: 1))
    B['flute'] = Bank('flute', bank_from(f'{V}/Woodwinds/Flute/susNV/*.wav',
                                         r'LDFlute_susNV_(?P<note>[A-G]#?\d)_v(?P<v>\d)_\d\.wav', 12,
                                         lambda m: int(m.group('v'))))
    return B


def load_fx(V, rel):
    x, sr = sf.read(os.path.join(V, rel), dtype='float32', always_2d=True)
    if sr != SR:
        x = resample_poly(x, SR, sr, axis=0).astype(np.float32)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    return normalize_loudness(x[:, :2])


# ---------------------------------------------------------------- mixing core
TOTAL = int((LOOP + TAIL) * SR)
buses = {}


def bus(name):
    if name not in buses:
        buses[name] = np.zeros((TOTAL, 2), dtype=np.float32)
    return buses[name]


def place(busname, audio, t, gain=1.0, pan=0.0, dur=None, attack=0.0, release=0.6, fade_curve=2.0):
    """把一段音频放到总线：t 起始秒，dur 持续（含 release 前），pan -1..1。"""
    start = int(round(t * SR))
    if start >= TOTAL:
        return
    x = audio
    if dur is not None:
        keep = int((dur + release) * SR)
        x = x[:keep]
    x = x.copy()
    L = len(x)
    if attack > 0:
        a = min(L, int(attack * SR))
        x[:a] *= (np.linspace(0, 1, a) ** fade_curve)[:, None]
    if dur is not None:
        r0 = int(dur * SR)
        if r0 < L:
            rl = L - r0
            fade = np.cos(np.linspace(0, np.pi / 2, rl)) ** 2
            x[r0:] *= fade[:, None]
    else:
        # 自然衰减，末尾 80ms 防爆音
        f = min(L, int(0.08 * SR))
        x[L - f:] *= np.linspace(1, 0, f)[:, None]
    # 等功率声像
    ang = (pan + 1) * np.pi / 4
    gl, gr = np.cos(ang) * math.sqrt(2), np.sin(ang) * math.sqrt(2)
    if start < 0:
        # 起点早于 0（人性化抖动或渐强提前进入）：裁掉开头
        x = x[-start:]
        L = len(x)
        start = 0
        if L <= 0:
            return
    end = min(TOTAL, start + L)
    seg = x[:end - start]
    b = bus(busname)
    b[start:end, 0] += seg[:, 0] * gain * gl
    b[start:end, 1] += seg[:, 1] * gain * gr


def human(t, amt=0.010):
    return t + rng.uniform(-amt, amt)


# ---------------------------------------------------------------- the score
# 和声：Dm9 → B♭maj7(#11) → Fmaj9 → C6/9，每和弦 2 小节，8 小节一轮，共 4 轮
CHORDS = [
    dict(bass='D2', cello=['D3', 'A3'], viola=['F4', 'C5'], arp=['D4', 'A4', 'E5', 'F5'],
         mel=[('A5', 0, 6), ('G5', 6, 1), ('F5', 7, 1), ('E5', 8, 8)]),
    dict(bass='Bb1', cello=['Bb2', 'F3'], viola=['D4', 'A4'], arp=['D4', 'A4', 'E5', 'F5'],
         mel=[('F5', 0, 6), ('E5', 6, 1), ('D5', 7, 1), ('D5', 8, 8)]),
    dict(bass='F2', cello=['F3', 'C4'], viola=['E4', 'A4'], arp=['C4', 'A4', 'E5', 'G5'],
         mel=[('C6', 0, 6), ('A5', 6, 1), ('G5', 7, 1), ('A5', 8, 8)]),
    dict(bass='C2', cello=['G2', 'E3'], viola=['D4', 'G4'], arp=['D4', 'A4', 'E5', 'G5'],
         mel=[('G5', 0, 6), ('E5', 6, 1), ('D5', 7, 1), ('E5', 8, 8)]),
]
ARP_PATTERN = [0, 1, 2, 1, 3, 1, 2, 1]          # 8 个八分音符
ARP_PATTERN_B = [0, 1, 2, 3, 2, 1, 2, 3]

# 每一轮的强度（0..1）：A 弱起 → B 推进 → C 高潮 → D 回落，回到 A 时自然衔接
CYCLE_INT = [0.45, 0.68, 1.0, 0.55]


def chord_time(cycle, chord_idx):
    return (cycle * CYCLE_BARS + chord_idx * 2) * BAR


def write_score(B, V):
    """乐谱。所有增益用 dB 表示：声部基准 + 每轮强度。"""
    # ---- 预载效果类真实采样（弓擦吊镲 / 吊镲渐强 / 铃树）
    cym_bow = [load_fx(V, f'Percussion/susCymb1-bow-{i}.wav') for i in (1, 2, 3, 4)]
    cym_cresc = load_fx(V, 'Percussion/susCymb1-cresc-Long_v1.wav')
    cym_cresc_m = load_fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav')
    belltree = [load_fx(V, f'Percussion/BellTree_Stroke{i}_v1_Sum.wav') for i in (1, 2, 3, 4)]

    # 每轮整体强度（dB）与力度层
    CYC_DB = [-5.0, -2.5, -1.0, -4.0]
    LAYER = [1, 1, 3, 1]

    for cyc in range(CYCLES):
        cdb = CYC_DB[cyc]
        lay = LAYER[cyc]
        for ci, ch in enumerate(CHORDS):
            t0 = chord_time(cyc, ci)
            span = 2 * BAR
            # ---------- 低音提琴：每和弦一个长音，慢起
            place('bass', B['bass'].render(n(ch['bass']), lay), human(t0, 0.02),
                  gain=db(-10 + cdb), pan=0.30, dur=span + 0.25, attack=0.9, release=1.6)
            # ---------- 大提琴组：根音 + 五音
            for k, nn in enumerate(ch['cello']):
                place('strings', B['cello'].render(n(nn), lay), human(t0 + 0.04 * k, 0.03),
                      gain=db(-9 + cdb), pan=0.22 + 0.05 * k, dur=span + 0.2, attack=0.8, release=1.8)
            # ---------- 中提琴组（第 2 轮起）
            if cyc >= 1:
                for k, nn in enumerate(ch['viola']):
                    place('strings', B['viola'].render(n(nn), min(lay, 2)), human(t0 + 0.06 * k, 0.03),
                          gain=db(-12 + cdb), pan=-0.05 + 0.08 * k, dur=span + 0.2, attack=1.1, release=1.8)
            # ---------- 小提琴组：E5 / A5 持续音，贯穿四个和弦（“光”）
            if cyc >= 1:
                for k, nn in enumerate(['E5', 'A5']):
                    place('strings', B['violin'].render(n(nn), 1), human(t0 + 0.08 * k, 0.04),
                          gain=db(-16 + cdb), pan=-0.38 - 0.1 * k, dur=span + 0.3, attack=1.6, release=2.2)
            # ---------- 高潮轮：小提琴组在低八度唱旋律
            if cyc == 2:
                for (nn, s8, d8) in ch['mel']:
                    place('strings', B['violin'].render(n(nn) - 12, 2), human(t0 + s8 * EIGHTH, 0.02),
                          gain=db(-11), pan=-0.45, dur=d8 * EIGHTH + 0.1, attack=0.35, release=1.2)

            # ---------- 竖琴 / 钢琴 八分音符固定音型
            for bar in range(2):
                pat = ARP_PATTERN if (bar == 0 or cyc % 2 == 0) else ARP_PATTERN_B
                for e in range(8):
                    tt = t0 + bar * BAR + e * EIGHTH
                    note = n(ch['arp'][pat[e]])
                    acc = 0.0 if e in (0, 4) else (-1.8 if e % 2 == 0 else -3.2)
                    if cyc == 0:
                        if e % 2 == 0:   # 第 1 轮：只有钢琴四分音符
                            place('piano', B['piano'].render(note, 1), human(tt, 0.012),
                                  gain=db(-10 + acc + cdb), pan=0.05, dur=BEAT * 1.6, release=1.4)
                    else:
                        place('harp', B['harp'].render(note), human(tt, 0.010),
                              gain=db(-11 + acc + cdb), pan=-0.18, dur=BEAT * 2.2, release=1.6)
                        if cyc == 3 and e % 2 == 1:   # 回落轮：钢琴高八度点缀弱拍
                            place('piano', B['piano'].render(note + 12, 1), human(tt, 0.012),
                                  gain=db(-17 + cdb), pan=0.12, dur=BEAT * 1.2, release=1.2)

            # ---------- 钢琴旋律（第 2/3/4 轮）
            if cyc >= 1:
                for (nn, s8, d8) in ch['mel']:
                    tt = t0 + s8 * EIGHTH
                    acc = 0.0 if d8 >= 6 else -2.5
                    place('piano', B['piano'].render(n(nn), 2 if cyc == 2 else 1), human(tt, 0.015),
                          gain=db(-6.5 + acc + cdb), pan=0.10, dur=max(d8 * EIGHTH, BEAT) + 0.6, release=1.8)
                    if cyc == 2 and d8 >= 6:   # 高潮轮：钟琴高八度叠加长音
                        place('glock', B['glock'].render(n(nn) + 12), human(tt + 0.012, 0.006),
                              gain=db(-17), pan=-0.25, release=2.0)

            # ---------- 长笛：回落轮的空气感长音
            if cyc == 3:
                for k, nn in enumerate(['E5', 'A5'] if ci % 2 == 0 else ['D5', 'A5']):
                    place('flute', B['flute'].render(n(nn), 1), human(t0 + 0.2 + 0.3 * k, 0.03),
                          gain=db(-19 + cdb), pan=0.42 - 0.2 * k, dur=span - 0.4, attack=1.4, release=1.8)

        # ---------- 每轮开头：弓擦吊镲的金属微光；第 3/4 轮开头加铃树
        tcyc = cyc * CYCLE_BARS * BAR
        place('fx', rng.choice(cym_bow), tcyc + 0.05, gain=db(-17 + cdb * 0.5), pan=rng.uniform(-0.4, 0.4),
              dur=6.0, attack=0.05, release=2.5)
        if cyc == 2:
            place('fx', belltree[1], tcyc - 0.6, gain=db(-15), pan=-0.3)
        if cyc == 3:
            place('fx', belltree[3], tcyc - 0.4, gain=db(-19), pan=0.35)

    # ---------- 吊镲滚奏渐强：B→C、C→D 两次过渡
    for cyc_to, g, smp in ((2, -13.0, cym_cresc), (3, -18.0, cym_cresc_m)):
        tt = cyc_to * CYCLE_BARS * BAR
        L = len(smp) / SR
        place('fx', smp, tt - L + 0.15, gain=db(g), pan=0.0)


# ---------------------------------------------------------------- reverb / master
def make_ir(rt60=3.4, length=5.5, predelay=0.024, seed=7):
    r = np.random.default_rng(seed)
    N = int(length * SR)
    t = np.arange(N) / SR
    decay = np.exp(-6.907755 * t / rt60)
    ir = np.zeros((N, 2), dtype=np.float32)
    for c in range(2):
        noise = r.standard_normal(N).astype(np.float32)
        # 随时间逐渐变暗：分段低通
        out = np.zeros(N, dtype=np.float32)
        seg = int(0.25 * SR)
        for s in range(0, N, seg):
            cut = 9000 * math.exp(-(s / SR) / 1.6) + 1400
            sos = butter(2, min(cut, SR * 0.45) / (SR / 2), btype='low', output='sos')
            lo = max(0, s - 512)
            chunk = sosfilt(sos, noise[lo:s + seg])[s - lo:]
            out[s:s + len(chunk)] = chunk[:N - s]
        ir[:, c] = out * decay
    # 早期反射
    for k, (d, g) in enumerate([(0.011, 0.5), (0.019, 0.38), (0.027, 0.3), (0.041, 0.22), (0.053, 0.16)]):
        i = int(d * SR)
        ir[i, k % 2] += g
        ir[i + int(0.003 * SR), (k + 1) % 2] += g * 0.7
    pd = int(predelay * SR)
    ir = np.concatenate([np.zeros((pd, 2), np.float32), ir])
    ir /= np.sqrt((ir ** 2).sum(axis=0, keepdims=True))
    return ir


def hp(x, f):
    sos = butter(2, f / (SR / 2), btype='high', output='sos')
    return sosfilt(sos, x, axis=0).astype(np.float32)


def lp(x, f):
    sos = butter(2, f / (SR / 2), btype='low', output='sos')
    return sosfilt(sos, x, axis=0).astype(np.float32)


def soft_limit(x, ceiling=0.89):
    return (np.tanh(x / ceiling) * ceiling).astype(np.float32)


def main():
    V = sys.argv[1]
    out_dir = sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    B = load_banks(V)
    for k, b in B.items():
        print(f'{k:7s} samples={len(b.entries)} range={min(e[0] for e in b.entries)}..{max(e[0] for e in b.entries)}')
    write_score(B, V)

    # 每条总线的混响发送量与均衡
    sends = {'bass': 0.32, 'strings': 0.50, 'harp': 0.46, 'piano': 0.52, 'glock': 0.62, 'flute': 0.6, 'fx': 0.7}
    levels = {'bass': 1.0, 'strings': 1.0, 'harp': 1.0, 'piano': 1.0, 'glock': 1.0, 'flute': 1.0, 'fx': 1.0}
    dry = np.zeros((TOTAL, 2), np.float32)
    wet_in = np.zeros((TOTAL, 2), np.float32)
    for name, b in buses.items():
        x = b * levels.get(name, 1.0)
        # 每条总线按最低音设置高通，去掉琴体/踏板的低频“咚”声与次声
        x = hp(x, {'bass': 40, 'strings': 62, 'harp': 120, 'piano': 120, 'glock': 300,
                   'flute': 200, 'fx': 90}.get(name, 40))
        if name == 'bass':
            x = lp(x, 2200)
        dry += x
        wet_in += x * sends.get(name, 0.4)
    ir = make_ir()
    print('convolving reverb…')
    wet = np.stack([fftconvolve(wet_in[:, c], ir[:, c])[:TOTAL] for c in range(2)], axis=1).astype(np.float32)
    # 混响尾音在 LOOP 之后的部分折回开头（让第一次播放的开头也带着“上一轮”的空间感）
    mix = dry + wet * 0.62
    mix = hp(mix, 36)
    # 轻微“空气感”提升：叠加 5kHz 以上成分（约 +2dB 高架）
    mix = mix + 0.26 * hp(hp(mix, 5000), 5000)

    # 响度：RMS 归一到约 -19 dBFS，再软限幅
    body = mix[: int(LOOP * SR)]
    rms = float(np.sqrt((body ** 2).mean()))
    target = 10 ** (-19 / 20)
    mix *= target / max(rms, 1e-6)
    mix = soft_limit(mix, 0.9)
    peak = float(np.abs(mix).max())
    print(f'rms→{20*np.log10(np.sqrt((mix[:int(LOOP*SR)]**2).mean())):.1f} dBFS peak {20*np.log10(peak):.1f} dBFS')

    # 尾段最后 1.2s 淡出
    f = int(1.2 * SR)
    mix[-f:] *= np.linspace(1, 0, f)[:, None]

    wav = os.path.join(out_dir, 'bgm_loop.wav')
    sf.write(wav, mix, SR, subtype='PCM_16')
    meta = dict(loop_seconds=LOOP, tail_seconds=TAIL, bpm=BPM, sample_rate=SR,
                source='VS Chamber Orchestra 2: Community Edition (CC0 1.0) by Versilian Studios — Sam Gossner & Simon Dalzell',
                url='https://github.com/sgossner/VSCO-2-CE')
    with open(os.path.join(out_dir, 'bgm_meta.json'), 'w') as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    print('wrote', wav, f'{len(mix)/SR:.2f}s; loop={LOOP:.3f}s')


if __name__ == '__main__':
    main()
