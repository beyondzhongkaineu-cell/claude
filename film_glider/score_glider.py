#!/usr/bin/env python3
"""
《滑翔机 GLIDER》配乐 —— 极简主义“过程音乐”（全部为 VSCO 2 CE 真实乐器录音编排，无合成音色）

D 大调 / B 小调调式，120 BPM，80 秒。思路借鉴 Steve Reich 一类的过程音乐：
  · 钢琴 8 分音符脉冲贯穿全片，单簧管、大提琴、低音提琴按“一口气”的长度起伏；
  · 马林巴的音符由生命游戏本身生成：每一代新出生的细胞数量决定音的多少与力度，出生位置决定音高；
  · 滑翔机每走一步（一代）响一个音，四步一个循环（周期 4），每个循环升一级；
  · 滑翔机枪周期 30 代，在 16 分音符速度下它的马林巴图案每 3.75 秒重复一次，与 4/4 小节自然错位；
  · 每送出一架滑翔机：定音鼓 + 低音拨弦 + 钟琴。

用法：PYTHONPATH=<epic-particle-film/scripts> python3 score_glider.py <VSCO 目录> <SFZ 目录> <输出目录> <life_events.json>
"""
import os
import sys
import json
import glob
import numpy as np

import orchestra as O
from orchestra import n, db, ev, place, play, human, nearest, fx, CH

O.init(duration=80.0, bpm=120.0, seed=20261207)
SR, BEAT, BAR, S16 = O.SR, O.BEAT, O.BAR, O.S16
E8 = BEAT / 2

CH.update({
    'Bm7': dict(root='B', tones=['B', 'D', 'F#', 'A']), 'Gmaj7': dict(root='G', tones=['G', 'B', 'D', 'F#']),
    'Dadd9': dict(root='D', tones=['D', 'F#', 'A', 'E']), 'A/C#': dict(root='C#', tones=['C#', 'E', 'A', 'B']),
    'Asus': dict(root='A', tones=['A', 'D', 'E', 'B']), 'Em9': dict(root='E', tones=['E', 'G', 'B', 'F#']),
})

# 和声时间表：[(起, 止, 和弦)]
HARM = [
    (0, 8, 'Bm7'), (8, 16, 'Gmaj7'),
    (16, 20, 'Bm7'), (20, 24, 'Gmaj7'), (24, 25.5, 'Asus'), (25.5, 30, 'Gmaj7'),
    (30, 34, 'Dadd9'), (34, 38, 'Asus'), (38, 42, 'Bm7'), (42, 46, 'Gmaj7'), (46, 48, 'Em9'),
    (48, 52, 'Bm7'), (52, 56, 'Gmaj7'), (56, 60, 'Dadd9'), (60, 64, 'Asus'),
    (64, 66, 'Gmaj7'), (66, 68, 'Asus'), (68, 70, 'Bm7'), (70, 72, 'Dadd9'), (72, 74, 'Gmaj7'), (74, 76, 'Asus'),
    (76, 80, 'Dadd9'),
]


def chord_at(t):
    for a, b, c in HARM:
        if a <= t < b:
            return c
    return 'Dadd9'


def tones_in(chord, lo, hi):
    pcs = {O.NOTE_INDEX[x] for x in CH[chord]['tones']}
    return [m for m in range(lo, hi + 1) if m % 12 in pcs]


def extra(V, S, B):
    sf = lambda f: os.path.join(S, f)
    B['marimba'] = O.SfzBank('marimba', sf('Marimba.sfz'), V)
    B['xylo'] = O.SfzBank('xylo', sf('Xylophone.sfz'), V)
    B['cl_sus'] = O.SfzBank('cl_sus', sf('ClarinetSus.sfz'), V)
    B['fl_sus'] = O.SfzBank('fl_sus', sf('FluteSusNV.sfz'), V)
    B['cb_pizz'] = O.SfzBank('cb_pizz', sf('ContrabassPizz.sfz'), V)
    B['vc_pizz'] = O.SfzBank('vc_pizz', sf('CelloEnsPizz.sfz'), V)
    Wd = os.path.join(V, 'VSCO 1 Percussion/varWood')
    B['maraca'] = O.FileBank('maraca', [(1, p) for p in glob.glob(f'{Wd}/maraca[0-9].wav')])
    return B


# 每段钢琴脉冲的力度（dB），None = 不弹
def pulse_db(t):
    if t < 0.5:
        return None
    if 45.6 <= t < 48.0:
        return None
    if t < 16:
        return -21 + 4 * min(1, t / 8)
    if t < 30:
        return -16
    if t < 45.6:
        return -17
    if t < 64:
        return -17 + 4 * (t - 48) / 16
    if t < 76:
        return -12
    return -16 - 6 * (t - 76) / 4


