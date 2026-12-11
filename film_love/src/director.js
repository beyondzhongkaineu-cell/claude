// 导演：《相干 COHERENCE》——给定配乐时间 T，算出两束光的位置、镜头、光海参数与后期（纯函数，可任意定格）
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3, v3lerp } from './util.js';

export const LH = 1.2;            // 光悬在光海上方的高度
const TAU = Math.PI * 2;
const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a, k) => v3(a.x * k, a.y * k, a.z * k);
const len = (a) => Math.hypot(a.x, a.y, a.z);

// 风暴段的环绕平面：与镜头视线对齐，交会时一束光正好挡在另一束前面
const STORM_OFF = v3(-1.4, 1.4, 6.8);
const SW = (() => { const l = Math.hypot(STORM_OFF.x, STORM_OFF.z); return v3(-STORM_OFF.x / l, 0, -STORM_OFF.z / l); })();  // 视线（水平）
const SU = v3(-SW.z, 0, SW.x);    // 画面右方（水平）
const PITCH = STORM_OFF.y / Math.hypot(STORM_OFF.x, STORM_OFF.z);   // 镜头俯角的斜率：远处那束光要低一点才会正好被挡住

const A0 = v3(0, LH, 0);
const AF = v3(-9.5, LH - 0.1, -3.5), BF = v3(9.5, LH - 0.1, -5.5);   // 渐行渐远的终点
const B0 = v3(7.0, LH + 0.25, -9);   // 点亮时就在画面里

// ---------- 8–14.5 s：相遇与靠近（12 / 13 / 14 s 三记重击各拉近一步）
function approach(T) {
  const drift = sstep(8, 12, T);
  const A = v3lerp(A0, v3(-1.0, LH, 0.3), drift);
  const Bd = v3lerp(B0, v3(7.4, LH + 0.15, -5.2), drift);
  const dir = sub(Bd, A);
  const d0 = len(dir);
  const u = mul(dir, 1 / d0);
  let d = d0;
  const steps = [[12.0, 6.6], [13.0, 4.6], [14.0, 3.3]];
  for (const [t, dd] of steps) d = lerp(d, dd, easeOut(prog(T, t, t + 0.5)));
  const B = add(A, mul(u, d));
  return { A, B };
}

// 风暴环绕角：在 14.5 s 与“靠近”衔接，16.5 / 17.5 / … / 21.5 s 交会（遮挡）
const TH = (() => {
  const { A, B } = approach(14.5);
  const s = sub(B, A);
  const th0 = Math.atan2(s.x * SW.x + s.z * SW.z, s.x * SU.x + s.z * SU.z);
  let delta = ((Math.PI / 2 - th0) % Math.PI + Math.PI) % Math.PI + Math.PI;
  const a = delta - Math.PI, b = (2 * Math.PI - delta) / 2;
  return { th0, a, b, r0: Math.hypot(s.x, s.z) };
})();
function stormTheta(T) {
  if (T <= 14.5) return TH.th0;
  if (T <= 16.5) {
    const x = T - 14.5;
    return TH.th0 + TH.a * x + TH.b * x * x / 2 * 1.0;
  }
  const t165 = TH.th0 + TH.a * 2 + TH.b * 2;
  if (T <= 22) return t165 + Math.PI * (T - 16.5);
  const t22 = t165 + Math.PI * 5.5;
  const x = T - 22;
  return t22 + Math.PI * x + Math.PI * 0.9 * x * x * x;   // 22–24 s 越转越快，撞在一起
}
function stormR(T) {
  if (T < 16) return lerp(TH.r0, 2.3, easeInOut(prog(T, 14.5, 16)));
  if (T < 22) return 2.3 + 0.35 * Math.sin((T - 16) * Math.PI * 0.5);
  return lerp(2.3, 0.18, Math.pow(prog(T, 22, 24), 1.3));
}
function stormM(T) {
  const { A, B } = approach(14.5);
  const m = mul(add(A, B), 0.5);
  const w = sstep(15, 18, T);
  return v3(m.x + 0.4 * noise1(T * 0.4, 3) * w, LH + 0.15 * noise1(T * 0.6, 4) * w, m.z + 0.3 * noise1(T * 0.35, 5) * w);
}
function orbitSep(T) {
  const th = stormTheta(T), r = stormR(T);
  return v3(r * (Math.cos(th) * SU.x + Math.sin(th) * SW.x), -PITCH * r * Math.sin(th), r * (Math.cos(th) * SU.z + Math.sin(th) * SW.z));
}

