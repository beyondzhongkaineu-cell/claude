#!/usr/bin/env python3
"""
《蓝焰 BLUE FLAME》配乐 —— 范例配乐脚本（72 秒，120 BPM，D 小调 → D 大调）
用 orchestra.py 编排真实乐器录音；新片子复制本文件，改结构表、和弦、主题与卡点事件即可。

结构（1 小节 = 2 秒）：
  1–4   0–8 s    寂静：低音持续 + 钢琴主题 + 心跳
  5–12  8–24 s   积蓄：弦乐断奏固定音型、圆号长音、民族大鼓，逐步加厚；第 7 小节三连重击
  13    24 s     风暴顶点：全奏重击
  14–15 26–30 s  坠落：低音震音、钢琴下行、心跳
  16    30–32 s  静默一拍半 → 反向镲 + 军鼓滚奏推进
  17–24 32–48 s  爆发：圆号 + 长号主题，弦乐十六分音符，大鼓组
  25–32 48–64 s  升华：小号高八度接过主题，钟琴“群星”；60–63 s 四记重击
  33    64 s     终章：D 大调全奏，钢琴尾声到 72 s

用法：python3 score_blueflame.py <VSCO-2-CE 目录> <SFZ 目录> <输出目录> <events.json 路径>
（需要能 import orchestra：把技能的 scripts/ 目录加到 PYTHONPATH，或与本文件放在同一目录）
"""
import os
import sys
import numpy as np

import orchestra as O
from orchestra import n, db, T, ev, place, play, human, nearest, fx, CH

O.init(duration=72.0, bpm=120.0, seed=20261128)
SR, BEAT, BAR, S16 = O.SR, O.BEAT, O.BAR, O.S16

CHORD_OF_BAR = {}
for b, c in zip(range(5, 13), ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(17, 25), ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'C', 'A']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(25, 31), ['Bb', 'C', 'Dm', 'F', 'Bb', 'C']):
    CHORD_OF_BAR[b] = c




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
                    play(B['glock'], 'glock', p, tt, 0.6, 90 + 20 * (e % 2 == 0), -6, pan=O.rng.uniform(-0.6, 0.6), release=1.4)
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


if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    V, S, OUT, EVJ = sys.argv[1:5]
    B = O.load_banks(V, S)
    write_score(B, V)
    O.finish(OUT, EVJ, mix=O.DEFAULT_MIX, target_lufs=-13.0)
