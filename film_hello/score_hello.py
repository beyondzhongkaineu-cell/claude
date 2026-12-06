#!/usr/bin/env python3
"""
《初次见面》配乐 —— 俏皮温暖的室内乐（全部为 VSCO 2 CE 真实乐器录音编排，无合成音色）

G 大调，120 BPM，80 秒（40 小节，1 小节 = 2 秒）。
声部：拨弦组（小 / 中 / 大提琴、低音提琴）、马林巴、木琴、钟琴、竖琴、立式钢琴、单簧管（断奏 / 长音）、
     长笛、大管、弦乐长音、圆号、定音鼓；打击乐：木头敲击（= 打字声）、沙锤、铃鼓、木鱼式原木鼓、
     刮瓜（撕日历）、拍板（红线划掉）、振动器（“我没有生活”）、三角铁、吊镲。

和画面同一份时间表：cues.json（由 export_cues.mjs 从 src/script.js 导出）——
每打出一个字 = 一声木头敲击；每张问题卡落下 = 一个木琴旋律音；重音大字、鞠躬、撕日历、日出都各有对应的乐器动作。

用法：PYTHONPATH=<epic-particle-film/scripts> python3 score_hello.py <VSCO 目录> <SFZ 目录> <输出目录> <cues.json>
"""
import os
import sys
import json
import glob
import numpy as np

import orchestra as O
from orchestra import n, db, T, ev, place, play, human, nearest, fx, CH

O.init(duration=80.0, bpm=120.0, seed=20261206)
SR, BEAT, BAR, S16 = O.SR, O.BEAT, O.BAR, O.S16
E8 = BEAT / 2


def extra_banks(V, S, B):
    sf = lambda f: os.path.join(S, f)
    B['vln_pizz'] = O.SfzBank('vln_pizz', sf('ViolinEnsPizz.sfz'), V)
    B['vla_pizz'] = O.SfzBank('vla_pizz', sf('ViolaEnsPizz.sfz'), V)
    B['vc_pizz'] = O.SfzBank('vc_pizz', sf('CelloEnsPizz.sfz'), V)
    B['cb_pizz'] = O.SfzBank('cb_pizz', sf('ContrabassPizz.sfz'), V)
    B['marimba'] = O.SfzBank('marimba', sf('Marimba.sfz'), V)
    B['xylo'] = O.SfzBank('xylo', sf('Xylophone.sfz'), V)
    B['cl_stac'] = O.SfzBank('cl_stac', sf('ClarinetStac.sfz'), V)
    B['cl_sus'] = O.SfzBank('cl_sus', sf('ClarinetSus.sfz'), V)
    B['bsn_stac'] = O.SfzBank('bsn_stac', sf('BassoonStac.sfz'), V)
    B['fl_stac'] = O.SfzBank('fl_stac', sf('FluteStac.sfz'), V)
    B['fl_sus'] = O.SfzBank('fl_sus', sf('FluteSusNV.sfz'), V)
    W = os.path.join(V, 'VSCO 1 Percussion/varWood')
    lv = lambda name: 1 if 'pp' in name else (3 if ('_f' in name or 'loud' in name) else 2)
    B['click'] = O.FileBank('click', [(lv(os.path.basename(p)), p) for p in glob.glob(f'{W}/wood_click*.wav')])
    B['maraca'] = O.FileBank('maraca', [(1, p) for p in glob.glob(f'{W}/maraca[0-9].wav')])
    B['tamb'] = O.FileBank('tamb', [(1 if 'up' in p else 2, p) for p in glob.glob(f'{W}/tambourine_*[0-9].wav')])
    B['slap'] = O.FileBank('slap', [(1, p) for p in glob.glob(f'{W}/slapstick_quiet*.wav')] + [(2, p) for p in glob.glob(f'{W}/slapstick[0-9].wav')])
    B['log'] = O.FileBank('log', [(1, p) for p in glob.glob(os.path.join(V, 'Percussion/LogDrumLo_MedM_v1_*'))] + [(2, p) for p in glob.glob(os.path.join(V, 'Percussion/LogDrumLo_MedM_v2_*'))])
    B['tri'] = O.FileBank('tri', [(1, p) for p in glob.glob(os.path.join(V, 'Percussion/Triangle3-Hit_v1_*'))] + [(2, p) for p in glob.glob(os.path.join(V, 'Percussion/Triangle3-Hit_v2_*'))])
    return B