// ---------- 32 s 之后：相干的双星
const SEP_F = 7.0;
function binaryTheta(T) {
  if (T < 36) return 0;
  if (T < 44) return 0.3 * (T - 36);
  const x = T - 44;
  return 0.3 * 8 + 0.3 * x + 0.55 * x * x * x * 0.5;
}

// 两束光的位置（光 A 在左，光 B 在右）
export function lights(T) {
  let A, B;
  if (T < 8) {
    A = v3(0.04 * Math.sin(T * 0.7), LH + 0.06 * Math.sin(T * 1.1), 0);
    B = B0;
  } else if (T < 14.5) {
    ({ A, B } = approach(T));
  } else if (T < 24) {
    const k = sstep(14.5, 15.3, T);
    const s = orbitSep(T);
    const M = stormM(T);
    const ap = approach(Math.min(T, 15.3));
    const As = sub(M, mul(s, 0.5)), Bs = add(M, mul(s, 0.5));
    A = v3lerp(ap.A, As, k);
    B = v3lerp(ap.B, Bs, k);
  } else if (T < 32) {
    // 碰撞后弹开，越飘越远
    const M = stormM(24);
    const u = easeOut(prog(T, 24, 29.5));
    const Af = AF, Bf = BF;
    A = v3lerp(M, Af, u);
    B = v3lerp(M, Bf, u);
    const wob = 1 - u;
    A = add(A, v3(0.3 * noise1(T * 1.3, 7) * wob, 0.2 * noise1(T * 1.1, 8) * wob, 0));
    B = add(B, v3(0.3 * noise1(T * 1.2, 9) * wob, 0.2 * noise1(T * 1.4, 10) * wob, 0));
    A.y += 0.05 * Math.sin(T * 0.9);
    B.y += 0.05 * Math.sin(T * 0.8 + 1);
  } else {
    // 相干：先彼此靠近到“各自发光”的距离，再绕共同中心旋转，最后螺旋上升
    const Af = AF, Bf = BF;
    const u = easeInOut(prog(T, 32.4, 36.2));
    const th = binaryTheta(T);
    let sep = SEP_F, cy = LH;
    if (T > 44) {
      const x = prog(T, 44, 48);
      cy = LH + 46 * Math.pow(x, 2.1);
      sep = lerp(SEP_F - 0.6, 2.4, easeInOut(x));
    } else if (T > 36) sep = lerp(SEP_F, SEP_F - 0.6, prog(T, 36, 44));
    const h = sep / 2;
    const Ao = v3(-h * Math.cos(th), cy, -h * Math.sin(th));
    const Bo = v3(h * Math.cos(th), cy, h * Math.sin(th));
    A = v3lerp(Af, Ao, u);
    B = v3lerp(Bf, Bo, u);
    if (T < 36.5) {
      A.y += Math.sin(u * Math.PI) * 0.8;
      B.y += Math.sin(u * Math.PI) * 0.8;
    }
  }
  return { A, B, M: mul(add(A, B), 0.5) };
}

