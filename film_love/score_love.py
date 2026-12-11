#!/usr/bin/env python3
"""
《相干 COHERENCE》配乐 —— “什么是爱”（72 秒，120 BPM，C 小调 → C 大调）
全部声音来自 VSCO 2 CE（CC0）真实乐器录音，用 orchestra.py 按乐谱编排。

叙事：两颗心、两束光。开头只有一颗心跳（A，左声道）；第 5 小节另一束光出现，第二颗心跳（B，右声道）
以 3 : 4 的交错节奏进入——两颗心“不同频”；风暴段两套鼓型互相顶撞；坠落段两颗心越跳越远；
静默之后，32 s 两颗心在同一拍落下——从此所有鼓点同时从两束光发出（相干）。
主题：小六度上行（G→E♭）的“爱的动机”。爆发段先由圆号独奏，第 21 小节起小提琴在上方三度
和声同行——两个声部同频。

结构（1 小节 = 2 秒）：
  1–4   0–8 s    孤光：C 低音持续 + 钢琴独白动机 + 心跳 A
  5–8   8–16 s   相遇：第二束光、心跳 B（3:4 交错）、弦乐断奏固定音型；第 7–8 小节三连重击（多巴胺 · 催产素 · 加压素）
  9–12  16–24 s  太近：两套鼓型交错顶撞，每拍一次“遮挡”重音；第 12 小节推向顶点
  13    24 s     碰撞：全奏重击 + 锣
  14–15 26–30 s  远离：震音、钢琴下行，两颗心跳越来越疏、彼此错开
  16    30–32 s  静默 → 反向镲 + 军鼓滚奏
  17–24 32–48 s  相干：爱的动机（圆号 + 长号），第 21 小节起小提琴三度和声，全鼓组
  25–30 48–60 s  升华：小号高八度领奏，钟琴“群星”
  31–32 60–64 s  四记重击 Fm–A♭–B♭–G（看见 · 心动 · 包容 · 选择）
  33–36 64–72 s  终章：C 大调全奏，钢琴两声部尾声

用法：python3 score_love.py <VSCO-2-CE 目录> <SFZ 目录> <输出目录> <events.json 路径>
"""
import sys
import numpy as np

import orchestra as O
from orchestra import n, db, T, ev, place, play, human, nearest, fx, CH

O.init(duration=72.0, bpm=120.0, seed=20261211)
SR, BEAT, BAR, S16 = O.SR, O.BEAT, O.BAR, O.S16

CH['Fm'] = dict(root='F', tones=['F', 'Ab', 'C'])
CH['Bb'] = dict(root='Bb', tones=['Bb', 'D', 'F'])

CHORD_OF_BAR = {}
for b, c in zip(range(5, 13), ['Cm', 'Ab', 'Eb', 'Bb', 'Cm', 'Ab', 'Fm', 'G']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(17, 25), ['Cm', 'Ab', 'Eb', 'Bb', 'Cm', 'Ab', 'Bb', 'G']):
    CHORD_OF_BAR[b] = c
for b, c in zip(range(25, 31), ['Ab', 'Bb', 'Cm', 'Eb', 'Ab', 'Bb']):
    CHORD_OF_BAR[b] = c

PAN_A, PAN_B = -0.4, 0.4


def harmony_above(midi, chord):
    """旋律音上方最近的和弦音（至少小三度）：第二个声部。"""
    tones = [O.NOTE_INDEX[x] for x in CH[chord]['tones']]
    for d in range(3, 10):
        if (midi + d) % 12 in tones:
            return midi + d
    return midi + 4


