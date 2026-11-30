#!/usr/bin/env python3
"""
orchestra.py —— 用真实乐器录音“按乐谱编排”配乐的通用库（epic-particle-film 技能附带）

声源：VS Chamber Orchestra 2: Community Edition（Versilian Studios，CC0 1.0 公有领域，真实乐手录音）
      https://github.com/sgossner/VSCO-2-CE ；音高 / 力度层 / 音量读该库 SFZ 分支里作者提供的 .sfz 文件。
做法：把真实录音的单音放到时间轴上（±几个半音内重采样移调，采样器标准做法），同一声部叠 2–3 个
      不同录音错开几毫秒做齐奏厚度；混音只用常规处理（卷积混响、胶水压缩、限幅），没有振荡器合成音色。

用法（在每部片子自己的配乐脚本里）：
    import orchestra as O
    O.init(duration=72.0, bpm=120.0, seed=20261128)
    B = O.load_banks(V, S)            # V = VSCO-2-CE 目录，S = SFZ 目录
    O.play(B['hn_sus'], 'brass', 'D4', O.T(17, 0), 1.0, 118, -1.0, players=3)
    O.ev('hit', O.T(17, 0), 1.0)      # 画面卡点事件
    O.finish(out_dir, events_json, mix=O.DEFAULT_MIX, target_lufs=-13.0)

完整范例：assets/film-template/score_blueflame.py（《蓝焰》的配乐，72 秒）。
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
BEAT = 60.0 / BPM
BAR = 4 * BEAT
S16 = BEAT / 4
DURATION = 72.0
TOTAL = int(DURATION * SR)
rng = random.Random(1)
np_rng = np.random.default_rng(1)
EVENTS = []          # 画面卡点事件
buses = {}


def init(duration=72.0, bpm=120.0, seed=1, sr=48000, beats_per_bar=4):
    """开始一首新曲子：设定时长、速度，清空总线与事件表。"""
    global SR, BPM, BEAT, BAR, S16, DURATION, TOTAL, rng, np_rng, EVENTS, buses
    SR = sr
    BPM = float(bpm)
    BEAT = 60.0 / BPM
    BAR = beats_per_bar * BEAT
    S16 = BEAT / 4
    DURATION = float(duration)
    TOTAL = int(DURATION * SR)
    rng = random.Random(seed)
    np_rng = np.random.default_rng(seed)
    EVENTS = []
    buses = {}
    _file_cache.clear()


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


# ---------------------------------------------------------------- 常用和弦（三和弦音名）
CH = {
    'Dm': dict(root='D', tones=['D', 'F', 'A']), 'Bb': dict(root='Bb', tones=['Bb', 'D', 'F']),
    'F': dict(root='F', tones=['F', 'A', 'C']), 'C': dict(root='C', tones=['C', 'E', 'G']),
    'Gm': dict(root='G', tones=['G', 'Bb', 'D']), 'A': dict(root='A', tones=['A', 'C#', 'E']),
    'D': dict(root='D', tones=['D', 'F#', 'A']), 'Am': dict(root='A', tones=['A', 'C', 'E']),
    'Em': dict(root='E', tones=['E', 'G', 'B']), 'G': dict(root='G', tones=['G', 'B', 'D']),
    'E': dict(root='E', tones=['E', 'G#', 'B']), 'Cm': dict(root='C', tones=['C', 'Eb', 'G']),
    'Ab': dict(root='Ab', tones=['Ab', 'C', 'Eb']), 'Eb': dict(root='Eb', tones=['Eb', 'G', 'Bb']),
}


def riser(t_end, length, x, gain_db, pan=0.0, busname='fx'):
    """把渐强类采样（吊镲渐强、军鼓滚奏、反向镲）的最响处对齐到 t_end（通常是下一段的第一拍）。"""
    env = np.abs(x).mean(axis=1)
    k = int(0.02 * SR)
    sm = np.convolve(env, np.ones(k) / k, mode='same')
    peak = int(np.argmax(sm))
    st = max(0, peak - int(length * SR))
    seg = x[st:peak + int(0.05 * SR)].copy()
    fl = min(len(seg), int(0.25 * SR))
    seg[:fl] *= np.linspace(0, 1, fl)[:, None] ** 2
    place(busname, seg, t_end - (peak - st) / SR, gain=db(gain_db), pan=pan)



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




# 各总线的（增益 dB，混响发送比例）。《蓝焰》用的配比：鼓组与低音铜管偏重，主题铜管略收，钟琴提亮
DEFAULT_MIX = {
    'strS': (2.5, 0.22), 'strL': (-1.0, 0.42), 'low': (-0.5, 0.18), 'brass': (-4.5, 0.30), 'brassL': (3.0, 0.24),
    'drums': (6.5, 0.20), 'timp': (5.0, 0.26), 'cym': (-0.5, 0.30), 'piano': (1.0, 0.55), 'glock': (9.0, 0.45),
    'harp': (2.5, 0.45), 'fx': (1.0, 0.35),
}


def finish(out_dir, events_json=None, mix=None, target_lufs=-13.0, ceiling_db=-1.2, fade_out=1.0, rt60=2.3, fps=60):
    """混音 + 母带 + 导出：bgm.wav（48 kHz/24 bit）、stems/ 分轨、events.json（卡点事件 + 每帧响度包络）。"""
    mix = mix or DEFAULT_MIX
    os.makedirs(out_dir, exist_ok=True)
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
    wet = convolve_st(send, make_ir(rt60=rt60, seed=7)) * 0.9
    m = dry + wet
    m = shelf(m, 110, 1.5, 'low')
    m = shelf(m, 7000, 1.0, 'high')
    m = m / (np.abs(m).max() + 1e-9) * db(-6)
    m = compressor(m, thr_db=-20, ratio=2.2, attack=0.03, release=0.25, makeup_db=3.0)
    lo_d, hi_d = 0.0, 16.0
    for _ in range(9):
        mid = (lo_d + hi_d) / 2
        if integrated_lufs(limiter(m * db(mid), ceiling_db=ceiling_db)) < target_lufs:
            lo_d = mid
        else:
            hi_d = mid
    drive = (lo_d + hi_d) / 2
    m = limiter(m * db(drive), ceiling_db=ceiling_db)
    print(f'limiter drive {drive:.2f} dB  ->  {integrated_lufs(m):.2f} LUFS')
    if fade_out > 0:
        fo = int(fade_out * SR)
        m[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
    sf.write(os.path.join(out_dir, 'bgm.wav'), m, SR, subtype='PCM_24')
    sd = os.path.join(out_dir, 'stems')
    os.makedirs(sd, exist_ok=True)
    for name, x in stems.items():
        sf.write(os.path.join(sd, f'{name}.wav'), x * 0.5, SR, subtype='PCM_16')
    hop = SR // fps
    nfr = TOTAL // hop
    mono = m.mean(axis=1)
    rms = np.sqrt((mono[:nfr * hop].reshape(nfr, hop) ** 2).mean(axis=1))
    lo = sosfilt(butter(4, 150, btype='low', fs=SR, output='sos'), mono)
    rms_lo = np.sqrt((lo[:nfr * hop].reshape(nfr, hop) ** 2).mean(axis=1))
    norm = lambda a: (a / (np.percentile(a, 99.5) + 1e-9)).clip(0, 1.5)
    EVENTS.sort(key=lambda e: e['t'])
    data = dict(bpm=BPM, duration=DURATION, fps=fps, env=[round(float(v), 3) for v in norm(rms)],
                env_lo=[round(float(v), 3) for v in norm(rms_lo)], events=EVENTS)
    events_json = events_json or os.path.join(out_dir, 'events.json')
    os.makedirs(os.path.dirname(os.path.abspath(events_json)), exist_ok=True)
    with open(events_json, 'w') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('peak', float(np.abs(m).max()), 'events', len(EVENTS), '->', events_json)
    return m