// ---------- 光海：两组连续波（角频率 ω、相位 φ）+ 由心跳 / 鼓点发出的波圈
export const WAVE_C = 2.4;        // 连续波的相速度（单位 / 秒）
function omegas(T) {
  // 32 s 前：两颗心不同频（A 1 Hz / B 1.33 Hz，风暴中各自加快）；32 s 后：同为 1 Hz（相干）
  if (T < 16) return [TAU * 1.0, TAU * 1.3333];
  if (T < 24) return [TAU * lerp(1.0, 2.0, sstep(16, 17, T)), TAU * lerp(1.3333, 2.6667, sstep(16, 17, T))];
  if (T < 32) return [TAU * lerp(2.0, 0.85, sstep(24, 26, T)), TAU * lerp(2.6667, 0.7, sstep(24, 26, T))];
  return [TAU * 1.0, TAU * 1.0];
}
export class PhaseTable {
  constructor(T1 = 73, dt = 1 / 240) {
    this.dt = dt;
    this.a = [0];
    this.b = [0];
    let pa = 0, pb = 0;
    for (let t = 0; t < T1; t += dt) {
      const [wa, wb] = omegas(t + dt / 2);
      pa += wa * dt;
      pb += wb * dt;
      this.a.push(pa);
      this.b.push(pb);
    }
  }
  at(T) {
    const x = Math.max(0, T / this.dt);
    const i = Math.min(this.a.length - 2, Math.floor(x)), f = x - i;
    const pa = lerp(this.a[i], this.a[i + 1], f);
    let pb = lerp(this.b[i], this.b[i + 1], f);
    if (T >= 32) pb = pa;                     // 同一拍落下：相位锁定
    const [wa, wb] = omegas(T);
    return { pa, pb, ka: wa / WAVE_C, kb: wb / WAVE_C };
  }
}

export function sea(T) {
  // 分开后波越来越弱；32 s 同拍落下时两组波一起回来
  const decay = T < 24 ? 1 : T < 32 ? lerp(1, 0.18, sstep(24, 28, T)) : lerp(0.18, 1, sstep(32, 32.6, T));
  const ampA = sstep(0.0, 1.5, T) * (T < 8 ? 0.35 : 1) * decay;
  const ampB = sstep(8.0, 9.2, T) * decay;
  let cont = 0.55 + 0.25 * win(T, 15, 17, 23, 24.5);      // 连续波的权重
  let I = 1.0;
  if (T >= 29.5 && T < 32) I = lerp(1, 0.22, sstep(29.5, 30.3, T));
  if (T >= 32) {
    cont = 1.0;
    I = 1.0 + 0.6 * Math.exp(-(T - 32) / 0.8);
  }
  const ac = T >= 32 ? 1.0 : 0.0;
  return {
    ampA: ampA * (T >= 32 ? 1.15 : 1), ampB: ampB * (T >= 32 ? 1.15 : 1), cont, I,
    height: T < 32 ? 0.12 : lerp(0.12, 0.3, sstep(32, 34, T)),
    coherent: ac,
    vis: T < 49.6,
    fade: 1 - sstep(47.6, 49.2, T),
    // 光膜增益：风暴里压暗（让“影”与灰烬做主角），32 s 后最亮
    film: (T < 8 ? 0.7 : T < 32 ? lerp(0.8, 0.22, win(T, 14.6, 16.2, 23.4, 25.5)) : 0.42) * (1 - sstep(44, 46.5, T)),
  };
}

