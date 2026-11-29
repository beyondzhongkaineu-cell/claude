#!/usr/bin/env python3
"""
《蓝焰 BLUE FLAME》配乐 —— 高燃管弦（全部由真实乐器录音采样编排，无任何振荡器合成音色）

声源：VS Chamber Orchestra 2: Community Edition（Versilian Studios，CC0 1.0 公有领域，真实乐手录音）
      https://github.com/sgossner/VSCO-2-CE
      音高映射读取该库 SFZ 分支里作者提供的 .sfz 文件（pitch_keycenter / 力度层 / 音量），不靠文件名猜音高。
用到的乐器：大提琴组、中提琴组、小提琴组（断奏 / 长音 / 震音）、独奏低音提琴、圆号、小号、长号、大号、
           定音鼓（单击 / 滚奏）、大鼓、民族大鼓、军鼓、次中音鼓、吊镲、碰镲、锣、立式钢琴、竖琴、钟琴

本脚本只做“编排 + 混音”：按乐谱把真实录音的单音放到时间轴上（±几个半音内重采样移调，采样器的标准做法），
同一声部叠 2–3 个不同采样并错开几毫秒做出“声部齐奏”的厚度，再加混响、总线压缩与限幅。

结构（120 BPM，4/4，D 小调 → D 大调结束，1 小节 = 2 秒）：
  1–4   0–8 s    寂静：低音持续 + 钢琴主题 + 心跳
  5–12  8–24 s   积蓄：弦乐断奏固定音型，圆号长音，民族大鼓，逐步加厚
  13    24 s     风暴顶点：全奏重击
  14–15 26–30 s  坠落：只剩低音震音、钢琴下行、心跳
  16    30–32 s  静默 1 拍半 → 军鼓滚奏 + 反向吊镲推进
  17–24 32–48 s  爆发：圆号 + 长号主题，弦乐十六分音符，大鼓组
  25–32 48–64 s  升华：小号高八度接过主题，钟琴点亮“群星”，60–63 s 四记重击
  33    64 s     终章：D 大调全奏，余音到 72 s

用法：
  python3 compose_blueflame_bgm.py <VSCO-2-CE 目录> <SFZ 目录> <输出目录> [<事件表 json 路径>]
输出：bgm.wav（48 kHz / 24 bit）、stems 预听用的分轨 wav、events.json（画面卡点用）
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
from scipy.signal import resample_poly, fftconvolve, butter, sosfilt, sosfiltfilt
from scipy.ndimage import maximum_filter1d, minimum_filter1d

SR = 48000
BPM = 120.0
BEAT = 60.0 / BPM          # 0.5 s
BAR = 4 * BEAT             # 2 s
S16 = BEAT / 4
DURATION = 72.0
TOTAL = int(DURATION * SR)

rng = random.Random(20261128)
np_rng = np.random.default_rng(20261128)

NOTE_INDEX = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6,
              'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def n(name):
    m = re.match(r'^([A-G](?:#|b)?)(-?\d)$', name)
    if not m:
        raise ValueError(name)
    return 12 * (int(m.group(2)) + 1) + NOTE_INDEX[m.group(1)]


def db(v):
    return 10 ** (v / 20.0)


def T(bar, beat=0.0):
    """第 bar 小节（从 1 起）第 beat 拍（从 0 起）的绝对秒数。"""
    return (bar - 1) * BAR + beat * BEAT


EVENTS = []          # 画面卡点事件


def ev(kind, t, v=1.0, **kw):
    d = dict(kind=kind, t=round(float(t), 4), v=round(float(v), 3))
    d.update(kw)
    EVENTS.append(d)


# ---------------------------------------------------------------- audio io
_file_cache = {}


def read_audio(path):
    if path not in _file_cache:
        x, sr = sf.read(path, dtype='float32', always_2d=True)
        if sr != SR:
            x = resample_poly(x, SR, sr, axis=0).astype(np.float32)
        if x.shape[1] == 1:
            x = np.repeat(x, 2, axis=1)
        x = x[:, :2]
        # 去掉开头静音，保留 3 ms 预留
        env = np.abs(x).max(axis=1)
        thr = env.max() * 0.003
        idx = int(np.argmax(env > thr))
        idx = max(0, idx - int(0.003 * SR))
        _file_cache[path] = np.ascontiguousarray(x[idx:])
    return _file_cache[path]


def shift_pitch(x, semis):
    if abs(semis) < 1e-6:
        return x
    ratio = Fraction(2 ** (-semis / 12.0)).limit_denominator(600)
    return resample_poly(x, ratio.numerator, ratio.denominator, axis=0).astype(np.float32)


class SfzBank:
    """读取 SFZ：每个 region = (lokey, hikey, keycenter, lovel, hivel, volume_db, path)。"""

    def __init__(self, label, sfz_path, root):
        self.label = label
        self.regions = []
        self.cache = {}
        txt = open(sfz_path, encoding='utf-8', errors='ignore').read().replace('\r', '')
        default_path = ''
        scope = None
        glob_op, group_op, reg = {}, {}, None

        def flush():
            if reg is not None and 'sample' in reg:
                op = dict(glob_op)
                op.update(group_op)
                op.update(reg)
                p = os.path.join(root, (default_path + op['sample']).replace('\\', '/'))
                if os.path.exists(p):
                    kc = int(op.get('pitch_keycenter', op.get('key', 60)))
                    self.regions.append(dict(
                        lokey=int(op.get('lokey', op.get('key', kc))), hikey=int(op.get('hikey', op.get('key', kc))),
                        kc=kc + float(op.get('tune', 0)) / 100.0, lovel=int(op.get('lovel', 0)),
                        hivel=int(op.get('hivel', 127)), vol=float(op.get('volume', 0)), path=p))

        for raw in txt.split('\n'):
            line = raw.split('//')[0].strip()
            if not line:
                continue
            for tok in re.findall(r'<\w+>|[a-z_]+=[^\s<]+(?:\s+[^\s=<]+(?=\s|$))*', line):
                if tok.startswith('<'):
                    flush()
                    reg = None
                    scope = tok
                    if tok == '<group>':
                        group_op = {}
                    elif tok == '<global>':
                        glob_op = {}
                    elif tok == '<region>':
                        reg = {}
                    continue
                k, v = tok.split('=', 1)
                if scope == '<control>':
                    if k == 'default_path':
                        default_path = v
                elif scope == '<global>':
                    glob_op[k] = v
                elif scope == '<group>':
                    group_op[k] = v
                elif scope == '<region>':
                    reg[k] = v
        flush()
        if not self.regions:
            raise RuntimeError(f'empty bank {label} ({sfz_path})')

    def pick(self, midi, vel, avoid=None):
        c = [r for r in self.regions if r['lokey'] <= midi <= r['hikey'] and r['lovel'] <= vel <= r['hivel']]
        if not c:
            c = [r for r in self.regions if r['lovel'] <= vel <= r['hivel']] or self.regions
            best = min(abs(r['kc'] - midi) for r in c)
            c = [r for r in c if abs(r['kc'] - midi) <= best + 1e-6]
        if avoid is not None and len(c) > 1:
            c2 = [r for r in c if r['path'] != avoid]
            c = c2 or c
        return rng.choice(c)

    def render(self, midi, vel=90, detune_cents=0.0, avoid=None, alt=0):
        """alt != 0：故意借用相邻音区的采样再移调，换一种音色做“第二位演奏者”。"""
        r = self.pick(midi + alt, vel, avoid)
        semis = midi - r['kc'] + detune_cents / 100.0
        key = (r['path'], round(semis, 3))
        if key not in self.cache:
            x = read_audio(r['path'])
            self.cache[key] = shift_pitch(x, semis) * db(r['vol'])
        return self.cache[key], r['path']


class FileBank:
    """无音高打击乐：按力度挑文件并轮换。entries = [(level, path)]，level 越大越响。"""

    def __init__(self, label, entries, norm=True):
        self.label = label
        self.entries = sorted(entries)
        if not self.entries:
            raise RuntimeError(f'empty file bank {label}')
        self.norm = norm
        self.cache = {}
        self.last = None

    def render(self, level):
        levels = sorted({e[0] for e in self.entries})
        lv = min(levels, key=lambda l: abs(l - level))
        c = [e[1] for e in self.entries if e[0] == lv]
        if self.last in c and len(c) > 1:
            c = [p for p in c if p != self.last]
        p = rng.choice(c)
        self.last = p
        if p not in self.cache:
            x = read_audio(p)
            if self.norm:
                pk = float(np.abs(x).max()) + 1e-9
                x = x * (0.5 / pk)
            self.cache[p] = x
        return self.cache[p]


# ---------------------------------------------------------------- mixing core
buses = {}


def bus(name):
    if name not in buses:
        buses[name] = np.zeros((TOTAL, 2), dtype=np.float32)
    return buses[name]


def place(busname, audio, t, gain=1.0, pan=0.0, dur=None, attack=0.0, release=0.3):
    start = int(round(t * SR))
    if start >= TOTAL:
        return
    x = audio
    if dur is not None:
        x = x[:int((dur + release) * SR)]
    x = x.copy()
    L = len(x)
    if L == 0:
        return
    if attack > 0:
        a = min(L, int(attack * SR))
        x[:a] *= (np.linspace(0, 1, a) ** 1.6)[:, None]
    if dur is not None:
        r0 = int(dur * SR)
        if r0 < L:
            x[r0:] *= (np.cos(np.linspace(0, np.pi / 2, L - r0)) ** 2)[:, None]
    f = min(L, int(0.02 * SR))
    x[L - f:] *= np.linspace(1, 0, f)[:, None]
    ang = (pan + 1) * np.pi / 4
    gl, gr = np.cos(ang) * math.sqrt(2), np.sin(ang) * math.sqrt(2)
    if start < 0:
        x = x[-start:]
        start = 0
        L = len(x)
        if L <= 0:
            return
    end = min(TOTAL, start + L)
    seg = x[:end - start]
    b = bus(busname)
    b[start:end, 0] += seg[:, 0] * gain * gl
    b[start:end, 1] += seg[:, 1] * gain * gr


def human(t, amt=0.006):
    return t + rng.uniform(-amt, amt)


def play(bank, busname, pitch, t, dur, vel, gain_db, pan=0.0, players=1, attack=0.0, release=0.25,
         spread=0.012, detune=6.0, legato=False, alt_choices=(0, 2, -2)):
    """一个音符；players > 1 时叠加多位“演奏者”（不同采样 / 轻微失谐 / 错开几毫秒 / 声像展开）。"""
    midi = n(pitch) if isinstance(pitch, str) else pitch
    last = None
    for k in range(players):
        alt = alt_choices[k % len(alt_choices)] if players > 1 else 0
        x, last = bank.render(midi, vel, detune_cents=rng.uniform(-detune, detune) if players > 1 else 0.0,
                              avoid=last, alt=alt)
        pk = pan + (k - (players - 1) / 2) * 0.18
        g = db(gain_db) / math.sqrt(players) * (1.0 if k == 0 else 0.92)
        place(busname, x, human(t, spread if k else 0.004), gain=g, pan=max(-1, min(1, pk)), dur=dur,
              attack=attack if not legato else max(attack, 0.03), release=release)


# ---------------------------------------------------------------- banks
def load_banks(V, S):
    B = {}
    sfz = lambda f: os.path.join(S, f)
    B['vln_spic'] = SfzBank('vln_spic', sfz('ViolinEnsSpic.sfz'), V)
    B['vla_spic'] = SfzBank('vla_spic', sfz('ViolaEnsSpic.sfz'), V)
    B['vc_spic'] = SfzBank('vc_spic', sfz('CelloEnsSpic.sfz'), V)
    B['cb_spic'] = SfzBank('cb_spic', sfz('ContrabassSpic.sfz'), V)
    B['vln_sus'] = SfzBank('vln_sus', sfz('ViolinEnsSusVib.sfz'), V)
    B['vla_sus'] = SfzBank('vla_sus', sfz('ViolaEnsSusVib.sfz'), V)
    B['vc_sus'] = SfzBank('vc_sus', sfz('CelloEnsSusVib.sfz'), V)
    B['cb_sus'] = SfzBank('cb_sus', sfz('ContrabassSusNV.sfz'), V)
    B['vc_trem'] = SfzBank('vc_trem', sfz('CelloEnsTrem.sfz'), V)
    B['vln_trem'] = SfzBank('vln_trem', sfz('ViolinEnsTrem.sfz'), V)
    B['hn_sus'] = SfzBank('hn_sus', sfz('FHornSus.sfz'), V)
    B['hn_stac'] = SfzBank('hn_stac', sfz('FHornStac.sfz'), V)
    B['tp_sus'] = SfzBank('tp_sus', sfz('TrumpetSus.sfz'), V)
    B['tp_stac'] = SfzBank('tp_stac', sfz('TrumpetStac.sfz'), V)
    B['tb_sus'] = SfzBank('tb_sus', sfz('TromboneSus.sfz'), V)
    B['tb_stac'] = SfzBank('tb_stac', sfz('TromboneStac.sfz'), V)
    B['tu_sus'] = SfzBank('tu_sus', sfz('TubaSus.sfz'), V)
    B['tu_stac'] = SfzBank('tu_stac', sfz('TubaStac.sfz'), V)
    B['timp'] = SfzBank('timp', sfz('Timpani.sfz'), V)
    B['timp_roll'] = SfzBank('timp_roll', sfz('TimpaniRolls.sfz'), V)
    B['piano'] = SfzBank('piano', sfz('VSUpright1.sfz'), V)
    B['harp'] = SfzBank('harp', sfz('Harp.sfz'), V)
    B['glock'] = SfzBank('glock', sfz('Glockenspiel.sfz'), V)

    lvl = {'pppp': 0, 'ppp': 1, 'pp': 2, 'p': 3, 'mp': 4, 'mf': 5, 'f': 6, 'ff': 7, 'fff': 8}

    def files(pattern, rx):
        out = []
        for p in glob.glob(os.path.join(V, pattern)):
            m = re.search(rx, os.path.basename(p))
            if m and m.group(1) in lvl:
                out.append((lvl[m.group(1)], p))
        return out

    P1 = 'VSCO 1 Percussion/drums'
    B['taiko'] = FileBank('taiko', files(f'{P1}/other/ethnic/giant/sticks/*.wav', r'_hit_([a-z]+)_\d'))
    B['taiko_m'] = FileBank('taiko_m', files(f'{P1}/other/ethnic/giant/mallet/*.wav', r'_hit_([a-z]+)_\d'))
    B['taiko_h'] = FileBank('taiko_h', files(f'{P1}/other/ethnic/giant/hand/*.wav', r'_hit_([a-z]+)_\d'))
    B['bd'] = FileBank('bd', files(f'{P1}/bass/*.wav', r'^bdrum_([a-z]+)_\d'))
    B['bd_mute'] = FileBank('bd_mute', files(f'{P1}/bass/*.wav', r'^bdrum_muted_([a-z]+)_\d'))
    B['tomH'] = FileBank('tomH', files(f'{P1}/tenor/tenor_higher/*.wav', r'_([a-z]+)_\d'))
    B['tomL'] = FileBank('tomL', files(f'{P1}/tenor/tenor_lower/*.wav', r'_([a-z]+)_\d'))
    snare = []
    for p in glob.glob(os.path.join(V, 'Percussion/Snare2-HitSN_v*_rr*_Sum.wav')):
        m = re.search(r'_v(\d)_', p)
        snare.append((int(m.group(1)), p))
    B['snare'] = FileBank('snare', snare)
    B['snare1'] = FileBank('snare1', files(f'{P1}/snare/drum1/*.wav', r'snare1_([a-z]+)_\d'))
    crash = []
    for p in glob.glob(os.path.join(V, 'Percussion/cymbal-crash1_*_rr*.wav')):
        m = re.search(r'crash1_([a-z]+)_rr', p)
        crash.append((lvl[m.group(1)], p))
    B['crash'] = FileBank('crash', crash, norm=False)
    B['gong'] = FileBank('gong', [(lvl[k], os.path.join(V, f'Percussion/gongHit_{k}.wav')) for k in ('p', 'mf', 'f', 'fff')], norm=False)
    return B


def fx(V, rel, norm_peak=0.5):
    x = read_audio(os.path.join(V, rel))
    return x * (norm_peak / (float(np.abs(x).max()) + 1e-9))


# ---------------------------------------------------------------- harmony
CH = {
    'Dm': dict(root='D', tones=['D', 'F', 'A']),
    'Bb': dict(root='Bb', tones=['Bb', 'D', 'F']),
    'F': dict(root='F', tones=['F', 'A', 'C']),
    'C': dict(root='C', tones=['C', 'E', 'G']),
    'Gm': dict(root='G', tones=['G', 'Bb', 'D']),
    'A': dict(root='A', tones=['A', 'C#', 'E']),
    'D': dict(root='D', tones=['D', 'F#', 'A']),
}
CHORD_OF_BAR = {}
for b, c in zip(range(5, 13), ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(17, 25), ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'C', 'A']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(25, 31), ['Bb', 'C', 'Dm', 'F', 'Bb', 'C']):
    CHORD_OF_BAR[b] = c


def pitch_in(nm, octave):
    return n(f'{nm}{octave}')


def nearest(nm, around):
    """音名 nm 最接近 around（midi）的那个音。"""
    base = NOTE_INDEX[nm]
    best = None
    for o in range(0, 9):
        m = 12 * (o + 1) + base
        if best is None or abs(m - around) < abs(best - around):
            best = m
    return best


# ---------------------------------------------------------------- the score
def write_score(B, V):
    # ---------- 预载效果类真实采样
    cym_cresc_long = fx(V, 'Percussion/susCymb1-cresc-Long_v1.wav')
    cym_cresc_med = fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav')
    cym_cresc_short = fx(V, 'Percussion/susCymb1-cresc-Short_v1.wav')
    crash_rev = fx(V, 'Percussion/cymbal-crash1_ff_rr1.wav')[::-1].copy()
    snare_roll = fx(V, 'Percussion/Snare2-rollSN_v5_rr1_Sum.wav')
    snare_roll_soft = fx(V, 'Percussion/Snare2-rollSN_v3_rr1_Sum.wav')
    gong_scrape = fx(V, 'Percussion/gongscrape_mf.wav')
    sus_hit = fx(V, 'Percussion/susCymb1-hit_fff_rr1.wav')

    def riser(t_end, length, x, gain_db, pan=0.0, busname='fx'):
        """把渐强类采样“最响处”对齐到 t_end。"""
        env = np.abs(x).mean(axis=1)
        k = int(0.02 * SR)
        sm = np.convolve(env, np.ones(k) / k, mode='same')
        peak = int(np.argmax(sm))
        st = max(0, peak - int(length * SR))
        seg = x[st:peak + int(0.05 * SR)].copy()
        fl = min(len(seg), int(0.25 * SR))
        seg[:fl] *= np.linspace(0, 1, fl)[:, None] ** 2
        place(busname, seg, t_end - (peak - st) / SR, gain=db(gain_db), pan=pan)

    def heartbeat(t, g=-6.0):
        place('drums', B['taiko_h'].render(3), t, gain=db(g), pan=0.0)
        place('drums', B['taiko_h'].render(2), t + 0.22, gain=db(g - 5), pan=0.0)
        place('drums', B['bd_mute'].render(3), t, gain=db(g - 4))
        ev('heart', t, 1.0)

    # ============ A：寂静（1–4 小节，0–8 s）
    # 低音持续：低音提琴 D2 + 大提琴 D3/A3（极弱，慢起）
    play(B['cb_sus'], 'low', 'D2', 0.0, 8.6, 40, -6, pan=0.15, attack=2.5, release=2.0)
    play(B['vc_sus'], 'strL', 'D3', 0.3, 8.3, 40, -9, pan=0.25, attack=2.8, release=2.0)
    play(B['vc_sus'], 'strL', 'A3', 2.2, 6.4, 40, -12, pan=0.3, attack=2.6, release=2.0)
    play(B['vla_sus'], 'strL', 'F4', 4.2, 4.4, 40, -15, pan=-0.1, attack=2.4, release=2.0)
    # 钢琴主题（主题头的增值）：D5 — A5 — Bb5 A5 F5 — E5 D5 — A4
    pno = [('D5', T(1, 0.5), 1.5, 62), ('A5', T(1, 2.0), 2.0, 56), ('Bb5', T(2, 0), 1.5, 60), ('A5', T(2, 1.5), 0.5, 50),
           ('F5', T(2, 2.0), 2.0, 56), ('E5', T(3, 0), 2.0, 54), ('D5', T(3, 2.0), 2.0, 52), ('A4', T(4, 0), 4.0, 50)]
    for nm, t, d, v in pno:
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.6, v, -11, pan=0.08, release=2.2)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, d * BEAT + 0.6, v - 14, -21, pan=0.0, release=2.2)
        ev('piano', t, v / 64.0, note=nm)
    for t in (T(3, 0), T(3, 2), T(4, 0), T(4, 2)):
        heartbeat(t, g=-10 + (t - 4.0) * 0.8)
    riser(T(5, 0), 2.2, cym_cresc_short, -12, pan=0.2)
    play(B['timp_roll'], 'timp', 'D2', T(4, 0), 2.0, 50, -16, attack=1.6, release=0.1)

    # ============ B：积蓄（5–12 小节，8–24 s）
    for bar in range(5, 13):
        ch = CH[CHORD_OF_BAR[bar]]
        t0 = T(bar)
        prog = (bar - 5) / 7.0            # 0 → 1
        root2 = nearest(ch['root'], 40)   # 低音区根音（E2 附近）
        # 低音弦乐 8 分音符断奏（3+3+2 重音）
        acc = [118, 68, 76, 112, 66, 78, 110, 84]
        for e in range(8):
            v = int(min(127, acc[e] * (0.62 + 0.38 * prog)))
            p = root2 + (12 if (bar >= 9 and e == 6) else 0)
            play(B['vc_spic'], 'strS', p + 12, t0 + e * 0.25, 0.22, v, -10 + 5 * prog, pan=0.3, players=2, release=0.18)
            play(B['cb_spic'], 'low', p, t0 + e * 0.25, 0.22, v, -10 + 4 * prog, pan=0.2, release=0.2)
        # 中提琴（第 9 小节起）8 分音符上方和弦音
        if bar >= 9:
            tones = [nearest(x, 62) for x in ch['tones']]
            tones.sort()
            pat = [0, 1, 2, 1, 0, 1, 2, 1]
            for e in range(8):
                v = [104, 70, 82, 70, 100, 70, 84, 74][e]
                play(B['vla_spic'], 'strS', tones[pat[e]], t0 + e * 0.25, 0.2, v, -13 + 4 * prog, pan=-0.2, players=2,
                     release=0.16)
        # 圆号长音和弦（两小节换气）
        tones = sorted(nearest(x, 57) for x in ch['tones'])
        for k, p in enumerate(tones):
            play(B['hn_sus'], 'brass', p, t0 + 0.02 * k, BAR - 0.05, 50 if bar < 9 else 80, -15 + 5 * prog,
                 pan=-0.25 + 0.15 * k, players=2, attack=0.35, release=0.4)
        # 长号 + 大号根音（第 9 小节起）
        if bar >= 9:
            play(B['tb_sus'], 'brassL', nearest(ch['root'], 46), t0, BAR - 0.05, 85, -13 + 4 * prog, pan=0.1, players=2,
                 attack=0.2, release=0.4)
            play(B['tu_sus'], 'brassL', nearest(ch['root'], 34), t0, BAR - 0.05, 80, -15 + 4 * prog, pan=0.05, attack=0.2,
                 release=0.4)
        # 小提琴高音长音（第 11 小节起，张力）
        if bar >= 11:
            top = nearest(ch['tones'][1], 76)
            play(B['vln_sus'], 'strL', top, t0, BAR, 70, -13, pan=-0.4, players=2, attack=0.6, release=0.6)
        # 打击乐：民族大鼓每小节 1 拍 + 3.5 拍弱起；第 9 小节起加大鼓、军鼓轻击
        lvl_t = 5 if bar < 9 else 6
        place('drums', B['taiko'].render(lvl_t), human(t0, 0.003), gain=db(-7 + 3 * prog))
        ev('hit', t0, 0.55 + 0.35 * prog, inst='taiko')
        place('drums', B['taiko'].render(lvl_t - 1), human(t0 + 1.75, 0.003), gain=db(-12 + 3 * prog))
        ev('hit', t0 + 1.75, 0.35 + 0.2 * prog, inst='taiko')
        if bar >= 7:
            place('drums', B['taiko'].render(lvl_t - 1), human(t0 + 1.0, 0.003), gain=db(-10 + 3 * prog))
            ev('hit', t0 + 1.0, 0.4 + 0.2 * prog, inst='taiko')
        if bar >= 9:
            place('drums', B['bd'].render(6), human(t0, 0.002), gain=db(-6))
            for s in (4, 12):
                place('drums', B['snare'].render(3), human(t0 + s * S16, 0.004), gain=db(-14 + 4 * prog), pan=-0.1)
                ev('snare', t0 + s * S16, 0.4)
            # 定音鼓根音
            place('timp', B['timp'].render(nearest(ch['root'], 43), 90)[0], human(t0, 0.003), gain=db(-6))
            ev('timp', t0, 0.6)
        if bar == 8:
            # 三记分句重击“风暴 · 失去 · 长夜”之后的推进：16 分音符次中音鼓
            for s in range(12, 16):
                place('drums', (B['tomH'] if s % 2 else B['tomL']).render(5 + (s - 12) // 2), human(t0 + s * S16, 0.003),
                      gain=db(-9 + (s - 12)), pan=0.2 if s % 2 else -0.2)
        # 第 7 小节三个词：12.0 / 13.0 / 14.0 s 的重音（风暴 · 失去 · 长夜）
    for k, t in enumerate((T(7, 0), T(7, 2), T(8, 0))):
        place('drums', B['taiko_m'].render(7), t, gain=db(-2))
        place('drums', B['bd'].render(7), t, gain=db(-6))
        place('timp', B['timp'].render(n('D2'), 110)[0], t, gain=db(-4))
        play(B['tb_stac'], 'brassL', 'D3', t, 0.5, 110, -5, players=2)
        play(B['hn_stac'], 'brass', 'A3', t, 0.5, 110, -6, players=2)
        ev('word', t, 1.0, idx=k)
    # 第 12 小节：定音鼓 8 分音符渐强 + 吊镲渐强 + 军鼓滚奏推向风暴顶点
    for e in range(8):
        place('timp', B['timp'].render(n('A2'), 70 + e * 7)[0], human(T(12, e * 0.5), 0.003), gain=db(-14 + e * 1.0))
        ev('timp', T(12, e * 0.5), 0.3 + e * 0.08)
    riser(T(13, 0), 3.0, cym_cresc_med, -9, pan=-0.2)
    riser(T(13, 0), 2.0, snare_roll, -13, pan=0.1, busname='drums')
    play(B['timp_roll'], 'timp', 'A2', T(12, 0), 2.0, 110, -13, attack=1.8, release=0.05)

    # ============ 13：风暴顶点（24 s）——全奏重击，然后迅速衰减
    t13 = T(13, 0)
    for p in ('D2', 'D3', 'A3'):
        play(B['tb_sus'], 'brassL', p, t13, 1.6, 120, -3, players=2, release=0.9)
    for p in ('D4', 'F4', 'A4'):
        play(B['hn_sus'], 'brass', p, t13, 1.6, 120, -4, players=2, release=0.9)
    play(B['tu_sus'], 'brassL', 'D2', t13, 1.6, 120, -4, release=0.9)
    play(B['tp_sus'], 'brass', 'D5', t13, 1.2, 120, -7, players=2, release=0.9)
    for p in ('D3', 'A3'):
        play(B['vc_trem'], 'strL', p, t13, 2.5, 110, -6, players=2, release=1.0)
    play(B['vln_trem'], 'strL', 'D5', t13, 2.5, 110, -9, players=2, release=1.0)
    place('drums', B['taiko'].render(8), t13, gain=db(0))
    place('drums', B['bd'].render(8), t13, gain=db(-2))
    place('timp', B['timp'].render(n('D2'), 127)[0], t13, gain=db(-1))
    place('cym', B['crash'].render(8), t13, gain=db(-4), pan=-0.3)
    place('cym', B['gong'].render(8), t13, gain=db(-6), pan=0.3)
    ev('impact', t13, 1.0)
    ev('crash', t13, 1.0)

    # ============ 14–15：坠落（26–30 s）——低音震音、钢琴下行、心跳
    play(B['vc_trem'], 'strL', 'Bb2', T(14, 0), 2.1, 60, -12, pan=0.25, attack=0.4, release=0.8)
    play(B['vc_trem'], 'strL', 'A2', T(15, 0), 2.0, 50, -14, pan=0.25, attack=0.3, release=1.2)
    play(B['cb_sus'], 'low', 'Bb1', T(14, 0), 2.1, 50, -10, attack=0.4, release=0.6)
    play(B['cb_sus'], 'low', 'A1', T(15, 0), 2.0, 45, -12, attack=0.3, release=1.5)
    play(B['vln_sus'], 'strL', 'A5', T(13, 2), 4.0, 40, -18, pan=-0.4, attack=1.0, release=2.0)
    pno2 = [('F5', T(14, 0), 1.0), ('E5', T(14, 1), 1.0), ('D5', T(14, 2), 2.0), ('C#5', T(15, 0), 1.5), ('D5', T(15, 1.5), 0.5),
            ('E5', T(15, 2), 2.0)]
    for nm, t, d in pno2:
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.5, 56, -10, pan=0.08, release=2.0)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, d * BEAT + 0.5, 42, -21, release=2.0)
        ev('piano', t, 0.8, note=nm)
    for t in (T(14, 0), T(14, 2), T(15, 0), T(15, 2)):
        heartbeat(t, g=-8)
    place('fx', gong_scrape * 0.6, T(13, 2), gain=db(-14), pan=0.4)

    # ============ 16：静默（30–32 s）—— 一记心跳 → 反向吊镲 + 军鼓滚奏推进
    heartbeat(T(16, 0), g=-7)
    ev('silence', T(16, 0), 1.0)
    L = int(1.05 * SR)
    place('fx', crash_rev[-L:], T(17, 0) - 1.05, gain=db(-5), pan=-0.15)
    riser(T(17, 0), 1.0, snare_roll, -8, pan=0.15, busname='drums')
    play(B['timp_roll'], 'timp', 'A2', T(16, 2.0), 1.0, 115, -8, attack=0.9, release=0.02)
    # 拾音：16 分音符军鼓渐强
    for s in range(8, 16):
        place('drums', B['snare'].render(5 + (s - 8) // 3), human(T(16, s * 0.25), 0.002), gain=db(-16 + (s - 8) * 1.5), pan=0.05)
    ev('riser', T(16, 2.0), 1.0)

    # ============ D：爆发（17–24 小节，32–48 s）
    theme_D = {
        17: [('D4', 0, 2), ('A4', 2, 2)],
        18: [('Bb4', 0, 1.5), ('A4', 1.5, 0.5), ('F4', 2, 2)],
        19: [('C5', 0, 2), ('A4', 2, 1), ('F4', 3, 1)],
        20: [('G4', 0, 3), ('E4', 3, 1)],
        21: [('D4', 0, 2), ('A4', 2, 2)],
        22: [('Bb4', 0, 1.5), ('C5', 1.5, 0.5), ('D5', 2, 2)],
        23: [('E5', 0, 1.5), ('D5', 1.5, 0.5), ('C5', 2, 2)],
        24: [('A4', 0, 2), ('C#5', 2, 1), ('E5', 3, 1)],
    }
    theme_E = {
        25: [('D5', 0, 2), ('F5', 2, 2)],
        26: [('E5', 0, 1.5), ('F5', 1.5, 0.5), ('G5', 2, 2)],
        27: [('A5', 0, 3), ('F5', 3, 1)],
        28: [('G5', 0, 1.5), ('F5', 1.5, 0.5), ('E5', 2, 1), ('C5', 3, 1)],
        29: [('D5', 0, 2), ('F5', 2, 2)],
        30: [('E5', 0, 1), ('F5', 1, 1), ('G5', 2, 2)],
    }

    def brass_theme(bar, notes, lead_bank, lead_gain, lead_oct, lead_players, lead_pan, layer_low=True, vel=118):
        for nm, b0, d in notes:
            t = T(bar, b0)
            dur = d * BEAT
            p = n(nm) + 12 * lead_oct
            play(lead_bank, 'brass', p, t, dur - 0.02, vel, lead_gain, pan=lead_pan, players=lead_players, attack=0.015,
                 release=0.22, legato=True)
            if layer_low:
                # 长号低八度加厚
                play(B['tb_sus'], 'brassL', p - 12, t, dur - 0.02, vel, lead_gain - 3, pan=0.15, players=2, attack=0.015,
                     release=0.22, legato=True)
            ev('theme', t, 1.0, dur=dur, note=nm)

    for bar in range(17, 31):
        t0 = T(bar)
        ch = CH[CHORD_OF_BAR[bar]]
        E = bar >= 25
        # ---- 主题
        if bar in theme_D:
            brass_theme(bar, theme_D[bar], B['hn_sus'], 0.5, 0, 3, -0.15)
            if bar >= 21:   # 后半段小号叠加主题
                for nm, b0, d in theme_D[bar]:
                    play(B['tp_sus'], 'brass', nm, T(bar, b0), d * BEAT - 0.02, 100, -9, pan=-0.3, players=2,
                         attack=0.015, release=0.2, legato=True)
        if bar in theme_E:
            # 升华：小号高八度领奏，圆号同度，长号低八度
            for nm, b0, d in theme_E[bar]:
                t = T(bar, b0)
                play(B['tp_sus'], 'brass', nm, t, d * BEAT - 0.02, 120, -2.5, pan=-0.25, players=3, attack=0.015,
                     release=0.25, legato=True)
                ev('theme', t, 1.0, dur=d * BEAT, note=nm)
            brass_theme(bar, theme_E[bar], B['hn_sus'], -3.0, -1, 3, 0.1, layer_low=True)
        # ---- 低音铜管：根音持续 + 8 分音符跟随重音
        rl = nearest(ch['root'], 38)
        play(B['tu_sus'], 'brassL', rl, t0, BAR - 0.05, 110, -6, attack=0.02, release=0.3)
        for s in (0, 6, 12):
            play(B['tb_stac'], 'brassL', rl + 12, t0 + s * S16, 0.3, 115, -7, pan=0.2, players=2)
        # ---- 弦乐：低音 8 分音符、高音 16 分音符固定音型
        acc8 = [124, 80, 90, 120, 80, 92, 118, 96]
        for e in range(8):
            p = rl + 12 + (12 if e in (3, 6) else 0)
            play(B['vc_spic'], 'strS', p, t0 + e * 0.25, 0.2, acc8[e], -2.5, pan=0.3, players=2, release=0.15)
            play(B['cb_spic'], 'low', rl, t0 + e * 0.25, 0.2, acc8[e], -4, pan=0.15, release=0.18)
        tones = sorted(nearest(x, 69 if not E else 74) for x in ch['tones'])
        pat16 = [0, 1, 2, 1, 0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1]
        acc16 = [122, 70, 84, 70, 112, 70, 86, 72, 118, 74, 88, 72, 110, 76, 90, 80]
        for s in range(16):
            p = tones[pat16[s]] + (12 if (E and s in (4, 12)) else 0)
            play(B['vln_spic'], 'strS', p, t0 + s * S16, 0.11, acc16[s], -5.5, pan=-0.35, players=2, release=0.1,
                 spread=0.006)
            play(B['vla_spic'], 'strS', tones[pat16[(s + 2) % 16]] - 12, t0 + s * S16, 0.11, acc16[s], -8, pan=-0.05,
                 players=1, release=0.1)
        # ---- 升华段：小提琴高音长音 + 钟琴“群星”
        if E:
            top = nearest(ch['tones'][2], 81)
            play(B['vln_sus'], 'strL', top, t0, BAR, 100, -8, pan=-0.45, players=2, attack=0.2, release=0.5)
            play(B['vla_sus'], 'strL', nearest(ch['tones'][1], 69), t0, BAR, 90, -10, pan=0.0, players=2, attack=0.2,
                 release=0.5)
            if bar >= 26:
                gl = [nearest(x, 86) for x in ch['tones']] + [nearest(ch['tones'][0], 98)]
                gl.sort()
                for e in range(8):
                    p = gl[[0, 2, 1, 3, 2, 1, 3, 2][e]]
                    tt = t0 + e * 0.25 + (0.125 if e % 2 else 0.0) * 0
                    play(B['glock'], 'glock', p, tt, 0.6, 90 + 20 * (e % 2 == 0), -6, pan=rng.uniform(-0.6, 0.6), release=1.4)
                    ev('star', tt, 1.0 if e % 2 == 0 else 0.6, pitch=p)
        else:
            # 爆发段：长音弦乐（中提琴 + 大提琴）铺底
            for k, x in enumerate(ch['tones']):
                play(B['vc_sus'], 'strL', nearest(x, 52), t0, BAR, 100, -11, pan=0.35, attack=0.1, release=0.4)

        # ---- 打击乐（16 步）
        taiko_steps = {0: 8, 6: 6, 8: 7, 11: 6, 14: 5}
        for s, lv in taiko_steps.items():
            place('drums', B['taiko'].render(lv), human(t0 + s * S16, 0.002), gain=db(-1 if s in (0, 8) else -4))
            ev('hit', t0 + s * S16, 1.0 if s == 0 else (0.8 if s == 8 else 0.55), inst='taiko')
        place('drums', B['bd'].render(8 if bar % 4 == 1 else 7), human(t0, 0.002), gain=db(-3))
        if E:
            place('drums', B['bd'].render(6), human(t0 + 8 * S16, 0.002), gain=db(-6))
        for s in (4, 12):
            place('drums', B['snare'].render(7), human(t0 + s * S16, 0.003), gain=db(-6), pan=-0.08)
            place('drums', B['snare1'].render(6), human(t0 + s * S16, 0.003), gain=db(-11), pan=0.1)
            ev('snare', t0 + s * S16, 0.8)
        place('drums', B['snare'].render(3), human(t0 + 15 * S16, 0.003), gain=db(-15))
        place('timp', B['timp'].render(nearest(ch['root'], 43), 115)[0], human(t0, 0.002), gain=db(-3))
        place('timp', B['timp'].render(nearest(ch['tones'][2], 45), 100)[0], human(t0 + 8 * S16, 0.002), gain=db(-6))
        ev('timp', t0, 0.9)
        if bar % 2 == 0:
            for s in (12, 13, 14, 15):
                place('drums', (B['tomH'] if s % 2 else B['tomL']).render(7), human(t0 + s * S16, 0.002),
                      gain=db(-6 + (s - 12) * 0.8), pan=0.25 if s % 2 else -0.25)
                ev('tom', t0 + s * S16, 0.6 + 0.1 * (s - 12))
        if bar in (17, 21, 25, 29):
            place('cym', B['crash'].render(8), t0, gain=db(-5), pan=-0.35)
            place('cym', B['crash'].render(7), t0 + 0.01, gain=db(-8), pan=0.35)
            ev('crash', t0, 1.0)

    # 爆发起点（32 s）：锣 + 大鼓 + 吊镲
    place('cym', B['gong'].render(8), T(17, 0), gain=db(-4), pan=0.2)
    place('cym', sus_hit, T(17, 0), gain=db(-8), pan=-0.2)
    place('drums', B['taiko_m'].render(8), T(17, 0), gain=db(0))
    ev('drop', T(17, 0), 1.0)
    # 47–48 s：竖琴上行刮奏 + 吊镲渐强，送入升华段
    gl_notes = [n(x) for x in ('D4', 'F4', 'A4', 'Bb4', 'D5', 'F5', 'A5', 'Bb5', 'D6', 'F6')]
    for k, p in enumerate(gl_notes):
        play(B['harp'], 'harp', p, T(24, 2.5) + k * 0.1, 1.2, 100, -6, pan=-0.3 + 0.06 * k, release=1.2)
    riser(T(25, 0), 1.6, cym_cresc_short, -7, pan=-0.25)
    ev('lift', T(25, 0), 1.0)

    # ============ 31–32：四记重击（60 / 61 / 62 / 63 s）
    hits = [(T(31, 0), 'Gm'), (T(31, 2), 'Bb'), (T(32, 0), 'C'), (T(32, 2), 'A')]
    for k, (t, c) in enumerate(hits):
        ch = CH[c]
        for x in ch['tones']:
            play(B['hn_sus'], 'brass', nearest(x, 64), t, 0.85, 125, -2, players=3, release=0.35)
            play(B['tb_sus'], 'brassL', nearest(x, 50), t, 0.85, 125, -4, players=2, release=0.35)
            play(B['tp_sus'], 'brass', nearest(x, 74 + 2 * k), t, 0.8, 125, -5, players=2, release=0.35)
            play(B['vln_spic'], 'strS', nearest(x, 79), t, 0.2, 127, -6, players=2)
            play(B['vc_spic'], 'strS', nearest(x, 50), t, 0.2, 127, -4, players=2)
        play(B['tu_sus'], 'brassL', nearest(ch['root'], 34), t, 0.9, 125, -4, release=0.35)
        play(B['cb_spic'], 'low', nearest(ch['root'], 38), t, 0.3, 127, -3)
        place('drums', B['taiko'].render(8), t, gain=db(0))
        place('drums', B['taiko_m'].render(8), t + 0.004, gain=db(-3))
        place('drums', B['bd'].render(8), t, gain=db(-2))
        place('timp', B['timp'].render(nearest(ch['root'], 45), 127)[0], t, gain=db(-2))
        place('cym', B['crash'].render(8 if k % 2 == 0 else 7), t, gain=db(-7), pan=(-0.3 if k % 2 else 0.3))
        ev('big', t, 1.0, idx=k)
        # 重击之间的弦乐 16 分音符“喘息”
        tones = sorted(nearest(x, 74) for x in ch['tones'])
        for s in range(4, 8):
            play(B['vln_spic'], 'strS', tones[s % 3], t + s * S16, 0.1, 80 + 8 * (s - 4), -9, pan=-0.3, players=2)
            play(B['vc_spic'], 'strS', nearest(ch['root'], 50), t + s * S16, 0.1, 80 + 8 * (s - 4), -8, pan=0.3)
    riser(T(33, 0), 2.0, snare_roll, -6, pan=0.1, busname='drums')
    riser(T(33, 0), 2.0, cym_cresc_med, -6, pan=-0.2)
    play(B['timp_roll'], 'timp', 'A2', T(32, 2), 1.0, 120, -6, attack=0.6, release=0.02)

    # ============ 33：终章（64 s）—— D 大调全奏
    tf = T(33, 0)
    hold = 4.2
    for p in ('D4', 'F#4', 'A4', 'D5'):
        play(B['hn_sus'], 'brass', p, tf, hold, 125, -2.5, players=3, attack=0.01, release=2.2)
    for p in ('A4', 'D5', 'F#5', 'A5'):
        play(B['tp_sus'], 'brass', p, tf, hold - 0.4, 120, -5, players=2, attack=0.01, release=2.0)
    for p in ('D3', 'A3', 'F#3'):
        play(B['tb_sus'], 'brassL', p, tf, hold, 125, -4, players=2, attack=0.01, release=2.2)
    play(B['tu_sus'], 'brassL', 'D2', tf, hold, 125, -3, attack=0.01, release=2.4)
    for p in ('D5', 'F#5', 'A5', 'D6'):
        play(B['vln_sus'], 'strL', p, tf, hold + 1.0, 120, -6, pan=-0.4, players=2, attack=0.02, release=2.5)
    for p in ('F#4', 'A4'):
        play(B['vla_sus'], 'strL', p, tf, hold + 1.0, 115, -7, players=2, attack=0.02, release=2.5)
    for p in ('D3', 'A3'):
        play(B['vc_sus'], 'strL', p, tf, hold + 1.0, 115, -5, pan=0.35, players=2, attack=0.02, release=2.5)
    play(B['cb_sus'], 'low', 'D2', tf, hold + 1.0, 110, -4, attack=0.02, release=2.6)
    place('drums', B['taiko'].render(8), tf, gain=db(0))
    place('drums', B['taiko_m'].render(8), tf + 0.003, gain=db(-2))
    place('drums', B['bd'].render(8), tf, gain=db(-1))
    place('timp', B['timp'].render(n('D2'), 127)[0], tf, gain=db(-1))
    play(B['timp_roll'], 'timp', 'D2', tf + 0.05, 3.0, 110, -10, attack=0.05, release=2.0)
    place('cym', B['gong'].render(8), tf, gain=db(-3), pan=0.15)
    place('cym', B['crash'].render(8), tf, gain=db(-4), pan=-0.35)
    place('cym', B['crash'].render(8), tf + 0.012, gain=db(-6), pan=0.35)
    ev('final', tf, 1.0)
    ev('crash', tf, 1.0)
    # 竖琴 D 大调琶音 + 钢琴尾声（回到开头的那个音）
    for k, p in enumerate(['D4', 'F#4', 'A4', 'D5', 'F#5', 'A5', 'D6']):
        play(B['harp'], 'harp', p, tf + 0.05 + k * 0.07, 2.0, 110, -5, pan=-0.4 + 0.12 * k, release=2.5)
    for nm, t, v in (('D5', T(35, 1.0), 58), ('A5', T(35, 2.0), 52), ('D6', T(36, 0.0), 48)):
        play(B['piano'], 'piano', nm, t, 2.5, v, -9, pan=0.08, release=3.5)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, 2.5, v - 12, -19, release=3.5)
        ev('piano', t, 0.8, note=nm)
    play(B['vln_sus'], 'strL', 'A5', T(35, 0), 3.5, 45, -16, pan=-0.3, attack=1.2, release=2.5)
    play(B['vc_sus'], 'strL', 'D3', T(35, 0), 3.5, 45, -14, pan=0.3, attack=1.2, release=2.5)


# ---------------------------------------------------------------- reverb & master
def make_ir(rt60=2.4, pre=0.018, seed=1, length=3.2, hf_rt=None):
    r = np.random.default_rng(seed)
    N = int(length * SR)
    t = np.arange(N) / SR
    out = np.zeros((N, 2), dtype=np.float32)
    bands = [(None, 400, rt60 * 1.15), (400, 2500, rt60), (2500, None, hf_rt or rt60 * 0.55)]
    for lo, hi, rt in bands:
        for c in range(2):
            x = r.standard_normal(N)
            if lo and hi:
                sos = butter(2, [lo, hi], btype='band', fs=SR, output='sos')
            elif lo:
                sos = butter(2, lo, btype='high', fs=SR, output='sos')
            else:
                sos = butter(2, hi, btype='low', fs=SR, output='sos')
            x = sosfilt(sos, x)
            out[:, c] += (x * np.exp(-6.91 * t / rt)).astype(np.float32)
    # 早期反射
    for k in range(14):
        d = int(r.uniform(0.006, 0.075) * SR)
        g = r.uniform(0.2, 0.6) * (1 - k / 16)
        out[d, r.integers(0, 2)] += g * 8
    p = int(pre * SR)
    out = np.concatenate([np.zeros((p, 2), np.float32), out])
    fl = int(0.004 * SR)
    out[:fl] *= np.linspace(0, 1, fl)[:, None]
    out /= np.sqrt((out ** 2).sum(axis=0, keepdims=True)) + 1e-9
    return out


def convolve_st(x, ir):
    y = np.zeros((len(x) + len(ir) - 1, 2), dtype=np.float32)
    for c in range(2):
        y[:, c] = fftconvolve(x[:, c], ir[:, c], mode='full').astype(np.float32)
    return y[:len(x)]


def env_follow(x_abs, attack, release, rate):
    """控制速率包络（x_abs 已降采样到 rate）。"""
    a = math.exp(-1.0 / (attack * rate))
    r = math.exp(-1.0 / (release * rate))
    out = np.zeros_like(x_abs)
    e = 0.0
    for i, v in enumerate(x_abs):
        c = a if v > e else r
        e = c * e + (1 - c) * v
        out[i] = e
    return out


def compressor(x, thr_db=-18, ratio=2.5, attack=0.025, release=0.22, makeup_db=0.0, knee=6.0):
    hop = SR // 1000
    mono = np.sqrt((x ** 2).mean(axis=1))
    nblk = len(mono) // hop
    blk = np.sqrt((mono[:nblk * hop].reshape(nblk, hop) ** 2).mean(axis=1) + 1e-12)
    lev = env_follow(blk, attack, release, 1000.0)
    ldb = 20 * np.log10(lev + 1e-9)
    over = ldb - thr_db
    gr = np.where(over <= -knee / 2, 0.0,
                  np.where(over >= knee / 2, over * (1 - 1 / ratio),
                           (1 - 1 / ratio) * (over + knee / 2) ** 2 / (2 * knee)))
    g = 10 ** ((-gr + makeup_db) / 20)
    gi = np.interp(np.arange(len(x)), np.arange(nblk) * hop + hop / 2, g).astype(np.float32)
    return x * gi[:, None]


def limiter(x, ceiling_db=-1.0, look=0.004, release=0.08):
    ceil = db(ceiling_db)
    pk = np.abs(x).max(axis=1)
    la = int(look * SR)
    pkm = maximum_filter1d(pk, size=2 * la + 1)
    g = np.minimum(1.0, ceil / (pkm + 1e-9))
    hop = SR // 2000
    nb = len(g) // hop
    gb = g[:nb * hop].reshape(nb, hop).min(axis=1)
    rel = math.exp(-1.0 / (release * 2000))
    out = np.zeros_like(gb)
    e = 1.0
    for i, v in enumerate(gb):
        e = v if v < e else rel * e + (1 - rel) * v
        out[i] = e
    out = minimum_filter1d(out, size=5)
    gi = np.interp(np.arange(len(x)), np.arange(nb) * hop + hop / 2, out).astype(np.float32)
    y = x * gi[:, None]
    return np.clip(y, -ceil, ceil)


def shelf(x, f, gain_db, kind='low'):
    """简单搁架：与滤波后的成分做线性混合。"""
    sos = butter(2, f, btype='low' if kind == 'low' else 'high', fs=SR, output='sos')
    y = sosfiltfilt(sos, x, axis=0).astype(np.float32)
    return x + y * (db(gain_db) - 1)


TARGET_LUFS = -13.0


def integrated_lufs(x):
    """ITU-R BS.1770 积分响度（K 加权 + 400 ms 块 + 绝对/相对门限）。"""
    from scipy.signal import lfilter
    # K 加权两级滤波（48 kHz 系数）
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]
    a1 = [1.0, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]
    a2 = [1.0, -1.99004745483398, 0.99007225036621]
    y = lfilter(b2, a2, lfilter(b1, a1, x, axis=0), axis=0)
    blk, hop = int(0.4 * SR), int(0.1 * SR)
    ms = []
    for st in range(0, len(y) - blk, hop):
        ms.append((y[st:st + blk] ** 2).mean(axis=0).sum())
    ms = np.array(ms)
    lk = -0.691 + 10 * np.log10(ms + 1e-12)
    g = ms[lk > -70]
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g2 = ms[(lk > -70) & (lk > rel)]
    return -0.691 + 10 * np.log10(g2.mean())


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    V, S, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
    EVJ = sys.argv[4] if len(sys.argv) > 4 else os.path.join(OUT, 'events.json')
    os.makedirs(OUT, exist_ok=True)
    B = load_banks(V, S)
    for k, b in B.items():
        cnt = len(b.regions) if hasattr(b, 'regions') else len(b.entries)
        print(f'  bank {k:10s} {cnt}')
    write_score(B, V)

    # ---- 分轨增益（dB）与混响发送
    mix = {
        'strS': (2.5, 0.22), 'strL': (-1.0, 0.42), 'low': (-0.5, 0.18), 'brass': (-4.5, 0.30), 'brassL': (3.0, 0.24),
        'drums': (6.5, 0.20), 'timp': (5.0, 0.26), 'cym': (-0.5, 0.30), 'piano': (1.0, 0.55), 'glock': (9.0, 0.45),
        'harp': (2.5, 0.45), 'fx': (1.0, 0.35),
    }
    hp = butter(2, 28, btype='high', fs=SR, output='sos')
    dry = np.zeros((TOTAL, 2), np.float32)
    send = np.zeros((TOTAL, 2), np.float32)
    stems = {}
    for name, x in buses.items():
        g, s = mix.get(name, (0.0, 0.3))
        x = sosfilt(hp, x, axis=0).astype(np.float32) * db(g)
        stems[name] = x
        dry += x
        send += x * s
    ir = make_ir(rt60=2.3, seed=7)
    wet = convolve_st(send, ir) * 0.9
    m = dry + wet
    # ---- 母带：低频略加厚、高频略提亮 → 胶水压缩 → 限幅
    m = shelf(m, 110, 1.5, 'low')
    m = shelf(m, 7000, 1.0, 'high')
    pk = np.abs(m).max()
    m = m / (pk + 1e-9) * db(-6)
    m = compressor(m, thr_db=-20, ratio=2.2, attack=0.03, release=0.25, makeup_db=3.0)
    # 找到让整体响度 ≈ TARGET_LUFS 的限幅器推子（真峰值上限 -1.2 dBFS）
    lo_d, hi_d = 0.0, 16.0
    for _ in range(9):
        mid = (lo_d + hi_d) / 2
        lu = integrated_lufs(limiter(m * db(mid), ceiling_db=-1.2))
        if lu < TARGET_LUFS:
            lo_d = mid
        else:
            hi_d = mid
    drive = (lo_d + hi_d) / 2
    m = limiter(m * db(drive), ceiling_db=-1.2)
    print(f'limiter drive {drive:.2f} dB  ->  {integrated_lufs(m):.2f} LUFS')
    # 结尾淡出（71–72 s）
    fo = int(1.0 * SR)
    m[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
    sf.write(os.path.join(OUT, 'bgm.wav'), m, SR, subtype='PCM_24')
    sd = os.path.join(OUT, 'stems')
    os.makedirs(sd, exist_ok=True)
    for name, x in stems.items():
        sf.write(os.path.join(sd, f'{name}.wav'), x * 0.5, SR, subtype='PCM_16')

    # ---- 画面卡点用：每 1/60 s 的整体 / 低频响度包络
    fps = 60
    hop = SR // fps
    nfr = TOTAL // hop
    mono = m.mean(axis=1)
    rms = np.sqrt((mono[:nfr * hop].reshape(nfr, hop) ** 2).mean(axis=1))
    lp = butter(4, 150, btype='low', fs=SR, output='sos')
    lo = sosfilt(lp, mono)
    rms_lo = np.sqrt((lo[:nfr * hop].reshape(nfr, hop) ** 2).mean(axis=1))
    norm = lambda a: (a / (np.percentile(a, 99.5) + 1e-9)).clip(0, 1.5)
    EVENTS.sort(key=lambda e: e['t'])
    data = dict(bpm=BPM, duration=DURATION, fps=fps, env=[round(float(v), 3) for v in norm(rms)],
                env_lo=[round(float(v), 3) for v in norm(rms_lo)], events=EVENTS)
    os.makedirs(os.path.dirname(os.path.abspath(EVJ)), exist_ok=True)
    with open(EVJ, 'w') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('peak', float(np.abs(m).max()), 'events', len(EVENTS), '->', EVJ)


if __name__ == '__main__':
    main()
