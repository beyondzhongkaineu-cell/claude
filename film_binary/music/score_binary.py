#!/usr/bin/env python3
"""
《双星 BINARY》配乐 —— 72 秒，120 BPM，A 小调 → A 大调（真实乐器录音编排，VSCO 2 CE，CC0）

立意：爱，是看见，然后选择留下。
音乐线索：
  · 两颗心跳：开头左声道（A）与右声道（B）各跳各的、互相错开；分离段两边都在、B 越来越远；
    第 16 小节静默里，两颗心第一次同时跳动 → 爆发。
  · 主题以“六度跳进”为核心（E→C 小六度 = 渴望；终章 E→C# 大六度 = 圆满）。

结构（1 小节 = 2 秒）：
  1–4   0–8 s    寂静：A 持续音，钢琴“呼唤（高音）—回应（中音）”，两颗错拍的心跳
  5–12  8–24 s   相遇与靠近：竖琴琶音、长笛、弦乐断奏逐步加厚；第 7–8 小节三连重击（心动 · 靠近 · 碰撞）
  13    24 s     碰撞顶点：全奏重击
  14–15 26–30 s  分离：大提琴震音、钢琴下行、两颗心跳渐远
  16    30–32 s  静默 → 两颗心同时跳一下 → 反向镲 + 军鼓滚奏推进
  17–24 32–48 s  奔向你：圆号 + 长号主题，弦乐十六分音符，大鼓组
  25–32 48–64 s  照亮：小号高八度接过主题，钟琴“群星”；60–63 s 四记重击（看见 · 靠近 · 牵挂 · 留下）
  33    64 s     终章：A 大调全奏，钢琴把开头的六度改成大六度，到 72 s

用法：PYTHONPATH=<技能 scripts 目录> python3 score_binary.py <VSCO-2-CE 目录> <SFZ 目录> <输出目录> <events.json 路径>
"""
import os
import sys
import numpy as np

import orchestra as O
from orchestra import n, db, T, ev, place, play, human, nearest, fx, CH

O.init(duration=72.0, bpm=120.0, seed=20261211)
SR, BEAT, BAR, S16 = O.SR, O.BEAT, O.BAR, O.S16

CHORD_OF_BAR = {}
for b, c in zip(range(5, 13), ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(17, 25), ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(25, 31), ['F', 'G', 'Am', 'C', 'F', 'G']):
    CHORD_OF_BAR[b] = c

MIX = dict(O.DEFAULT_MIX)
MIX['flute'] = (-0.5, 0.5)
MIX['brass'] = (-7.0, 0.30)     # 主题铜管比弦乐 / 鼓组高 6–9 dB → 再收 2.5 dB
MIX['drums'] = (7.5, 0.20)