// 光的亮度：A 从开头就在；B 在 8 s 点亮；风暴中闪烁；分开后渐暗；静默里几乎熄灭；32 s 同时爆亮
export function glow(T, music) {
  const hA = music.pulse('heart', T, 0.25, (e) => e.who === 'A' || e.who === 'AB') + music.pulse('wa', T, 0.16) * 0.5;
  const hB = music.pulse('heart', T, 0.25, (e) => e.who === 'B' || e.who === 'AB') + music.pulse('wb', T, 0.16) * 0.5;
  const hit = music.pulse(['hit', 'wab'], T, 0.18);
  let IA = sstep(0.2, 2.2, T) * (0.75 + 0.35 * hA);
  let IB = sstep(7.95, 8.25, T) * (0.75 + 0.35 * hB) + 1.2 * Math.exp(-Math.max(0, T - 8) / 0.3) * (T >= 7.95 ? 1 : 0);
  if (T > 24 && T < 32) {
    const u = prog(T, 24.4, 29.8);
    const k = lerp(1, 0.2, Math.pow(u, 0.8));
    IA *= k;
    IB *= k;
  }
  if (T >= 30 && T < 32) {
    IA = 0.12 + 0.3 * hA;
    IB = 0.12 + 0.3 * hB;
    const g = Math.pow(prog(T, 31.0, 32.0), 2.2);
    IA = lerp(IA, 2.4, g);
    IB = lerp(IB, 2.4, g);
  }
  if (T >= 32) {
    const base = 1.05 + 0.35 * hit + 1.3 * Math.exp(-(T - 32) / 0.3);
    IA = base;
    IB = base;
    if (T > 47.4) {
      const f = 1 - sstep(47.6, 48.3, T);
      IA *= f;
      IB *= f;
    }
  }
  const pulseA = T < 32 ? hA : hit, pulseB = T < 32 ? hB : hit;
  return { IA, IB, pulseA, pulseB };
}

// 镜头：目标点 + 偏移（偏移按关键帧平滑插值）
const OFF_KEYS = [
  [0.0, v3(0, 0.75, 9.6)],
  [7.6, v3(0, 0.45, 6.6)],
  [11.6, v3(-1.6, 3.4, 14.5)],
  [15.4, v3(-1.5, 1.6, 8.2)],
  [16.4, STORM_OFF],
  [22.0, STORM_OFF],
  [23.9, v3(-1.0, 1.1, 5.4)],
  [25.0, v3(-1.6, 3.0, 10.5)],
  [29.4, v3(0, 17, 15.5)],
  [31.9, v3(0, 25, 6.5)],
];
function keyed(keys, T) {
  if (T <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, a] = keys[i], [t1, b] = keys[i + 1];
    if (T <= t1) return v3lerp(a, b, easeInOut(prog(T, t0, t1)));
  }
  return keys[keys.length - 1][1];
}

export function camera(T, portrait) {
  const shake = (amp, f, s = 0) => v3(noise1(T * f, 11 + s) * amp, noise1(T * f, 23 + s) * amp, noise1(T * f, 37 + s) * amp * 0.5);
  let fov = portrait ? 62 : 40, roll = 0, pos, tgt;
  const L = lights(T);
  if (T < 32) {
    let target;
    const lowA = add(L.A, v3(0, -1.0, 0));    // 开场让光 A 落在文字上方，不压字
    if (T < 8) target = lowA;
    else if (T < 12) target = v3lerp(lowA, L.M, sstep(8.2, 11.2, T));
    else if (T < 24.2) target = L.M;
    else target = v3lerp(lights(24.2).M, v3(0, 0, -4), easeInOut(prog(T, 24.2, 29.4)));
    const off = keyed(OFF_KEYS, T);
    let o = off;
    if (portrait) o = v3(off.x * 0.85, off.y * 1.08, off.z * 1.02);
    pos = add(target, o);
    tgt = target;
    if (T > 15 && T < 24.6) {
      const s = shake(0.04 + 0.12 * prog(T, 16, 24), 2.3);
      pos = add(pos, s);
      roll = 0.03 * noise1(T * 0.8, 5) * prog(T, 16, 24);
    }
    if (T >= 24 && T < 25.5) pos = add(pos, shake(0.35 * Math.exp(-(T - 24) * 3), 8));
    if (T > 29.4) tgt = v3(0, 0, lerp(-4, -3, prog(T, 29.4, 32)));
  } else if (T < 44) {
    // 爆发：俯瞰干涉图样 → 下降到低空，绕双星缓缓旋转
    const kick = easeOut(prog(T, 32, 33.2));
    const top = v3(0, 25 + 4 * kick, 3.5 + 3.0 * kick);   // 与 32 s 之前的俯视机位无缝衔接（不跳帧）
    const phi = -0.55 + 0.09 * (T - 36);
    const R = lerp(15.5, 12.0, prog(T, 36, 44));
    const hy = lerp(6.8, 4.0, easeInOut(prog(T, 37, 41.5))) + 1.2 * sstep(41.5, 44, T);
    const low = v3(R * Math.sin(phi), hy, R * Math.cos(phi));
    const k = easeInOut(prog(T, 33.4, 37.2));
    pos = v3lerp(top, low, k);
    tgt = v3lerp(v3(0, 0, lerp(-3, -1.5, easeOut(prog(T, 32, 33.2)))), v3(0, 1.0, 0), k);
    pos = add(pos, shake(0.3 * Math.exp(-(T - 32) * 2.4) + 0.02, 6));
  } else {
    // 螺旋上升：镜头跟着两束光一起升起，仰望
    const x = prog(T, 44, 48);
    const phi = -0.55 + 0.09 * 8 + 0.25 * (T - 44);
    const R = lerp(12.0, 9.5, x);
    const M = L.M;
    const cy = lerp(4.0, M.y - 5.5, easeIn(Math.min(1, x * 1.15)));
    pos = v3(R * Math.sin(phi), Math.max(4.0, cy), R * Math.cos(phi));
    tgt = v3(0, lerp(1.0, M.y + 2.5, easeInOut(Math.min(1, x * 1.2))), 0);
    if (T > 47.2) tgt.y += 12 * easeInOut(prog(T, 47.2, 48.6));
    fov = lerp(fov, portrait ? 72 : 52, easeInOut(x));
    roll = 0.1 * Math.sin((T - 44) * 0.9) * x;
  }
  return { pos, tgt, fov, roll };
}