def chord_tones(name, around, k=3):
    return sorted(nearest(x, around) for x in CH[name]['tones'])[:k]


# 每小节和弦（小节号从 1 起）
CHORDS = {4: 'G', 6: 'G', 7: 'Em', 8: 'C', 9: 'D', 10: 'G', 11: 'G', 12: 'D', 13: 'Em', 14: 'C', 15: 'G', 16: 'D', 17: 'Em', 18: 'C',
          19: 'C', 20: 'D', 21: 'Em', 22: 'C', 23: 'D', 24: 'G', 25: 'Em', 26: 'C', 27: 'D', 28: 'Em', 29: 'C', 30: 'G', 31: 'D', 32: 'C',
          33: 'G', 34: 'C', 35: 'Em', 36: 'C', 37: 'D', 38: 'G'}

THEME_A = {  # (音, 起点 8 分, 时值 8 分)
    'G': [('D5', 0, 1), ('B4', 2, 1), ('D5', 3, 1), ('G5', 4, 1), ('F#5', 6, 1), ('E5', 7, 1)],
    'Em': [('D5', 0, 1), ('B4', 2, 1), ('G4', 3, 1), ('A4', 4, 1), ('B4', 5, 2)],
    'C': [('E5', 0, 1), ('C5', 2, 1), ('E5', 3, 1), ('G5', 4, 1), ('A5', 6, 1), ('G5', 7, 1)],
    'D': [('F#5', 0, 1), ('E5', 1, 1), ('D5', 2, 1), ('C5', 3, 1), ('B4', 4, 1), ('A4', 5, 2)],
    'Gend': [('G4', 0, 4)],
}
THEME_B = {  # (音, 起点拍, 拍数)
    21: [('G5', 0, 2), ('F#5', 2, 1), ('E5', 3, 1)], 22: [('E5', 0, 3), ('G5', 3, 1)], 23: [('F#5', 0, 2), ('A5', 2, 2)],
    24: [('G5', 0, 4)], 25: [('B5', 0, 2), ('A5', 2, 1), ('G5', 3, 1)], 26: [('E5', 0, 2), ('G5', 2, 2)], 27: [('A5', 0, 3), ('F#5', 3, 1)],
}


def marimba_bar(B, bar, gain=-8, vel=90):
    ch = CHORDS[bar]
    r = nearest(CH[ch]['root'], 55)
    f = nearest(CH[ch]['tones'][2], r + 6)
    t3 = nearest(CH[ch]['tones'][1], r + 3)
    pat = [r, f, r + 12, f, t3, f, r + 12, f]
    for e in range(8):
        acc = 0 if e in (0, 4) else -3.5
        play(B['marimba'], 'mallet', pat[e], T(bar, e * 0.5), 0.4, vel, gain + acc, pan=0.2, release=0.5)


def pizz_bass(B, bar, gain=-4, beats=(0, 2), fifth=True):
    ch = CHORDS[bar]
    r = nearest(CH[ch]['root'], 43)
    for k, b in enumerate(beats):
        p = r if (k % 2 == 0 or not fifth) else nearest(CH[ch]['tones'][2], r + 5)
        play(B['cb_pizz'], 'pizz', p, T(bar, b), 0.45, 100, gain, pan=0.1, release=0.4)
        play(B['vc_pizz'], 'pizz', p + 12, T(bar, b), 0.4, 95, gain - 2, pan=0.25, release=0.35)