def write_score(B, V):
    cym_cresc_med = fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav')
    cym_cresc_short = fx(V, 'Percussion/susCymb1-cresc-Short_v1.wav')
    crash_rev = fx(V, 'Percussion/cymbal-crash1_ff_rr1.wav')[::-1].copy()
    snare_roll = fx(V, 'Percussion/Snare2-rollSN_v5_rr1_Sum.wav')
    gong_scrape = fx(V, 'Percussion/gongscrape_mf.wav')
    sus_hit = fx(V, 'Percussion/susCymb1-hit_fff_rr1.wav')
    riser = O.riser

    def heartbeat(t, who, g=-6.0):
        pan = {'a': -0.38, 'b': 0.38, 'both': 0.0}[who]
        place('drums', B['taiko_h'].render(3), t, gain=db(g), pan=pan)
        place('drums', B['taiko_h'].render(2), t + 0.22, gain=db(g - 5), pan=pan)
        place('drums', B['bd_mute'].render(3), t, gain=db(g - 4), pan=pan * 0.5)
        ev('heart', t, 1.0, who=who)

    def pno(nm, t, d, v, g=-11, pan=0.08, ev_kind='piano'):
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.6, v, g, pan=pan, release=2.2)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, d * BEAT + 0.6, v - 14, g - 10, pan=pan * 0.5, release=2.2)
        if ev_kind:
            ev(ev_kind, t, v / 64.0, note=nm)

    # ============ A：寂静（1–4 小节，0–8 s）
    play(B['cb_sus'], 'low', 'A1', 0.0, 8.6, 40, -6, pan=0.15, attack=2.5, release=2.0)
    play(B['vc_sus'], 'strL', 'A2', 0.3, 8.3, 40, -9, pan=0.25, attack=2.8, release=2.0)
    play(B['vc_sus'], 'strL', 'E3', 2.2, 6.4, 40, -12, pan=0.3, attack=2.6, release=2.0)
    play(B['vla_sus'], 'strL', 'C4', 2.6, 3.6, 40, -15, pan=-0.1, attack=2.0, release=1.5)
    play(B['vla_sus'], 'strL', 'B3', 6.0, 2.6, 40, -15, pan=-0.1, attack=0.8, release=1.5)
    # 呼唤（高音，偏左）：E5 — C6 — B5 A5 — E5
    for nm, t, d, v in [('E5', T(1, 0.5), 1.5, 62), ('C6', T(1, 2.0), 2.0, 58), ('B5', T(2, 0), 1.5, 58),
                        ('A5', T(2, 1.5), 0.5, 50), ('E5', T(2, 2.0), 2.0, 54)]:
        pno(nm, t, d, v, pan=-0.2)
    # 回应（中音，偏右）：C5 B4 A4 — G#4 B4
    for nm, t, d, v in [('C5', T(3, 0), 1.5, 56), ('B4', T(3, 1.5), 0.5, 48), ('A4', T(3, 2.0), 2.0, 52),
                        ('G#4', T(4, 0), 2.0, 50), ('B4', T(4, 2.0), 2.0, 48)]:
        pno(nm, t, d, v, pan=0.25)
    # 两颗心跳：A 在第 3 小节一、三拍；B 在第 4 小节二、四拍（错开）
    for k, t in enumerate((T(3, 0), T(3, 2), T(4, 0), T(4, 2))):
        heartbeat(t, 'a', g=-11 + k * 0.8)
    for k, t in enumerate((T(4, 1), T(4, 3))):
        heartbeat(t, 'b', g=-12 + k)
    riser(T(5, 0), 2.2, cym_cresc_short, -13, pan=0.2)
    play(B['timp_roll'], 'timp', 'A2', T(4, 0), 2.0, 50, -17, attack=1.6, release=0.1)

    # ============ B：相遇与靠近（5–12 小节，8–24 s）
    # 两颗星被点亮：8 s（A，偏左）、10 s（B，偏右）
    for t, who, pan, notes in ((T(5, 0), 0, -0.4, ('A5', 'E6')), (T(6, 0), 1, 0.4, ('C6', 'G6'))):
        for k, p in enumerate(notes):
            play(B['harp'], 'harp', p, t + k * 0.06, 2.0, 96, -4, pan=pan, release=2.2)
        play(B['glock'], 'glock', notes[1], t, 1.2, 80, -10, pan=pan, release=1.6)
        ev('ignite', t, 1.0, who=who)
    flute = {5: [('E5', 0, 1.5), ('D5', 1.5, 0.5), ('C5', 2, 1), ('E5', 3, 1)],
             6: [('A5', 0, 3), ('G5', 3, 1)],
             9: [('E5', 0, 1.5), ('D5', 1.5, 0.5), ('C5', 2, 1), ('E5', 3, 1)],
             10: [('A5', 0, 2), ('C6', 2, 2)],
             11: [('B5', 0, 3), ('A5', 3, 1)],
             12: [('G#5', 0, 4)]}
    for bar, notes in flute.items():
        for nm, b0, d in notes:
            play(B['fl'], 'flute', nm, T(bar, b0), d * BEAT - 0.03, 80 if bar < 9 else 100, -6 if bar < 9 else -4,
                 pan=-0.15, players=1 if bar < 9 else 2, attack=0.06, release=0.35, legato=True)
    for bar in range(5, 13):
        ch = CH[CHORD_OF_BAR[bar]]
        t0 = T(bar)
        prog = (bar - 5) / 7.0
        root2 = nearest(ch['root'], 40)
        # 竖琴八分音符琶音（温柔的“看见”）
        arp_t = sorted(nearest(x, 57) for x in ch['tones'])
        arp = [root2 + 12, arp_t[1], arp_t[2], arp_t[0] + 12, arp_t[2] + 12 - 12, arp_t[0] + 12, arp_t[1], arp_t[2]]
        for e in range(8):
            play(B['harp'], 'harp', arp[e], t0 + e * 0.25, 0.6, 72 + (12 if e % 4 == 0 else 0), -9 + 2 * prog,
                 pan=0.35 - 0.1 * (e % 3), release=0.9)
        # 低音弦乐 8 分音符断奏（3+3+2 重音），前半段很轻
        acc = [118, 68, 76, 112, 66, 78, 110, 84]
        for e in range(8):
            v = int(min(127, acc[e] * (0.5 + 0.5 * prog)))
            p = root2 + (12 if (bar >= 9 and e == 6) else 0)
            play(B['vc_spic'], 'strS', p + 12, t0 + e * 0.25, 0.22, v, -13 + 8 * prog, pan=0.3, players=2, release=0.18)
            play(B['cb_spic'], 'low', p, t0 + e * 0.25, 0.22, v, -13 + 7 * prog, pan=0.2, release=0.2)
        if bar >= 9:
            tones = sorted(nearest(x, 62) for x in ch['tones'])
            pat = [0, 1, 2, 1, 0, 1, 2, 1]
            for e in range(8):
                v = [104, 70, 82, 70, 100, 70, 84, 74][e]
                play(B['vla_spic'], 'strS', tones[pat[e]], t0 + e * 0.25, 0.2, v, -13 + 4 * prog, pan=-0.2, players=2,
                     release=0.16)
        tones = sorted(nearest(x, 57) for x in ch['tones'])
        for k, p in enumerate(tones):
            play(B['hn_sus'], 'brass', p, t0 + 0.02 * k, BAR - 0.05, 46 if bar < 9 else 80, -16 + 6 * prog,
                 pan=-0.25 + 0.15 * k, players=2, attack=0.4, release=0.4)
        if bar >= 9:
            play(B['tb_sus'], 'brassL', nearest(ch['root'], 46), t0, BAR - 0.05, 85, -13 + 4 * prog, pan=0.1, players=2,
                 attack=0.2, release=0.4)
            play(B['tu_sus'], 'brassL', nearest(ch['root'], 34), t0, BAR - 0.05, 80, -15 + 4 * prog, pan=0.05,
                 attack=0.2, release=0.4)
        if bar >= 11:
            top = nearest(ch['tones'][1], 76)
            play(B['vln_sus'], 'strL', top, t0, BAR, 70, -13, pan=-0.4, players=2, attack=0.6, release=0.6)
        else:
            play(B['vc_sus'], 'strL', nearest(ch['root'], 48), t0, BAR, 60, -14, pan=0.35, attack=0.4, release=0.5)
        lvl_t = 5 if bar < 9 else 6
        place('drums', B['taiko'].render(lvl_t), human(t0, 0.003), gain=db(-9 + 5 * prog))
        ev('hit', t0, 0.5 + 0.4 * prog, inst='taiko')
        place('drums', B['taiko'].render(lvl_t - 1), human(t0 + 1.75, 0.003), gain=db(-14 + 5 * prog))
        ev('hit', t0 + 1.75, 0.3 + 0.25 * prog, inst='taiko')
        if bar >= 9:
            place('drums', B['taiko'].render(lvl_t - 1), human(t0 + 1.0, 0.003), gain=db(-10 + 3 * prog))
            ev('hit', t0 + 1.0, 0.4 + 0.2 * prog, inst='taiko')
            place('drums', B['bd'].render(6), human(t0, 0.002), gain=db(-6))
            for s in (4, 12):
                place('drums', B['snare'].render(3), human(t0 + s * S16, 0.004), gain=db(-14 + 4 * prog), pan=-0.1)
                ev('snare', t0 + s * S16, 0.4)
            place('timp', B['timp'].render(nearest(ch['root'], 43), 90)[0], human(t0, 0.003), gain=db(-6))
            ev('timp', t0, 0.6)
        if bar == 8:
            for s in range(12, 16):
                place('drums', (B['tomH'] if s % 2 else B['tomL']).render(5 + (s - 12) // 2), human(t0 + s * S16, 0.003),
                      gain=db(-9 + (s - 12)), pan=0.2 if s % 2 else -0.2)
    # 第 7–8 小节三个词：12 / 13 / 14 s（心动 · 靠近 · 碰撞），一次比一次重
    for k, (t, root, fifth) in enumerate(((T(7, 0), 'C3', 'G3'), (T(7, 2), 'C3', 'G3'), (T(8, 0), 'G2', 'D4'))):
        place('drums', B['taiko_m'].render(6 + k), t, gain=db(-4 + 1.5 * k))
        place('drums', B['bd'].render(6 + k), t, gain=db(-7 + k))
        place('timp', B['timp'].render(nearest(root[:-1], 43), 100 + 8 * k)[0], t, gain=db(-5 + k))
        play(B['tb_stac'], 'brassL', root, t, 0.5, 105 + 6 * k, -6 + k, players=2)
        play(B['hn_stac'], 'brass', fifth, t, 0.5, 105 + 6 * k, -7 + k, players=2)
        ev('word', t, 0.8 + 0.1 * k, idx=k)
    place('cym', B['crash'].render(6), T(8, 0), gain=db(-10), pan=0.3)
    # 第 12 小节：定音鼓 8 分音符渐强 + 吊镲渐强 + 军鼓滚奏
    for e in range(8):
        place('timp', B['timp'].render(n('E2'), 70 + e * 7)[0], human(T(12, e * 0.5), 0.003), gain=db(-14 + e * 1.0))
        ev('timp', T(12, e * 0.5), 0.3 + e * 0.08)
    riser(T(13, 0), 3.0, cym_cresc_med, -10, pan=-0.2)
    riser(T(13, 0), 2.0, snare_roll, -14, pan=0.1, busname='drums')
    play(B['timp_roll'], 'timp', 'E2', T(12, 0), 2.0, 110, -14, attack=1.8, release=0.05)

    # ============ 13：碰撞顶点（24 s）
    t13 = T(13, 0)
    for p in ('A2', 'E3', 'A3'):
        play(B['tb_sus'], 'brassL', p, t13, 1.6, 120, -3, players=2, release=0.9)
    for p in ('C4', 'E4', 'A4'):
        play(B['hn_sus'], 'brass', p, t13, 1.6, 120, -4, players=2, release=0.9)
    play(B['tu_sus'], 'brassL', 'A1', t13, 1.6, 120, -4, release=0.9)
    play(B['tp_sus'], 'brass', 'E5', t13, 1.2, 120, -7, players=2, release=0.9)
    for p in ('A2', 'E3'):
        play(B['vc_trem'], 'strL', p, t13, 2.5, 110, -6, players=2, release=1.0)
    play(B['vln_trem'], 'strL', 'E5', t13, 2.5, 110, -9, players=2, release=1.0)
    place('drums', B['taiko'].render(8), t13, gain=db(0))
    place('drums', B['bd'].render(8), t13, gain=db(-2))
    place('timp', B['timp'].render(n('A2'), 127)[0], t13, gain=db(-1))
    place('cym', B['crash'].render(8), t13, gain=db(-4), pan=-0.3)
    place('cym', B['gong'].render(8), t13, gain=db(-6), pan=0.3)
    ev('impact', t13, 1.0)
    ev('crash', t13, 1.0)

    # ============ 14–15：分离（26–30 s）
    play(B['vc_trem'], 'strL', 'F2', T(14, 0), 2.1, 60, -12, pan=0.25, attack=0.4, release=0.8)
    play(B['vc_trem'], 'strL', 'E2', T(15, 0), 2.0, 50, -14, pan=0.25, attack=0.3, release=1.2)
    play(B['cb_sus'], 'low', 'F1', T(14, 0), 2.1, 50, -10, attack=0.4, release=0.6)
    play(B['cb_sus'], 'low', 'E1', T(15, 0), 2.0, 45, -12, attack=0.3, release=1.5)
    play(B['vln_sus'], 'strL', 'A5', T(13, 2), 2.5, 40, -18, pan=-0.45, attack=1.0, release=1.0)
    play(B['vln_sus'], 'strL', 'G#5', T(15, 0), 2.0, 38, -19, pan=0.45, attack=0.6, release=1.6)
    for nm, t, d in [('C6', T(14, 0), 1.0), ('B5', T(14, 1), 1.0), ('A5', T(14, 2), 2.0), ('G#5', T(15, 0), 1.5),
                     ('A5', T(15, 1.5), 0.5), ('B5', T(15, 2), 2.0)]:
        pno(nm, t, d, 56, g=-10)
    # 两颗心跳：A 在左，B 在右且越来越弱（越来越远）
    for k, t in enumerate((T(14, 0), T(14, 2), T(15, 0), T(15, 2))):
        heartbeat(t, 'a', g=-8 - 0.5 * k)
    for k, t in enumerate((T(14, 1.25), T(14, 3.25), T(15, 1.25), T(15, 3.25))):
        heartbeat(t, 'b', g=-10 - 2.2 * k)
    place('fx', gong_scrape * 0.6, T(13, 2), gain=db(-14), pan=0.4)

    # ============ 16：静默（30–32 s）—— 两颗心第一次同时跳动 → 推进
    heartbeat(T(16, 0), 'both', g=-5)
    ev('silence', T(16, 0), 1.0)
    L = int(1.05 * SR)
    place('fx', crash_rev[-L:], T(17, 0) - 1.05, gain=db(-5), pan=-0.15)
    riser(T(17, 0), 1.0, snare_roll, -8, pan=0.15, busname='drums')
    play(B['timp_roll'], 'timp', 'E2', T(16, 2.0), 1.0, 115, -8, attack=0.9, release=0.02)
    for s in range(8, 16):
        place('drums', B['snare'].render(5 + (s - 8) // 3), human(T(16, s * 0.25), 0.002), gain=db(-16 + (s - 8) * 1.5),
              pan=0.05)
    ev('riser', T(16, 2.0), 1.0)

    # ============ D：奔向你（17–24 小节，32–48 s）
    theme_D = {
        17: [('E4', 0, 2), ('C5', 2, 2)],
        18: [('A4', 0, 1.5), ('B4', 1.5, 0.5), ('C5', 2, 2)],
        19: [('G4', 0, 2), ('E5', 2, 2)],
        20: [('D5', 0, 3), ('B4', 3, 1)],
        21: [('E4', 0, 2), ('C5', 2, 2)],
        22: [('A4', 0, 1.5), ('C5', 1.5, 0.5), ('F5', 2, 2)],
        23: [('E5', 0, 1.5), ('D5', 1.5, 0.5), ('B4', 2, 2)],
        24: [('B4', 0, 2), ('D5', 2, 1), ('E5', 3, 1)],
    }
    theme_E = {
        25: [('C5', 0, 2), ('A5', 2, 2)],
        26: [('G5', 0, 1.5), ('F5', 1.5, 0.5), ('D5', 2, 2)],
        27: [('A5', 0, 3), ('G5', 3, 1)],
        28: [('G5', 0, 1.5), ('E5', 1.5, 0.5), ('C5', 2, 1), ('E5', 3, 1)],
        29: [('F5', 0, 2), ('A5', 2, 2)],
        30: [('G5', 0, 1), ('A5', 1, 1), ('B5', 2, 2)],
    }

    def brass_theme(bar, notes, lead_bank, lead_gain, lead_oct, lead_players, lead_pan, layer_low=True, vel=118):
        for nm, b0, d in notes:
            t = T(bar, b0)
            dur = d * BEAT
            p = n(nm) + 12 * lead_oct
            play(lead_bank, 'brass', p, t, dur - 0.02, vel, lead_gain, pan=lead_pan, players=lead_players, attack=0.015,
                 release=0.22, legato=True)
            if layer_low:
                play(B['tb_sus'], 'brassL', p - 12, t, dur - 0.02, vel, lead_gain - 3, pan=0.15, players=2, attack=0.015,
                     release=0.22, legato=True)
            ev('theme', t, 1.0, dur=dur, note=nm)

    for bar in range(17, 31):
        t0 = T(bar)
        ch = CH[CHORD_OF_BAR[bar]]
        E = bar >= 25
        if bar in theme_D:
            brass_theme(bar, theme_D[bar], B['hn_sus'], 0.5, 0, 3, -0.15)
            if bar >= 21:
                for nm, b0, d in theme_D[bar]:
                    play(B['tp_sus'], 'brass', nm, T(bar, b0), d * BEAT - 0.02, 100, -9, pan=-0.3, players=2,
                         attack=0.015, release=0.2, legato=True)
        if bar in theme_E:
            for nm, b0, d in theme_E[bar]:
                t = T(bar, b0)
                play(B['tp_sus'], 'brass', nm, t, d * BEAT - 0.02, 120, -2.5, pan=-0.25, players=3, attack=0.015,
                     release=0.25, legato=True)
                ev('theme', t, 1.0, dur=d * BEAT, note=nm)
            brass_theme(bar, theme_E[bar], B['hn_sus'], -3.0, -1, 3, 0.1, layer_low=True)
        rl = nearest(ch['root'], 38)
        play(B['tu_sus'], 'brassL', rl, t0, BAR - 0.05, 110, -6, attack=0.02, release=0.3)
        for s in (0, 6, 12):
            play(B['tb_stac'], 'brassL', rl + 12, t0 + s * S16, 0.3, 115, -7, pan=0.2, players=2)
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
                    tt = t0 + e * 0.25
                    play(B['glock'], 'glock', p, tt, 0.6, 90 + 20 * (e % 2 == 0), -6, pan=O.rng.uniform(-0.6, 0.6),
                         release=1.4)
                    ev('star', tt, 1.0 if e % 2 == 0 else 0.6, pitch=p)
        else:
            for k, x in enumerate(ch['tones']):
                play(B['vc_sus'], 'strL', nearest(x, 52), t0, BAR, 100, -11, pan=0.35, attack=0.1, release=0.4)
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

    place('cym', B['gong'].render(8), T(17, 0), gain=db(-4), pan=0.2)
    place('cym', sus_hit, T(17, 0), gain=db(-8), pan=-0.2)
    place('drums', B['taiko_m'].render(8), T(17, 0), gain=db(0))
    ev('drop', T(17, 0), 1.0)
    # 47–48 s：竖琴上行刮奏（E 和弦）+ 吊镲渐强，送入“照亮”
    for k, p in enumerate(('E4', 'G#4', 'B4', 'D5', 'E5', 'G#5', 'B5', 'D6', 'E6', 'G#6')):
        play(B['harp'], 'harp', p, T(24, 2.5) + k * 0.1, 1.2, 100, -6, pan=-0.3 + 0.06 * k, release=1.2)
    riser(T(25, 0), 1.6, cym_cresc_short, -7, pan=-0.25)
    ev('lift', T(25, 0), 1.0)

    # ============ 31–32：四记重击（60 / 61 / 62 / 63 s）
    hits = [(T(31, 0), 'Dm'), (T(31, 2), 'F'), (T(32, 0), 'G'), (T(32, 2), 'E')]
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
        tones = sorted(nearest(x, 74) for x in ch['tones'])
        for s in range(4, 8):
            play(B['vln_spic'], 'strS', tones[s % 3], t + s * S16, 0.1, 80 + 8 * (s - 4), -9, pan=-0.3, players=2)
            play(B['vc_spic'], 'strS', nearest(ch['root'], 50), t + s * S16, 0.1, 80 + 8 * (s - 4), -8, pan=0.3)
    riser(T(33, 0), 2.0, snare_roll, -6, pan=0.1, busname='drums')
    riser(T(33, 0), 2.0, cym_cresc_med, -6, pan=-0.2)
    play(B['timp_roll'], 'timp', 'E2', T(32, 2), 1.0, 120, -6, attack=0.6, release=0.02)

    # ============ 33：终章（64 s）—— A 大调全奏
    tf = T(33, 0)
    hold = 4.2
    for p in ('A3', 'C#4', 'E4', 'A4'):
        play(B['hn_sus'], 'brass', p, tf, hold, 125, -2.5, players=3, attack=0.01, release=2.2)
    for p in ('E5', 'A5', 'C#5'):
        play(B['tp_sus'], 'brass', p, tf, hold - 0.4, 120, -5, players=2, attack=0.01, release=2.0)
    for p in ('A2', 'E3', 'C#3'):
        play(B['tb_sus'], 'brassL', p, tf, hold, 125, -4, players=2, attack=0.01, release=2.2)
    play(B['tu_sus'], 'brassL', 'A1', tf, hold, 125, -3, attack=0.01, release=2.4)
    for p in ('A4', 'C#5', 'E5', 'A5'):
        play(B['vln_sus'], 'strL', p, tf, hold + 1.0, 120, -6, pan=-0.4, players=2, attack=0.02, release=2.5)
    for p in ('C#4', 'E4'):
        play(B['vla_sus'], 'strL', p, tf, hold + 1.0, 115, -7, players=2, attack=0.02, release=2.5)
    for p in ('A2', 'E3'):
        play(B['vc_sus'], 'strL', p, tf, hold + 1.0, 115, -5, pan=0.35, players=2, attack=0.02, release=2.5)
    play(B['cb_sus'], 'low', 'A1', tf, hold + 1.0, 110, -4, attack=0.02, release=2.6)
    place('drums', B['taiko'].render(8), tf, gain=db(0))
    place('drums', B['taiko_m'].render(8), tf + 0.003, gain=db(-2))
    place('drums', B['bd'].render(8), tf, gain=db(-1))
    place('timp', B['timp'].render(n('A2'), 127)[0], tf, gain=db(-1))
    play(B['timp_roll'], 'timp', 'A2', tf + 0.05, 3.0, 110, -10, attack=0.05, release=2.0)
    place('cym', B['gong'].render(8), tf, gain=db(-3), pan=0.15)
    place('cym', B['crash'].render(8), tf, gain=db(-4), pan=-0.35)
    place('cym', B['crash'].render(8), tf + 0.012, gain=db(-6), pan=0.35)
    ev('final', tf, 1.0)
    ev('crash', tf, 1.0)
    for k, p in enumerate(['A3', 'C#4', 'E4', 'A4', 'C#5', 'E5', 'A5']):
        play(B['harp'], 'harp', p, tf + 0.05 + k * 0.07, 2.0, 110, -5, pan=-0.4 + 0.12 * k, release=2.5)
    # 钢琴尾声：开头的“E — C（小六度）”在这里变成“E — C#（大六度）”，落回 A
    for nm, t, v in (('E5', T(35, 1.0), 58), ('C#6', T(35, 2.0), 54), ('A5', T(36, 0.0), 50)):
        pno(nm, t, 2.5, v, g=-9)
    play(B['fl'], 'flute', 'E5', T(35, 0), 3.4, 70, -10, pan=-0.2, attack=1.0, release=2.0)
    play(B['vln_sus'], 'strL', 'A5', T(35, 0), 3.5, 45, -16, pan=-0.3, attack=1.2, release=2.5)
    play(B['vc_sus'], 'strL', 'A2', T(35, 0), 3.5, 45, -14, pan=0.3, attack=1.2, release=2.5)


if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    V, S, OUT, EVJ = sys.argv[1:5]
    B = O.load_banks(V, S)
    B['fl'] = O.SfzBank('fl', os.path.join(S, 'FluteSusNV.sfz'), V)
    write_score(B, V)
    O.finish(OUT, EVJ, mix=MIX, target_lufs=-13.0)