// 光束：两束各自的“聚光灯”——开头各在各的光里，相遇后熄灭
export function beams(T, music) {
  const L = lights(T);
  const out = 1 - sstep(14.0, 17.0, T);
  const mk = (p, o, r, I, rot) => {
    const d = sub(p, o);
    const l = len(d);
    return { o, d: mul(d, 1 / l), r, I, sh: 0.0, rot, blades: 5, bars: 0.0 };
  };
  const IA = sstep(0.3, 3.0, T) * 0.85 * out;
  const IB = sstep(8.0, 8.4, T) * 0.7 * out * (1 + 0.5 * music.pulse('igniteB', T, 0.4));
  const list = [];
  list.push(mk(add(L.A, v3(0, -2.2, 0)), add(L.A, v3(-4.5, 17, -3)), 0.9, IA, 0));
  if (T > 7.9) list.push(mk(add(L.B, v3(0, -2.2, 0)), add(L.B, v3(4.5, 17, -4)), 0.8, IB, 0));
  return list;
}

// 后期与全局
export function look(T, music, portrait) {
  const flash = 0.05 * Math.exp(-Math.max(0, T - 8) / 0.25) * (T >= 8 ? 1 : 0)
    + 0.2 * Math.exp(-Math.max(0, T - 24) / 0.14) * (T >= 24 ? 1 : 0)
    + 0.09 * Math.exp(-Math.max(0, T - 32) / 0.08) * (T >= 32 ? 1 : 0)
    + 0.14 * music.pulse('big', T, 0.1)
    + 0.09 * Math.exp(-Math.max(0, T - 64) / 0.08) * (T >= 64 ? 1 : 0)
    + 0.1 * music.pulse('word', T, 0.16)
    + 0.05 * music.pulse('eclipse', T, 0.12)
    + 0.05 * music.pulse('crash', T, 0.3) * sstep(32, 34, T);
  const fade = sstep(0.0, 1.2, T) * (1 - sstep(70.6, 72.0, T));
  return { flash, fade, bloom: 0.85 + 0.2 * win(T, 32, 34, 47, 49), exposure: 1.0, threshold: 0.5 };
}

// 两束光在屏幕上的遮挡程度（0–1）与谁在前
export function eclipseOrder(camPos, A, B) {
  const dA = len(sub(A, camPos)), dB = len(sub(B, camPos));
  return dA < dB ? 'A' : 'B';
}