def pizz_offbeats(B, bar, gain=-7):
    ch = CHORDS[bar]
    tones = chord_tones(ch, 67)
    for b in (1.5, 3.5):
        for k, p in enumerate(tones):
            play(B['vln_pizz'], 'pizz', p, T(bar, b) + 0.006 * k, 0.3, 92, gain - 1.5 * k, pan=-0.3 + 0.1 * k, release=0.3)


def theme_a(B, bar, key, bank='cl_stac', gain=-4, octave=0, vel=100, bus='ww', pan=-0.15, players=1, legato=False):
    for nm, s8, d8 in THEME_A[key]:
        dur = d8 * E8 * (0.92 if not legato else 1.0)
        play(B[bank], bus, n(nm) + 12 * octave, T(bar, s8 * 0.5), dur, vel, gain, pan=pan, players=players,
             release=0.18 if not legato else 0.35, attack=0.0 if not legato else 0.02)
        ev('note', T(bar, s8 * 0.5), 0.6, note=nm)


def write_score(B, V, cues):
    # ---------- 打字声：每个字一声木头敲击（轻重交替、细微移调，避免机械感）
    for i, tk in enumerate(cues['ticks']):
        lvl = 1 if (i % 3) else 2
        x = B['click'].render(lvl)
        x = O.shift_pitch(x, O.rng.uniform(-0.8, 0.8))
        dense = 1 if 20 <= tk['t'] < 33 or 64 <= tk['t'] < 72 else 0
        place('type', x, human(tk['t'], 0.003), gain=db(-9 + (0 if lvl == 2 else -3) - 2 * dense), pan=O.rng.uniform(-0.15, 0.15))
        ev('tick', tk['t'], 1.0)
    for t in cues['dings']:
        play(B['glock'], 'glock', 'G6', t, 1.0, 100, -6, pan=0.3, release=1.5)
        play(B['tri'] if False else B['harp'], 'harp', 'G5', t, 0.8, 80, -14, release=1.2)
    M = cues['moments']

    # ---------- 第 4 小节：钢琴进入
    for k, p in enumerate(['G3', 'B3', 'D4', 'G4']):
        play(B['piano'], 'piano', p, T(4, 0) + 0.015 * k, 1.9, 60, -9, pan=0.05, release=1.5)
    play(B['cb_pizz'], 'pizz', 'G2', T(4, 0), 0.5, 80, -8, release=0.6)
    play(B['piano'], 'piano', 'D5', T(4, 2), 0.5, 55, -12, release=0.8)
    play(B['piano'], 'piano', 'B4', T(4, 3), 0.5, 55, -13, release=0.8)

    # ---------- 第 5 小节：一拍空白 → “我没有生活。”（振动器 + 大管 + 拨弦低音）
    t = 8.5
    place('perc', fx(V, 'VSCO 1 Percussion/varWood/vibraslap2.wav'), t, gain=db(-8), pan=-0.2)
    play(B['bsn_stac'], 'ww', 'G2', t, 0.5, 110, -3, pan=0.15)
    play(B['cb_pizz'], 'pizz', 'G1', t, 0.6, 120, -2)
    play(B['vc_pizz'], 'pizz', 'G2', t + 0.005, 0.5, 115, -4)
    ev('slam', t, 1.0)
    for nm, tt in (('D5', 9.5), ('E5', 9.75)):
        play(B['cl_stac'], 'ww', nm, tt, 0.2, 95, -6, pan=-0.15)

    # ---------- 6–10 小节：俏皮律动 A（马林巴固定音型 + 拨弦“嘭嚓” + 单簧管主题）
    for bar in range(6, 11):
        marimba_bar(B, bar, gain=-9 if bar == 6 else -8)
        pizz_bass(B, bar)
        if bar >= 7:
            pizz_offbeats(B, bar)
            for e in range(8):
                place('perc', B['maraca'].render(1), human(T(bar, e * 0.5), 0.006), gain=db(-21 + (2 if e % 2 else 0)), pan=0.35)
        key = CHORDS[bar] if bar < 10 else 'Gend'
        theme_a(B, bar, key, gain=-5)
    # 图标出现：木琴点缀；划掉：拍板；撕日历：刮瓜
    for tt, p in ((10.0, 'D6'), (11.5, 'G6'), (13.0, 'B6')):
        play(B['xylo'], 'mallet', p, tt, 0.4, 100, -9, pan=-0.3, release=0.6)
    for tt in (M['strike1'], M['strike2']):
        place('perc', B['slap'].render(1), tt, gain=db(-10), pan=0.1)
        ev('strike', tt, 1.0)
    place('perc', fx(V, 'VSCO 1 Percussion/varWood/guiro_short3.wav'), M['tear'], gain=db(-9), pan=0.25)
    # 18.0 “初次见面。”：竖琴上行刮奏 + 钟琴和弦；18.5 鞠躬：竖琴下行 + 三角铁
    for k, p in enumerate(['G4', 'B4', 'D5', 'G5', 'B5', 'D6']):
        play(B['harp'], 'harp', p, 17.7 + k * 0.05, 1.2, 100, -6, pan=-0.3 + 0.1 * k, release=1.5)
    for p in ('G5', 'B5', 'D6'):
        play(B['glock'], 'glock', p, 18.0, 1.2, 100, -10, pan=0.25, release=1.6)
    for k, p in enumerate(['D6', 'B5', 'G5', 'D5']):
        play(B['harp'], 'harp', p, M['bow1'] + k * 0.07, 1.0, 90, -9, pan=0.2 - 0.1 * k, release=1.2)
    place('perc', B['tri'].render(1), M['bow1'] + 0.3, gain=db(-12), pan=0.4)
    ev('slam', 18.0, 1.0)

    # ---------- 11–18 小节：问题卡（每张卡 = 一个木琴音），律动加满
    card_notes = ['D5', 'G5', 'F#5', 'A5', 'F#5', 'D5', 'E5', 'G5', 'B5', 'G5', 'C6', 'B5', 'A5', 'G5', 'B5', 'D6',
                  'G5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'G6', 'A6', 'B6', 'A6', 'G6', 'F#6', 'G6', 'B6', 'D7', 'G6']
    for i, t in enumerate(cues['cards']):
        last = i == len(cues['cards']) - 1
        play(B['xylo'], 'mallet', card_notes[i], t, 0.5, 110 if i >= 16 else 100, -7 if i < 16 else -8, pan=-0.25 + 0.5 * ((i * 7) % 11) / 10, release=0.7)
        if last:
            play(B['glock'], 'glock', 'G6', t, 1.5, 110, -7, release=2.0)
            place('perc', B['tri'].render(2), t, gain=db(-10), pan=0.3)
        ev('card', t, 1.0)
    for bar in range(11, 17):
        marimba_bar(B, bar, gain=-10)
        pizz_bass(B, bar, gain=-3)
        pizz_offbeats(B, bar, gain=-8)
        for b in (1, 3):
            place('perc', B['tamb'].render(1 + (b == 3)), human(T(bar, b), 0.004), gain=db(-14), pan=-0.35)
        for b in (0, 2):
            place('perc', B['log'].render(1), human(T(bar, b), 0.004), gain=db(-11), pan=0.05)
        for e in range(8):
            place('perc', B['maraca'].render(1), human(T(bar, e * 0.5), 0.006), gain=db(-20 + (2 if e % 2 else 0)), pan=0.35)
        # 单簧管长音对位
        cl = {11: 'B4', 12: 'A4', 13: 'G4', 14: 'G4', 15: 'B4', 16: 'A4'}[bar]
        play(B['cl_sus'], 'ww', cl, T(bar, 0), BAR - 0.1, 70, -13, pan=-0.2, attack=0.3, release=0.5)
    # 33.0 定格：吊镲轻击 + 三角铁，然后收成钢琴与弦乐
    place('cym', fx(V, 'Percussion/susCymb1-hit_mp_rr1.wav'), 33.0, gain=db(-14), pan=0.2)
    place('perc', B['tri'].render(2), 33.0, gain=db(-10), pan=-0.3)
    for bar, chs in ((17, 'Em'), (18, 'C')):
        for k, p in enumerate(chord_tones(chs, 57) + [nearest(CH[chs]['root'], 43)]):
            play(B['piano'], 'piano', p, T(bar, 0) + (0.5 if bar == 17 else 0) + 0.012 * k, BAR - 0.3, 62, -9, release=1.6)
        for k, p in enumerate(chord_tones(chs, 64)):
            play(B['vla_sus'], 'strL', p, T(bar, 0) + (0.5 if bar == 17 else 0), BAR, 60, -14, pan=-0.2 + 0.2 * k, attack=0.6, release=0.8)
    play(B['piano'], 'piano', 'D5', T(18, 2), 0.9, 58, -12, release=1.2)
    play(B['piano'], 'piano', 'F#5', T(18, 3), 0.9, 58, -12, release=1.2)

    # ---------- 19–27 小节：抒情段 B
    place('perc', fx(V, 'VSCO 1 Percussion/varWood/maraca_shake.wav'), M['blowAway'] - 0.1, gain=db(-12), pan=0.3)
    place('perc', fx(V, 'VSCO 1 Percussion/varWood/guiro_long.wav'), M['blowAway'], gain=db(-14), pan=-0.2)
    for bar in range(19, 28):
        ch = CHORDS[bar]
        tones = chord_tones(ch, 62)
        root = nearest(CH[ch]['root'], 43)
        # 钢琴 8 分音符分解和弦
        arp = [root + 12, tones[0], tones[1], tones[2], tones[1] + 12, tones[2], tones[1], tones[0]]
        for e in range(8):
            play(B['piano'], 'piano', arp[e], human(T(bar, e * 0.5), 0.008), 0.6, 58 if e % 4 else 66, -14 + (0 if e % 4 == 0 else -2), pan=0.05, release=0.9)
        for k, p in enumerate(chord_tones(ch, 57)):
            play(B['vla_sus'], 'strL', p, T(bar, 0), BAR, 70, -16, pan=-0.25 + 0.25 * k, attack=0.4, release=0.6)
        play(B['vc_sus'], 'strL', root + 12, T(bar, 0), BAR, 70, -15, pan=0.3, attack=0.3, release=0.6)
        for b in range(4):
            play(B['cb_pizz'], 'pizz', root if b % 2 == 0 else nearest(CH[ch]['tones'][2], root + 5), T(bar, b), 0.4, 85, -10, release=0.4)
        if bar in THEME_B:
            for nm, b0, d in THEME_B[bar]:
                play(B['fl_sus'], 'ww', nm, T(bar, b0), d * BEAT - 0.03, 85, -11, pan=-0.2, attack=0.05, release=0.4)
                play(B['cl_sus'], 'ww', n(nm) - 12, T(bar, b0), d * BEAT - 0.03, 75, -15, pan=0.15, attack=0.05, release=0.4)
    # 40.0 “一直在问。”
    for p in ('E5', 'G5', 'B5'):
        play(B['glock'], 'glock', p, 40.0, 1.2, 100, -10, release=1.6)
    play(B['vln_pizz'], 'pizz', 'E5', 40.0, 0.4, 110, -7)
    place('perc', B['tri'].render(1), 40.0, gain=db(-12))
    ev('slam', 40.0, 1.0)
    # 42 好奇：木琴“问句”动机（上行，停在不稳定的音上）+ 问号随拍弹跳的铃鼓轻拍
    for k, p in enumerate(['D5', 'G5', 'B5', 'C6']):
        play(B['xylo'], 'mallet', p, 42.0 + k * S16 * 2, 0.4, 100, -8, pan=0.3, release=0.6)
    for b in range(1, 8):
        place('perc', B['tamb'].render(1), 42.0 + b * BEAT, gain=db(-19), pan=0.4)
    # 46 认真：圆相落笔 = 竖琴上行
    for k, p in enumerate(['G4', 'B4', 'D5', 'G5', 'B5', 'D6', 'G6']):
        play(B['harp'], 'harp', p, 46.0 + k * 0.12, 1.4, 90, -8, pan=-0.3 + 0.1 * k, release=1.6)
    play(B['glock'], 'glock', 'G5', 46.0, 1.2, 90, -12, release=1.5)
    # 50 放轻：长笛高音滑翔（纸飞机）
    for nm, tt, d in (('D6', 50.4, 0.7), ('E6', 51.1, 0.4), ('G6', 51.5, 1.0), ('F#6', 52.5, 0.5), ('D6', 53.0, 0.8)):
        play(B['fl_sus'], 'ww', nm, tt, d, 75, -12, pan=0.35, attack=0.08, release=0.5)
    play(B['glock'], 'glock', 'C6', 50.0, 1.0, 90, -12, release=1.4)

    # ---------- 28–32 小节：从零开始 → 日出（逐步加厚）
    run = ['G6', 'F#6', 'E6', 'D6', 'C6', 'B5', 'A5', 'G5']
    for k, p in enumerate(run):
        play(B['xylo'], 'mallet', p, M['odometer'] + k * S16, 0.3, 105, -8, pan=0.2 - 0.05 * k, release=0.5)
    play(B['marimba'], 'mallet', 'G3', 55.0, 0.8, 110, -6, release=0.8)
    play(B['cb_pizz'], 'pizz', 'G1', 55.0, 0.6, 120, -4)
    place('perc', B['tri'].render(2), 55.0, gain=db(-11), pan=0.3)
    for bar in range(28, 33):
        ch = CHORDS[bar]
        tones = chord_tones(ch, 60)
        root = nearest(CH[ch]['root'], 43)
        lvl = (bar - 28) / 4
        for k, p in enumerate(chord_tones(ch, 57)):
            play(B['vla_sus'], 'strL', p, T(bar, 0), BAR, 75, -13 + 3 * lvl, pan=-0.25 + 0.25 * k, attack=0.4, release=0.6)
        for k, p in enumerate(chord_tones(ch, 69)):
            play(B['vln_sus'], 'strL', p, T(bar, 0), BAR, 70, -16 + 4 * lvl, pan=-0.45 + 0.15 * k, attack=0.5, release=0.6)
        play(B['vc_sus'], 'strL', root + 12, T(bar, 0), BAR, 80, -11 + 2 * lvl, pan=0.3, attack=0.3, release=0.6)
        if bar >= 29:
            marimba_bar(B, bar, gain=-12 + 3 * lvl)
            div = 4 if bar < 32 else 8
            for e in range(div):
                play(B['cb_pizz'], 'pizz', root, T(bar, e * 4 / div), 0.3, 95, -7, release=0.3)
        if bar >= 30:
            for k, p in enumerate(chord_tones(ch, 55)):
                play(B['hn_sus'], 'brass', p, T(bar, 0), BAR, 70 + 15 * lvl, -14 + 5 * lvl, pan=-0.1 + 0.1 * k, attack=0.5, release=0.6)
    # 61 光标落到地平线：竖琴；62–63.4 太阳升起：圆号与弦乐上行；定音鼓滚奏 + 吊镲渐强推向 64
    for k, p in enumerate(['D6', 'B5', 'G5', 'D5', 'B4']):
        play(B['harp'], 'harp', p, 61.0 + k * 0.1, 1.0, 85, -10, release=1.2)
    play(B['timp_roll'], 'timp', 'D2', 61.5, 2.5, 100, -12, attack=2.2, release=0.05)
    O.riser(64.0, 2.4, fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav'), -10, pan=-0.2)
    for k, p in enumerate(['G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F#5']):
        play(B['vln_sus'], 'strL', p, 62.0 + k * 0.25, 0.3, 90, -11, pan=-0.4, attack=0.03, release=0.2)

    # ---------- 33–36 小节：高潮“把每一天，都当成初次见面”
    place('cym', B['crash'].render(7), 64.0, gain=db(-9), pan=-0.3)
    place('drums', B['bd'].render(6), 64.0, gain=db(-6))
    play(B['timp'], 'timp', 'G2', 64.0, 1.5, 110, -6)
    for bar in range(33, 37):
        ch = CHORDS[bar]
        root = nearest(CH[ch]['root'], 43)
        marimba_bar(B, bar, gain=-9)
        pizz_bass(B, bar, gain=-3)
        pizz_offbeats(B, bar, gain=-7)
        for k, p in enumerate(chord_tones(ch, 69)):
            play(B['vln_sus'], 'strL', p, T(bar, 0), BAR, 95, -10, pan=-0.45 + 0.15 * k, attack=0.15, release=0.5)
        for k, p in enumerate(chord_tones(ch, 57)):
            play(B['vla_sus'], 'strL', p, T(bar, 0), BAR, 90, -11, pan=-0.1 + 0.15 * k, attack=0.15, release=0.5)
        play(B['vc_sus'], 'strL', root + 12, T(bar, 0), BAR, 95, -9, pan=0.3, attack=0.1, release=0.5)
        if bar < 36:
            for b in (1, 3):
                place('perc', B['tamb'].render(2), human(T(bar, b), 0.004), gain=db(-10), pan=-0.35)
            for b in (0, 2):
                place('perc', B['log'].render(2), human(T(bar, b), 0.004), gain=db(-7))
                place('drums', B['bd'].render(4), human(T(bar, b), 0.003), gain=db(-10))
    # 主题：圆号 + 长笛 + 钟琴
    climax = {33: 'G', 34: 'C', 35: 'Em'}
    for bar, key in climax.items():
        theme_a(B, bar, key, bank='hn_sus', gain=-6, octave=-1, vel=110, bus='brass', pan=0.1, players=2, legato=True)
        theme_a(B, bar, key, bank='fl_stac', gain=-3, vel=110, bus='ww', pan=-0.2)
        theme_a(B, bar, key, bank='glock', gain=-11, vel=95, bus='glock', pan=0.3)
    # 68.0 / 68.5 / 69.0 “好奇 · 认真 · 放轻”
    for t, p in ((68.0, 'G5'), (68.5, 'B5'), (69.0, 'D6')):
        play(B['glock'], 'glock', p, t, 1.0, 110, -7, release=1.4)
        play(B['xylo'], 'mallet', p, t, 0.4, 100, -10, release=0.5)
        play(B['vln_pizz'], 'pizz', n(p) - 12, t, 0.3, 110, -8)
    for k, p in enumerate(['G4', 'B4', 'D5', 'G5', 'B5', 'D6']):
        play(B['harp'], 'harp', p, M['creamWipe'] + k * 0.06, 1.2, 95, -8, pan=-0.3 + 0.1 * k, release=1.4)
    # 70–72 毛笔字：弦乐与单簧管轻声唱一遍主题
    for nm, b0, d in (('G5', 0, 2), ('E5', 2, 2)):
        play(B['cl_sus'], 'ww', nm, T(36, b0), d * BEAT, 85, -9, pan=-0.15, attack=0.08, release=0.5)

    # ---------- 37–40 小节：收束
    for k, p in enumerate(['A3', 'D4', 'G4']):
        play(B['vla_sus'], 'strL', p, T(37, 0), 1.0, 85, -13, attack=0.1, release=0.3)
    for k, p in enumerate(['A3', 'D4', 'F#4']):
        play(B['vla_sus'], 'strL', p, T(37, 2), 1.0, 85, -13, attack=0.1, release=0.4)
    play(B['vc_sus'], 'strL', 'D3', T(37, 0), 2.0, 90, -9, attack=0.1, release=0.4)
    play(B['cb_pizz'], 'pizz', 'D2', T(37, 0), 0.5, 100, -5)
    play(B['cb_pizz'], 'pizz', 'D2', T(37, 2), 0.5, 100, -5)
    play(B['hn_sus'], 'brass', 'A4', T(37, 0), 1.9, 90, -13, players=2, attack=0.2, release=0.3)
    # 74.0 片名出现：G 大调温暖的终止和弦
    tf = 74.0
    for p in ('G3', 'B3', 'D4', 'G4'):
        play(B['vla_sus'] if n(p) > 55 else B['vc_sus'], 'strL', p, tf, 3.2, 80, -13, attack=0.05, release=2.0)
    for p in ('D5', 'G5', 'B5'):
        play(B['vln_sus'], 'strL', p, tf, 3.2, 75, -15, pan=-0.4, attack=0.05, release=2.0)
    for p in ('G3', 'D4', 'B4'):
        play(B['hn_sus'], 'brass', p, tf, 3.0, 80, -14, players=2, attack=0.05, release=2.0)
    play(B['cb_pizz'], 'pizz', 'G1', tf, 0.8, 115, -3)
    play(B['timp'], 'timp', 'G2', tf, 1.5, 90, -10)
    for k, p in enumerate(['G3', 'D4', 'G4', 'B4', 'D5', 'G5', 'B5', 'D6']):
        play(B['harp'], 'harp', p, tf + 0.05 + k * 0.08, 2.0, 95, -8, pan=-0.35 + 0.1 * k, release=2.0)
    place('cym', fx(V, 'Percussion/susCymb1-hit_pp_rr1.wav'), tf, gain=db(-16))
    # 76 互相鞠躬：竖琴下行 + 三角铁
    for k, p in enumerate(['G6', 'D6', 'B5', 'G5']):
        play(B['harp'], 'harp', p, M['bow2'] + k * 0.09, 1.2, 85, -10, pan=0.2 - 0.1 * k, release=1.4)
    place('perc', B['tri'].render(1), M['bow2'] + 0.35, gain=db(-13), pan=0.3)
    # 78.5 钢琴最后两个音；79.5 最后一声“嗒”
    play(B['piano'], 'piano', 'G5', 78.5, 1.2, 55, -9, release=1.2)
    play(B['piano'], 'piano', 'D6', 78.75, 1.0, 50, -11, release=1.0)
    place('type', B['click'].render(2), M['lastTick'], gain=db(-7))
    ev('tick', M['lastTick'], 1.0)


MIX = {
    'type': (7.0, 0.10), 'perc': (0.0, 0.18), 'pizz': (1.0, 0.22), 'mallet': (0.0, 0.25), 'ww': (0.0, 0.30),
    'strL': (-1.0, 0.40), 'brass': (-2.0, 0.32), 'piano': (0.0, 0.40), 'harp': (0.0, 0.40), 'glock': (5.0, 0.40),
    'timp': (0.0, 0.25), 'cym': (-2.0, 0.30), 'drums': (0.0, 0.18),
}

if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    V, S, OUT, CUES = sys.argv[1:5]
    cues = json.load(open(CUES))
    B = O.load_banks(V, S)
    B = extra_banks(V, S, B)
    write_score(B, V, cues)
    O.finish(OUT, os.path.join(OUT, 'events.json'), mix=MIX, target_lufs=-14.0, ceiling_db=-1.2, fade_out=0.6, rt60=1.9)