def write_score(B, V):
    cym_cresc_long = fx(V, 'Percussion/susCymb1-cresc-Long_v1.wav')
    cym_cresc_med = fx(V, 'Percussion/susCymb1-cresc-Median_v1.wav')
    cym_cresc_short = fx(V, 'Percussion/susCymb1-cresc-Short_v1.wav')
    crash_rev = fx(V, 'Percussion/cymbal-crash1_ff_rr1.wav')[::-1].copy()
    snare_roll = fx(V, 'Percussion/Snare2-rollSN_v5_rr1_Sum.wav')
    gong_scrape = fx(V, 'Percussion/gongscrape_mf.wav')
    sus_hit = fx(V, 'Percussion/susCymb1-hit_fff_rr1.wav')

    def riser(t_end, length, x, gain_db, pan=0.0, busname='fx'):
        env = np.abs(x).mean(axis=1)
        k = int(0.02 * SR)
        sm = np.convolve(env, np.ones(k) / k, mode='same')
        peak = int(np.argmax(sm))
        st = max(0, peak - int(length * SR))
        seg = x[st:peak + int(0.05 * SR)].copy()
        fl = min(len(seg), int(0.25 * SR))
        seg[:fl] *= np.linspace(0, 1, fl)[:, None] ** 2
        place(busname, seg, t_end - (peak - st) / SR, gain=db(gain_db), pan=pan)

    def heart(t, who, g=-6.0, v=1.0, sound=True):
        """一记心跳（lub-dub）。A 在左、音色低；B 在右、略高（次中音鼓手击）。"""
        if sound:
            if who == 'A':
                place('drums', B['taiko_h'].render(3), t, gain=db(g), pan=PAN_A)
                place('drums', B['taiko_h'].render(2), t + 0.22, gain=db(g - 5), pan=PAN_A)
                place('drums', B['bd_mute'].render(3), t, gain=db(g - 4), pan=PAN_A * 0.5)
            else:
                place('drums', B['taiko_h'].render(2), t, gain=db(g - 1), pan=PAN_B)
                place('drums', B['tomL'].render(2), t + 0.005, gain=db(g - 7), pan=PAN_B)
                place('drums', B['taiko_h'].render(1), t + 0.2, gain=db(g - 6), pan=PAN_B)
        ev('w' + who.lower(), t, v)          # wa / wb：从光 A / 光 B 发出一圈波
        ev('heart', t, v, who=who)

    # ============ 1–4：孤光（0–8 s）
    play(B['cb_sus'], 'low', 'C2', 0.0, 8.6, 40, -6, pan=0.1, attack=2.5, release=2.0)
    play(B['vc_sus'], 'strL', 'C3', 0.3, 8.3, 40, -9, pan=0.25, attack=2.8, release=2.0)
    play(B['vc_sus'], 'strL', 'G3', 2.2, 4.0, 40, -12, pan=0.3, attack=2.6, release=1.6)
    play(B['vc_sus'], 'strL', 'Ab3', 4.2, 2.0, 40, -12, pan=0.3, attack=1.2, release=1.2)
    play(B['vc_sus'], 'strL', 'G3', 6.0, 2.4, 40, -12, pan=0.3, attack=0.8, release=1.6)
    play(B['vla_sus'], 'strL', 'Eb4', 3.8, 4.6, 40, -16, pan=-0.1, attack=2.4, release=2.0)
    # 钢琴独白：爱的动机（小六度上行）而后下落，停在 D——一个没有答案的问题
    pno = [('G4', T(1, 0.5), 1.0, 60), ('Eb5', T(1, 1.5), 2.5, 58), ('D5', T(2, 0), 1.0, 54), ('C5', T(2, 1), 1.0, 52),
           ('Ab4', T(2, 2), 2.0, 54), ('G4', T(3, 0), 1.0, 52), ('Bb4', T(3, 1), 1.0, 52), ('Eb5', T(3, 2), 2.0, 56),
           ('D5', T(4, 0), 1.5, 52), ('C5', T(4, 1.5), 0.5, 48), ('D5', T(4, 2), 2.0, 50)]
    for nm, t, d, v in pno:
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.6, v, -12, pan=PAN_A * 0.5, release=2.2)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, d * BEAT + 0.6, v - 14, -22, pan=PAN_A * 0.4, release=2.2)
        ev('piano', t, v / 64.0, note=nm, who='A')
    for k in range(6):
        t = 2.0 + k * 1.0
        heart(t, 'A', g=-11 + k * 0.6, v=0.7 + 0.05 * k)
    riser(T(5, 0), 2.2, cym_cresc_short, -13, pan=0.35)
    play(B['timp_roll'], 'timp', 'C3', T(4, 0), 2.0, 45, -18, attack=1.6, release=0.1)

    # ============ 5–12：相遇 → 太近（8–24 s）
    ev('igniteB', T(5, 0), 1.0)
    for k, p in enumerate(['G5', 'C6', 'Eb6', 'G6']):
        play(B['harp'], 'harp', p, T(5, 0) + k * 0.06, 1.5, 80, -12, pan=PAN_B, release=1.5)
    play(B['glock'], 'glock', 'G6', T(5, 0), 1.0, 70, -14, pan=PAN_B, release=1.8)
    # 心跳 A：每 1 s（第 1、3 拍）；心跳 B：每 0.75 s，相位错开 → 3 : 4 交错（不同频）
    for k in range(8):
        heart(8.0 + k * 1.0, 'A', g=-9, v=0.8)
    tb = 8.375
    while tb < 15.9:
        heart(tb, 'B', g=-10, v=0.8)
        tb += 0.75
    # 第二个声部：小提琴回应钢琴（第 5–6 小节）
    for nm, t, d in (('C5', T(5, 1), 1), ('Eb5', T(5, 2), 2), ('D5', T(6, 0), 1), ('C5', T(6, 1), 1), ('Ab4', T(6, 2), 2)):
        play(B['vln_sus'], 'strL', nm, t, d * BEAT + 0.1, 72, -12, pan=PAN_B, players=2, attack=0.25, release=0.6)
        ev('voiceB', t, 0.8, note=nm, dur=d * BEAT)
    for nm, t, d in (('G4', T(5, 0.5), 0.5), ('Eb5', T(5, 1), 1.0), ('D5', T(6, 2), 1.0), ('Eb5', T(6, 3), 1.0)):
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.5, 52, -13, pan=PAN_A * 0.5, release=1.8)
        ev('piano', t, 0.7, note=nm, who='A')

    for bar in range(5, 13):
        ch = CH[CHORD_OF_BAR[bar]]
        t0 = T(bar)
        prog = (bar - 5) / 7.0
        root2 = nearest(ch['root'], 40)
        acc = [118, 68, 76, 112, 66, 78, 110, 84]
        for e in range(8):
            v = int(min(127, acc[e] * (0.6 + 0.4 * prog)))
            p = root2 + (12 if (bar >= 9 and e == 6) else 0)
            play(B['vc_spic'], 'strS', p + 12, t0 + e * 0.25, 0.22, v, -11 + 5 * prog, pan=0.3, players=2, release=0.18)
            play(B['cb_spic'], 'low', p, t0 + e * 0.25, 0.22, v, -11 + 4 * prog, pan=0.2, release=0.2)
        if bar >= 9:
            tones = sorted(nearest(x, 62) for x in ch['tones'])
            pat = [0, 1, 2, 1, 0, 1, 2, 1]
            for e in range(8):
                v = [104, 70, 82, 70, 100, 70, 84, 74][e]
                play(B['vla_spic'], 'strS', tones[pat[e]], t0 + e * 0.25, 0.2, v, -13 + 4 * prog, pan=-0.2, players=2,
                     release=0.16)
        tones = sorted(nearest(x, 57) for x in ch['tones'])
        for k, p in enumerate(tones):
            play(B['hn_sus'], 'brass', p, t0 + 0.02 * k, BAR - 0.05, 50 if bar < 9 else 80, -16 + 5 * prog,
                 pan=-0.25 + 0.15 * k, players=2, attack=0.35, release=0.4)
        if bar >= 9:
            play(B['tb_sus'], 'brassL', nearest(ch['root'], 46), t0, BAR - 0.05, 85, -13 + 4 * prog, pan=0.1, players=2,
                 attack=0.2, release=0.4)
            play(B['tu_sus'], 'brassL', nearest(ch['root'], 34), t0, BAR - 0.05, 80, -15 + 4 * prog, pan=0.05,
                 attack=0.2, release=0.4)
        if bar >= 11:
            top = nearest(ch['tones'][1], 76)
            play(B['vln_trem'], 'strL', top, t0, BAR, 72, -14, pan=-0.4, players=2, attack=0.5, release=0.5)
        if bar < 9:
            # 相遇段：民族大鼓轻击，跟着心跳 A 的第 1 拍
            place('drums', B['taiko'].render(5), human(t0, 0.003), gain=db(-9 + 3 * prog), pan=PAN_A * 0.5)
            ev('hit', t0, 0.5 + 0.3 * prog, inst='taiko')
        else:
            # 太近：A 的鼓型（四分音符，左）与 B 的鼓型（附点八分，右）互相顶撞
            for s in (0, 4, 8, 12):
                place('drums', B['taiko'].render(6 if s in (0, 8) else 5), human(t0 + s * S16, 0.003),
                      gain=db(-7.5 + 2 * prog), pan=PAN_A * 0.6)
                ev('wa', t0 + s * S16, 0.8 if s in (0, 8) else 0.55)
                ev('hit', t0 + s * S16, 0.75 if s in (0, 8) else 0.5, inst='taiko')
            for s in (3, 9, 15):
                place('drums', B['taiko_m'].render(5 + (s == 9)), human(t0 + s * S16, 0.003), gain=db(-10.5 + 2 * prog),
                      pan=PAN_B * 0.7)
                ev('wb', t0 + s * S16, 0.65)
            place('drums', B['bd'].render(6), human(t0, 0.002), gain=db(-8))
            for s in (4, 12):
                place('drums', B['snare'].render(3), human(t0 + s * S16, 0.004), gain=db(-14 + 4 * prog), pan=-0.1)
                ev('snare', t0 + s * S16, 0.4)
            place('timp', B['timp'].render(nearest(ch['root'], 43), 90)[0], human(t0, 0.003), gain=db(-8))
            ev('timp', t0, 0.6)
            # 每一拍半一次“遮挡”：两束光交会，一束挡住另一束（第 1、3 拍；第 12 小节留给渐强）
            if bar < 12:
                for b0 in (1.0, 3.0):
                    t = T(bar, b0)
                    play(B['hn_stac'], 'brass', nearest(ch['tones'][0], 57), t, 0.35, 96, -13, pan=0.0, players=2)
                    play(B['tb_stac'], 'brassL', nearest(ch['root'], 45), t, 0.35, 96, -14, pan=0.1)
                    ev('eclipse', t, 1.0)
        if bar == 8:
            for s in range(12, 16):
                place('drums', (B['tomH'] if s % 2 else B['tomL']).render(5 + (s - 12) // 2), human(t0 + s * S16, 0.003),
                      gain=db(-10 + (s - 12)), pan=0.2 if s % 2 else -0.2)
    # 三连重击：12 / 13 / 14 s（多巴胺 · 催产素 · 加压素）
    for k, (t, root, top) in enumerate(((T(7, 0), 'Eb2', 'G5'), (T(7, 2), 'Eb2', 'Bb5'), (T(8, 0), 'Bb1', 'D6'))):
        place('drums', B['taiko_m'].render(7), t, gain=db(-2))
        place('drums', B['bd'].render(7), t, gain=db(-6))
        place('timp', B['timp'].render(nearest(root[:-1], 43), 110)[0], t, gain=db(-4))
        play(B['tb_stac'], 'brassL', n(root) + 12, t, 0.5, 110, -5, players=2)
        play(B['hn_stac'], 'brass', n(top) - 24, t, 0.5, 110, -6, players=2)
        play(B['glock'], 'glock', top, t, 1.2, 100, -10, pan=(-0.4, 0.0, 0.4)[k], release=1.6)
        ev('word', t, 1.0, idx=k)
    # 第 12 小节：定音鼓 8 分音符渐强 + 吊镲渐强 + 军鼓滚奏 → 碰撞
    for e in range(8):
        place('timp', B['timp'].render(n('G2'), 70 + e * 7)[0], human(T(12, e * 0.5), 0.003), gain=db(-16 + e * 1.0))
        ev('timp', T(12, e * 0.5), 0.3 + e * 0.08)
    riser(T(13, 0), 3.0, cym_cresc_med, -12, pan=-0.2)
    riser(T(13, 0), 2.0, snare_roll, -16, pan=0.1, busname='drums')
    play(B['timp_roll'], 'timp', 'G2', T(12, 0), 2.0, 110, -16, attack=1.8, release=0.05)

    # ============ 13：碰撞（24 s）
    t13 = T(13, 0)
    for p in ('C2', 'C3', 'G3'):
        play(B['tb_sus'], 'brassL', p, t13, 1.6, 120, -5.5, players=2, release=0.9)
    for p in ('C4', 'Eb4', 'G4'):
        play(B['hn_sus'], 'brass', p, t13, 1.6, 120, -6.5, players=2, release=0.9)
    play(B['tu_sus'], 'brassL', 'C2', t13, 1.6, 120, -6.5, release=0.9)
    play(B['tp_sus'], 'brass', 'C5', t13, 1.2, 120, -9.5, players=2, release=0.9)
    for p in ('C3', 'G3'):
        play(B['vc_trem'], 'strL', p, t13, 2.5, 110, -8.5, players=2, release=1.0)
    play(B['vln_trem'], 'strL', 'C5', t13, 2.5, 110, -11.5, players=2, release=1.0)
    place('drums', B['taiko'].render(8), t13, gain=db(-2.5))
    place('drums', B['bd'].render(8), t13, gain=db(-4.5))
    place('timp', B['timp'].render(n('C3'), 127)[0], t13, gain=db(-3.5))
    place('cym', B['crash'].render(8), t13, gain=db(-6.5), pan=-0.3)
    place('cym', B['gong'].render(8), t13, gain=db(-8.5), pan=0.3)
    ev('impact', t13, 1.0)
    ev('crash', t13, 1.0)

    # ============ 14–15：远离（26–30 s）
    play(B['vc_trem'], 'strL', 'Ab2', T(14, 0), 2.1, 60, -12, pan=0.25, attack=0.4, release=0.8)
    play(B['vc_trem'], 'strL', 'G2', T(15, 0), 2.0, 50, -14, pan=0.25, attack=0.3, release=1.2)
    play(B['cb_sus'], 'low', 'Ab1', T(14, 0), 2.1, 50, -10, attack=0.4, release=0.6)
    play(B['cb_sus'], 'low', 'G1', T(15, 0), 2.0, 45, -12, attack=0.3, release=1.5)
    play(B['vln_sus'], 'strL', 'G5', T(13, 2), 4.0, 40, -18, pan=-0.4, attack=1.0, release=2.0)
    # 钢琴：左手（A）与右手（B）各说各的，越来越远
    pno2 = [('Eb5', T(14, 0), 1.0, 'A'), ('D5', T(14, 1), 1.0, 'A'), ('C5', T(14, 2), 2.0, 'A'),
            ('G5', T(14, 2.5), 1.5, 'B'), ('B4', T(15, 0), 1.5, 'A'), ('C5', T(15, 1.5), 0.5, 'A'), ('D5', T(15, 2), 2.0, 'A'),
            ('F5', T(15, 0.5), 2.5, 'B')]
    for nm, t, d, who in pno2:
        pan = PAN_A * 0.6 if who == 'A' else PAN_B * 0.6
        play(B['piano'], 'piano', nm, t, d * BEAT + 0.5, 54, -11, pan=pan, release=2.0)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, d * BEAT + 0.5, 40, -22, pan=pan, release=2.0)
        ev('piano', t, 0.8, note=nm, who=who)
    for t in (26.0, 27.15, 28.45):
        heart(t, 'A', g=-9, v=0.75)
    for t in (26.6, 28.0, 29.45):
        heart(t, 'B', g=-10, v=0.7)
    place('fx', gong_scrape * 0.6, T(13, 2), gain=db(-14), pan=0.4)

    # ============ 16：静默（30–32 s）——两颗心各跳一次，仍不同步 → 推进
    ev('silence', T(16, 0), 1.0)
    heart(30.0, 'A', g=-8, v=0.6)
    heart(30.62, 'B', g=-9, v=0.6)
    L = int(1.05 * SR)
    place('fx', crash_rev[-L:], T(17, 0) - 1.05, gain=db(-5), pan=-0.15)
    riser(T(17, 0), 1.0, snare_roll, -8, pan=0.15, busname='drums')
    play(B['timp_roll'], 'timp', 'G2', T(16, 2.0), 1.0, 115, -8, attack=0.9, release=0.02)
    for s in range(8, 16):
        place('drums', B['snare'].render(5 + (s - 8) // 3), human(T(16, s * 0.25), 0.002), gain=db(-16 + (s - 8) * 1.5),
              pan=0.05)
    ev('riser', T(16, 2.0), 1.0)

    # ============ 17–24：相干（32–48 s）
    theme_D = {   # 爱的动机：圆号（实际音高再低八度），长号低八度加厚
        17: [('G4', 0, 1), ('Eb5', 1, 3)],
        18: [('D5', 0, 1), ('C5', 1, 1), ('Ab4', 2, 2)],
        19: [('G4', 0, 1), ('Bb4', 1, 1), ('Eb5', 2, 2)],
        20: [('D5', 0, 2), ('C5', 2, 1), ('Bb4', 3, 1)],
        21: [('G4', 0, 1), ('Eb5', 1, 3)],
        22: [('F5', 0, 1), ('Eb5', 1, 1), ('C5', 2, 2)],
        23: [('D5', 0, 1), ('Eb5', 1, 1), ('F5', 2, 2)],
        24: [('G5', 0, 2), ('F5', 2, 1), ('D5', 3, 1)],
    }
    theme_E = {   # 升华：小号领奏
        25: [('C5', 0, 1), ('Ab5', 1, 3)],
        26: [('G5', 0, 1), ('F5', 1, 1), ('D5', 2, 2)],
        27: [('Eb5', 0, 1), ('F5', 1, 1), ('G5', 2, 2)],
        28: [('Bb5', 0, 2), ('G5', 2, 1), ('Eb5', 3, 1)],
        29: [('C5', 0, 1), ('Ab5', 1, 3)],
        30: [('G5', 0, 1), ('Ab5', 1, 1), ('Bb5', 2, 2)],
    }

    for bar in range(17, 31):
        t0 = T(bar)
        chn = CHORD_OF_BAR[bar]
        ch = CH[chn]
        E = bar >= 25
        if bar in theme_D:
            for nm, b0, d in theme_D[bar]:
                t = T(bar, b0)
                dur = d * BEAT
                p = n(nm) - 12
                play(B['hn_sus'], 'brass', p, t, dur - 0.02, 118, 1.5, pan=-0.15, players=3, attack=0.015, release=0.22,
                     legato=True)
                play(B['tb_sus'], 'brassL', p - 12, t, dur - 0.02, 118, -2.5, pan=0.15, players=2, attack=0.015,
                     release=0.22, legato=True)
                ev('theme', t, 1.0, dur=dur, note=nm)
                if bar >= 21:
                    # 第二个声部：小提琴在上方和弦音上同行（两个声部同频）
                    h = harmony_above(n(nm), chn)
                    play(B['vln_sus'], 'strL', h, t, dur - 0.02, 112, -5.5, pan=PAN_B * 0.8, players=2, attack=0.03,
                         release=0.25, legato=True)
                    play(B['tp_sus'], 'brass', n(nm), t, dur - 0.02, 96, -10, pan=-0.3, players=2, attack=0.015,
                         release=0.2, legato=True)
                    ev('theme2', t, 1.0, dur=dur, note=nm)
        if bar in theme_E:
            for nm, b0, d in theme_E[bar]:
                t = T(bar, b0)
                dur = d * BEAT
                play(B['tp_sus'], 'brass', nm, t, dur - 0.02, 120, -2.5, pan=-0.25, players=3, attack=0.015,
                     release=0.25, legato=True)
                play(B['hn_sus'], 'brass', n(nm) - 12, t, dur - 0.02, 116, -3.5, pan=0.1, players=3, attack=0.015,
                     release=0.22, legato=True)
                play(B['tb_sus'], 'brassL', n(nm) - 24, t, dur - 0.02, 112, -6, pan=0.15, players=2, attack=0.015,
                     release=0.22, legato=True)
                h = harmony_above(n(nm), chn) - 12
                play(B['vln_sus'], 'strL', h, t, dur - 0.02, 108, -7, pan=PAN_B * 0.8, players=2, attack=0.03,
                     release=0.3, legato=True)
                ev('theme', t, 1.0, dur=dur, note=nm)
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
            play(B['vla_sus'], 'strL', nearest(ch['tones'][1], 69), t0, BAR, 90, -10, pan=0.0, players=2, attack=0.2,
                 release=0.5)
            if bar >= 26:
                gl = sorted([nearest(x, 86) for x in ch['tones']] + [nearest(ch['tones'][0], 98)])
                for e in range(8):
                    p = gl[[0, 2, 1, 3, 2, 1, 3, 2][e]]
                    tt = t0 + e * 0.25
                    play(B['glock'], 'glock', p, tt, 0.6, 90 + 20 * (e % 2 == 0), -6, pan=O.rng.uniform(-0.6, 0.6),
                         release=1.4)
                    ev('star', tt, 1.0 if e % 2 == 0 else 0.6, pitch=p)
        else:
            for x in ch['tones']:
                play(B['vc_sus'], 'strL', nearest(x, 52), t0, BAR, 100, -11, pan=0.35, attack=0.1, release=0.4)

        taiko_steps = {0: 8, 6: 6, 8: 7, 11: 6, 14: 5}
        for s, lv in taiko_steps.items():
            place('drums', B['taiko'].render(lv), human(t0 + s * S16, 0.002), gain=db(-1 if s in (0, 8) else -4))
            v = 1.0 if s == 0 else (0.8 if s == 8 else 0.55)
            ev('hit', t0 + s * S16, v, inst='taiko')
            ev('wab', t0 + s * S16, v)      # 相干：两束光同时发出一圈波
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

    # 相干起点（32 s）：两颗心在同一拍落下
    place('cym', B['gong'].render(8), T(17, 0), gain=db(-4), pan=0.2)
    place('cym', sus_hit, T(17, 0), gain=db(-8), pan=-0.2)
    place('drums', B['taiko_m'].render(8), T(17, 0), gain=db(0))
    place('drums', B['taiko_h'].render(4), T(17, 0), gain=db(-4), pan=PAN_A)
    place('drums', B['taiko_h'].render(4), T(17, 0) + 0.003, gain=db(-4), pan=PAN_B)
    for p in ('C2', 'C3'):
        play(B['tb_sus'], 'brassL', p, T(17, 0), 1.2, 125, -2, players=2, release=0.8)
    place('timp', B['timp'].render(n('C3'), 127)[0], T(17, 0), gain=db(0))
    ev('drop', T(17, 0), 1.0)
    ev('heart', T(17, 0), 1.0, who='AB')
    # 47–48 s：竖琴上行刮奏 + 吊镲渐强，送入升华段
    gl_notes = [n(x) for x in ('C4', 'Eb4', 'G4', 'Ab4', 'C5', 'Eb5', 'G5', 'Ab5', 'C6', 'Eb6')]
    for k, p in enumerate(gl_notes):
        play(B['harp'], 'harp', p, T(24, 2.5) + k * 0.1, 1.2, 100, -6, pan=-0.3 + 0.06 * k, release=1.2)
    riser(T(25, 0), 1.6, cym_cresc_short, -7, pan=-0.25)
    ev('lift', T(25, 0), 1.0)
    # 49.4 s：两只手相握——钟琴双音
    for p, pan in (('C6', PAN_A), ('G6', PAN_B)):
        play(B['glock'], 'glock', p, 49.5, 1.2, 100, -8, pan=pan, release=2.0)
    ev('join', 49.5, 1.0)

    # ============ 31–32：四记重击（60 / 61 / 62 / 63 s）
    hits = [(T(31, 0), 'Fm'), (T(31, 2), 'Ab'), (T(32, 0), 'Bb'), (T(32, 2), 'G')]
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
        ev('wab', t, 1.0)
        tones = sorted(nearest(x, 74) for x in ch['tones'])
        for s in range(4, 8):
            play(B['vln_spic'], 'strS', tones[s % 3], t + s * S16, 0.1, 80 + 8 * (s - 4), -9, pan=-0.3, players=2)
            play(B['vc_spic'], 'strS', nearest(ch['root'], 50), t + s * S16, 0.1, 80 + 8 * (s - 4), -8, pan=0.3)
    riser(T(33, 0), 2.0, snare_roll, -6, pan=0.1, busname='drums')
    riser(T(33, 0), 2.0, cym_cresc_med, -6, pan=-0.2)
    play(B['timp_roll'], 'timp', 'G2', T(32, 2), 1.0, 120, -6, attack=0.6, release=0.02)

    # ============ 33：终章（64 s）—— C 大调全奏
    tf = T(33, 0)
    hold = 4.2
    for p in ('C4', 'E4', 'G4', 'C5'):
        play(B['hn_sus'], 'brass', p, tf, hold, 125, -2.5, players=3, attack=0.01, release=2.2)
    for p in ('G4', 'C5', 'E5', 'G5'):
        play(B['tp_sus'], 'brass', p, tf, hold - 0.4, 120, -5, players=2, attack=0.01, release=2.0)
    for p in ('C3', 'G3', 'E3'):
        play(B['tb_sus'], 'brassL', p, tf, hold, 125, -4, players=2, attack=0.01, release=2.2)
    play(B['tu_sus'], 'brassL', 'C2', tf, hold, 125, -3, attack=0.01, release=2.4)
    for p in ('C5', 'E5', 'G5', 'C6'):
        play(B['vln_sus'], 'strL', p, tf, hold + 1.0, 120, -6, pan=-0.4, players=2, attack=0.02, release=2.5)
    for p in ('E4', 'G4'):
        play(B['vla_sus'], 'strL', p, tf, hold + 1.0, 115, -7, players=2, attack=0.02, release=2.5)
    for p in ('C3', 'G3'):
        play(B['vc_sus'], 'strL', p, tf, hold + 1.0, 115, -5, pan=0.35, players=2, attack=0.02, release=2.5)
    play(B['cb_sus'], 'low', 'C2', tf, hold + 1.0, 110, -4, attack=0.02, release=2.6)
    place('drums', B['taiko'].render(8), tf, gain=db(0))
    place('drums', B['taiko_m'].render(8), tf + 0.003, gain=db(-2))
    place('drums', B['bd'].render(8), tf, gain=db(-1))
    place('timp', B['timp'].render(n('C3'), 127)[0], tf, gain=db(-1))
    play(B['timp_roll'], 'timp', 'C3', tf + 0.05, 3.0, 110, -10, attack=0.05, release=2.0)
    place('cym', B['gong'].render(8), tf, gain=db(-3), pan=0.15)
    place('cym', B['crash'].render(8), tf, gain=db(-4), pan=-0.35)
    place('cym', B['crash'].render(8), tf + 0.012, gain=db(-6), pan=0.35)
    ev('final', tf, 1.0)
    ev('crash', tf, 1.0)
    ev('wab', tf, 1.0)
    for k, p in enumerate(['C4', 'E4', 'G4', 'C5', 'E5', 'G5', 'C6']):
        play(B['harp'], 'harp', p, tf + 0.05 + k * 0.07, 2.0, 110, -5, pan=-0.4 + 0.12 * k, release=2.5)
    # 钢琴尾声：开头那个没有答案的动机，现在两只手一起弹（G→E 的大六度，落在 C 大调）
    for nm, t, v, who in (('G4', T(35, 1.0), 56, 'A'), ('E5', T(35, 1.5), 54, 'A'), ('C5', T(35, 1.5), 50, 'B'),
                          ('G5', T(36, 0.0), 46, 'B'), ('C6', T(36, 0.0), 46, 'A')):
        pan = PAN_A * 0.5 if who == 'A' else PAN_B * 0.5
        play(B['piano'], 'piano', nm, t, 2.5, v, -9, pan=pan, release=3.5)
        play(B['piano'], 'piano', n(nm) - 12, t + 0.004, 2.5, v - 12, -20, pan=pan, release=3.5)
        ev('piano', t, 0.8, note=nm, who=who)
    play(B['vln_sus'], 'strL', 'G5', T(35, 0), 3.5, 45, -16, pan=-0.3, attack=1.2, release=2.5)
    play(B['vc_sus'], 'strL', 'C3', T(35, 0), 3.5, 45, -14, pan=0.3, attack=1.2, release=2.5)


if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__)
        sys.exit(1)
    V, S, OUT, EVJ = sys.argv[1:5]
    B = O.load_banks(V, S)
    write_score(B, V)
    MIX = dict(O.DEFAULT_MIX)
    MIX['drums'] = (5.5, 0.20)      # 鼓组略收，减轻限幅器压力
    O.finish(OUT, EVJ, mix=MIX, target_lufs=-13.0)