def write_score(B, V, L):
    # ---------- 钢琴 8 分音符脉冲：上方三音 + 低音每拍
    t = 0.5
    i = 0
    while t < 79.6:
        g = pulse_db(t)
        if g is not None:
            ch = chord_at(t)
            top = tones_in(ch, 62, 74)[:3]
            acc = 0 if i % 2 == 0 else -3.5
            for k, p in enumerate(top):
                play(B['piano'], 'piano', p, human(t, 0.004) + 0.003 * k, E8 * 0.9, 62, g + acc - 1.5 * k, pan=0.08 - 0.08 * k, release=0.25)
            if i % 2 == 0:
                play(B['piano'], 'piano', nearest(CH[ch]['root'], 45), human(t, 0.004), BEAT, 58, g - 4, pan=0.0, release=0.3)
        t += E8
        i += 1

    # ---------- 单簧管 / 大提琴 / 低音提琴的“呼吸”起伏：每小节一口气
    for bar0 in np.arange(0.0, 80.0, BAR):
        if 45.6 <= bar0 < 48.0:
            continue
        ch = chord_at(bar0 + 0.01)
        lvl = 0 if bar0 < 16 else (2 if bar0 < 64 else 5)
        cl = tones_in(ch, 62, 76)
        if len(cl) >= 2:
            for k, p in enumerate([cl[1], cl[-2]]):
                play(B['cl_sus'], 'ww', p, bar0 + 0.1 + 0.2 * k, BAR * 0.95, 70 + 8 * lvl, -15 + lvl, pan=-0.3 + 0.6 * k, attack=0.9, release=0.9)
        if bar0 >= 8:
            play(B['vc_sus'], 'strL', nearest(CH[ch]['root'], 50), bar0 + 0.05, BAR * 0.95, 70 + 6 * lvl, -15 + lvl, pan=0.3, attack=0.8, release=0.9)
        if bar0 >= 16:
            play(B['cb_sus'], 'low', nearest(CH[ch]['root'], 38), bar0, BAR * 0.98, 70, -15 + lvl, attack=0.6, release=0.8)
        if bar0 >= 56:
            hl = tones_in(ch, 60, 72)
            for k, p in enumerate(hl[:3]):
                play(B['hn_sus'], 'brass', p, bar0 + 0.15, BAR * 0.9, 60 + 12 * (lvl > 2), -20 + 2 * lvl + (3 if bar0 >= 64 else 0), pan=-0.1 + 0.1 * k, attack=0.9, release=0.9)
        if bar0 >= 64 and bar0 < 76:
            for k, p in enumerate(tones_in(ch, 74, 86)[:3]):
                play(B['vln_sus'], 'strL', p, bar0 + 0.1, BAR * 0.95, 80, -15, pan=-0.45 + 0.15 * k, attack=0.6, release=0.8)

    # ---------- 规则演示
    play(B['marimba'], 'mallet', 'D4', 1.2, 0.6, 90, -6, release=0.8)   # 第一个方块落下
    for r in L['rules']:
        nbs = len(r['nbs'])
        for k in range(nbs):
            play(B['marimba'], 'mallet', tones_in(chord_at(r['t']), 64, 79)[k % 4], r['t'] + k * E8 * 0.5, 0.4, 80, -9, pan=-0.3 + 0.2 * k, release=0.6)
        ts = r['step']
        if r['fate'] == 'die':
            play(B['vc_pizz'], 'pizz', 'B2', ts, 0.5, 90, -8)
            play(B['marimba'], 'mallet', 'B3', ts, 0.6, 80, -9)
        elif r['fate'] == 'live':
            play(B['glock'], 'glock', 'F#6', ts, 1.0, 85, -6, release=1.2)
        else:
            play(B['glock'], 'glock', 'D6', ts, 1.2, 100, -4, release=1.4)
            for k, p in enumerate(['D5', 'F#5', 'A5', 'D6']):
                play(B['harp'], 'harp', p, ts + 0.05 * k, 1.0, 90, -8, release=1.2)
        ev('rule', ts, 1.0)

    # ---------- 16.0：按下开始——竖琴刮奏 + 马林巴由近及远
    for k, p in enumerate(tones_in('Bm7', 59, 86)):
        play(B['harp'], 'harp', p, 15.8 + k * 0.05, 1.0, 90, -9, pan=-0.4 + 0.06 * k, release=1.2)
    for k in range(8):
        pool16 = tones_in('Bm7', 60, 84)
        play(B['marimba'], 'mallet', pool16[(k * 3) % len(pool16)], 16.0 + k * S16, 0.3, 80 + 4 * k, -10, pan=0.4 - 0.1 * k)

    # ---------- 由模拟生成的马林巴：每一代的出生
    for tk in L['ticks']:
        t, sc, nb = tk['t'], tk['scene'], tk['births']
        if nb == 0:
            continue
        ch = chord_at(t)
        pool = tones_in(ch, 57, 88)
        if sc == 'glider':
            continue  # 滑翔机场景另有动机
        if sc == 'soup' and t >= 25.5:
            # 稳定后只有闪烁器在翻转：轻柔的两音交替
            p = pool[len(pool) // 2 + (int(round((t - 25.5) * 4)) % 2)]
            play(B['marimba'], 'mallet', p, t, 0.3, 60, -15, pan=0.2)
            continue
        scale = 4 if sc == 'fin' else 1
        k = 1 + (nb > 8 * scale) + (nb > 24 * scale)
        vel = int(min(118, 58 + nb * (2 if sc != 'fin' else 0.6)))
        gain = {'soup': -9, 'gun': -8, 'fin': -9, 'title': -12}.get(sc, -10)
        center = int(tk['bx'] * (len(pool) - 1))
        for j in range(k):
            idx = max(0, min(len(pool) - 1, center + (j - (k - 1) / 2) * 3 + int((tk['by'] - 0.5) * 4)))
            p = pool[int(idx)]
            play(B['marimba'], 'mallet', p, human(t, 0.004) + 0.008 * j, 0.35, vel - 6 * j, gain - 2 * j, pan=(tk['bx'] - 0.5) * 1.2, release=0.45)
        if nb > 30 * scale:
            play(B['xylo'], 'mallet', pool[min(len(pool) - 1, center + 4)], t, 0.3, 90, -16, pan=(tk['bx'] - 0.5))
        ev('birth', t, min(1.0, nb / (40 * scale)))
    # 混沌段的沙锤 8 分音符（Reich 的沙锤）
    for t in np.arange(17.0, 24.0, E8):
        place('perc', B['maraca'].render(1), human(t, 0.005), gain=db(-21 + (2 if int(t * 4) % 2 else 0)), pan=0.35)
    for t in np.arange(64.0, 76.0, E8):
        place('perc', B['maraca'].render(1), human(t, 0.005), gain=db(-19 + (2 if int(t * 4) % 2 else 0)), pan=0.35)
    # 24–25.5 快进：木琴上行 + 吊镲渐强
    run = tones_in('Asus', 62, 98)
    for k, p in enumerate(run[:12]):
        play(B['xylo'], 'mallet', p, 24.0 + k * 0.125, 0.3, 80 + 3 * k, -12 + 0.5 * k, pan=-0.3 + 0.05 * k, release=0.4)
    O.riser(25.5, 1.5, fx(V, 'Percussion/susCymb1-cresc-Short_v1.wav'), -16, pan=0.2)
    play(B['glock'], 'glock', 'B6', 25.5, 1.2, 90, -9, release=1.4)

    # ---------- 滑翔机动机：每代一个音，四步一循环，每循环升一级
    motif = [0, 2, 4, 1]          # 在音阶里的级数
    scale_d = [n(x) for x in ('D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6')]
    gl = L['glider']
    glider_ticks = [tk for tk in L['ticks'] if tk['scene'] == 'glider']
    for tk in glider_ticks:
        k = tk['gen']
        if k >= gl['contact']:
            break
        cyc = (k - 1) // 4
        deg = motif[(k - 1) % 4] + (cyc % 5)
        p = scale_d[min(len(scale_d) - 1, deg)]
        play(B['glock'], 'glock', p, tk['t'], 0.5, 85 + 10 * ((k - 1) % 4 == 0), -9, pan=-0.2, release=0.9)
        play(B['harp'], 'harp', p - 12, tk['t'] + 0.004, 0.5, 80, -12, pan=0.2, release=0.7)
        ev('glider', tk['t'], 1.0, phase=(k - 1) % 4)
    # 注入滑翔机（30.0）
    play(B['glock'], 'glock', 'D6', 30.0, 1.0, 100, -6, release=1.2)
    # 36–42 时空轨迹升起：长笛长音
    for p, t0, d in (('A5', 36.0, 2.0), ('B5', 38.0, 2.0), ('D6', 40.0, 2.4)):
        play(B['fl_sus'], 'ww', p, t0, d, 80, -12, pan=-0.2, attack=0.5, release=0.8)
    # 42.5 碰撞：马林巴乱序 + 定音鼓；45.5 消失 → 静默
    t_hit = 30.0 + gl['contact'] / 4
    t_gone = 30.0 + gl['die'] / 4
    for tk in glider_ticks:
        if tk['gen'] >= gl['contact'] and tk['gen'] <= gl['die'] and tk['births']:
            pool = tones_in('Gmaj7', 52, 80)
            for j in range(min(3, tk['births'])):
                play(B['marimba'], 'mallet', pool[(tk['gen'] * 5 + j * 7) % len(pool)], tk['t'] + 0.01 * j, 0.3, 95, -9 - 2 * j, pan=(j - 1) * 0.4)
    play(B['timp_roll'], 'timp', 'B1', t_hit, t_gone - t_hit, 90, -13, attack=0.3, release=0.4)
    place('cym', fx(V, 'Percussion/susCymb1-hit_pp_rr1.wav'), t_hit, gain=db(-15))
    play(B['piano'], 'piano', 'E3', t_gone, 2.0, 50, -12, release=2.0)
    play(B['glock'], 'glock', 'B5', 46.6, 1.2, 60, -14, release=1.5)
    ev('crash', t_hit, 1.0)

    # ---------- 48：滑翔机枪出现；每送出一架滑翔机 = 定音鼓 + 低音拨弦 + 钟琴
    for k, p in enumerate(['B3', 'D4', 'F#4', 'A4']):
        play(B['marimba'], 'mallet', p, 48.0 + k * 0.03, 0.6, 105, -7, release=0.8)
    for t in L['gunEmit'] + L['finEmit']:
        ch = chord_at(t)
        r = nearest(CH[ch]['root'], 40)
        play(B['timp'], 'timp', r, t, 1.2, 105 if t >= 64 else 95, -6 if t >= 64 else -9)
        play(B['cb_pizz'], 'pizz', r - 12 if r > 40 else r, t, 0.6, 110, -5)
        play(B['glock'], 'glock', tones_in(ch, 84, 96)[0], t, 1.0, 100, -7, release=1.4)
        if t >= 64:
            for k, p in enumerate(tones_in(ch, 62, 88)[:6]):
                play(B['harp'], 'harp', p, t + 0.04 * k, 1.0, 95, -9, pan=-0.4 + 0.16 * k, release=1.2)
        ev('emit', t, 1.0)
    O.riser(64.0, 3.0, fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav'), -13, pan=-0.2)
    place('cym', fx(V, 'Percussion/susCymb1-hit_mp_rr1.wav'), 64.0, gain=db(-12))
    play(B['timp'], 'timp', 'G2', 64.0, 1.5, 100, -8)

    # ---------- 76：片尾——D 大调和弦与最后的滑翔机
    for k, p in enumerate(['D3', 'A3', 'F#4', 'E5', 'A5']):
        bank = B['vc_sus'] if n(p) < 55 else (B['vla_sus'] if n(p) < 70 else B['vln_sus'])
        play(bank, 'strL', p, 76.0 + 0.05 * k, 3.4, 70, -18, pan=-0.3 + 0.15 * k, attack=0.4, release=1.5)
    for k, p in enumerate(['D4', 'F#4', 'A4']):
        play(B['cl_sus'], 'ww', p, 76.1 + 0.1 * k, 3.0, 65, -19, attack=0.6, release=1.2)
    for tk in [x for x in L['ticks'] if x['scene'] == 'title']:
        k = tk['gen']
        p = scale_d[motif[(k - 1) % 4] + 2]
        play(B['glock'], 'glock', p, tk['t'], 0.5, 70, -13, pan=0.1, release=0.9)
    play(B['piano'], 'piano', 'D5', 79.0, 1.0, 55, -10, release=1.0)


MIX = {
    'piano': (0.0, 0.30), 'ww': (0.0, 0.32), 'strL': (0.0, 0.38), 'low': (-1.0, 0.2), 'brass': (-1.0, 0.32),
    'mallet': (5.0, 0.26), 'glock': (10.0, 0.36), 'harp': (0.0, 0.36), 'pizz': (0.0, 0.2), 'timp': (0.0, 0.25),
    'cym': (-2.0, 0.3), 'perc': (0.0, 0.18), 'fx': (0.0, 0.3),
}

if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    V, S, OUT, EVJ = sys.argv[1:5]
    L = json.load(open(EVJ))
    B = extra(V, S, O.load_banks(V, S))
    write_score(B, V, L)
    O.finish(OUT, os.path.join(OUT, 'events.json'), mix=MIX, target_lufs=-14.0, ceiling_db=-1.2, fade_out=0.5, rt60=2.2)
