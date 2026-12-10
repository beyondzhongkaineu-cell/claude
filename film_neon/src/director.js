// 导演：给定配乐时间 T，算出镜头、光束、各元素的光与后期参数（纯函数，可任意定格）
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3, v3lerp } from './util.js';

export const FLOOR_Y = -0.62;
// 四个“工位”：碳焰、氢焰（本生灯）与氩管、氖管（放电管）
export const P = {
  C: v3(-3.0, -0.55, 0.0),
  H: v3(-1.0, -0.55, 0.15),
  Ar: v3(1.0, 0.25, 0.0),
  Ne: v3(3.0, 0.25, 0.0),
};
export const TUBE_LEN = 1.6;
export const T_MICRO0 = 26.6, T_MICRO1 = 27.4;   // 进入管内的交叉淡化

const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);

export class Integrator {
  constructor(fn, T1 = 73, dt = 1 / 240) {
    this.dt = dt;
    this.tab = [v3()];
    let acc = v3();
    for (let t = 0; t < T1; t += dt) {
      const v = fn(t + dt / 2);
      acc = v3(acc.x + v.x * dt, acc.y + v.y * dt, acc.z + v.z * dt);
      this.tab.push(acc);
    }
  }
  at(T) {
    const x = Math.max(0, T / this.dt);
    const i = Math.min(this.tab.length - 2, Math.floor(x));
    return v3lerp(this.tab[i], this.tab[i + 1], x - i);
  }
}

export function windVel(T) {
  const surge = Math.exp(-Math.max(0, T - 24) / 0.8) * (T >= 24 ? 1 : 0);
  return v3(0.05 + 2.2 * surge, 0.04 + 0.4 * surge, 0.02);
}

const shakeAt = (T, amp, f, s = 0) => v3(noise1(T * f, 11 + s) * amp, noise1(T * f, 23 + s) * amp, noise1(T * f, 37 + s) * amp * 0.5);

// ---------------------------------------------------------------- 宏观镜头（台面与等离子球）
export function camera(T, portrait) {
  let pos, tgt, fov = portrait ? 62 : 40, roll = 0;
  const C = P.C, H = P.H, Ne = P.Ne;
  const back = portrait ? (T < 31 ? 1.28 : 1.55) : 1.0;   // 竖屏把镜头拉远一些（台面段少拉一点，元素不至于太小）
  if (T < 8) {
    pos = v3(-2.4 + 0.25 * Math.sin(T * 0.12), 0.35 - T * 0.01, (7.4 - T * 0.13) * back);
    tgt = v3(-3.0 + 0.05 * T, 0.25 - 0.3 * sstep(5.5, 8.0, T), 0);
  } else if (T < 12) {
    const k = easeInOut(prog(T, 8, 12));
    const p8 = v3(-2.4 + 0.25 * Math.sin(8 * 0.12), 0.27, (7.4 - 8 * 0.13) * back);
    pos = v3lerp(p8, v3(-1.7, 0.3, 5.7 * back), k);
    tgt = v3lerp(v3(-2.6, -0.05, 0), v3(-2.05, -0.15, 0), k);
  } else if (T < 16) {
    const k = easeInOut(prog(T, 12, 16));
    pos = v3lerp(v3(-1.7, 0.3, 5.7 * back), v3(0.0, 0.8, 8.4 * back), k);
    tgt = v3lerp(v3(-2.05, -0.15, 0), v3(0.2, -0.1, 0), k);
  } else if (T < 24) {
    const k1 = easeInOut(prog(T, 16, 20.5));
    const k2 = easeIn(prog(T, 20.5, 24));
    const pa = v3lerp(v3(0.0, 0.8, 8.4 * back), add(Ne, v3(1.0, 0.25, 3.3 * back)), k1);
    pos = v3lerp(pa, add(Ne, v3(0.45, 0.05, 1.9 * back)), k2);
    tgt = v3lerp(v3(0.2, -0.1, 0), add(Ne, v3(-0.1, -0.08, 0)), easeInOut(prog(T, 16, 20)));
    const s = shakeAt(T, 0.006 + 0.03 * prog(T, 20, 24), 6.0);
    pos = add(pos, s);
  } else if (T < 28) {
    // 电涌后推进灯管
    const u = easeIn(prog(T, 24.3, 27.2));
    pos = v3lerp(add(Ne, v3(0.45, 0.05, 1.9 * back)), add(Ne, v3(0.02, 0.02, 0.16)), u);
    tgt = add(Ne, v3(0, 0.02, 0));
    const s = shakeAt(T, 0.12 * Math.exp(-(T - 24) * 2.0), 9.0, 3);
    pos = add(pos, s);
  } else if (T < 32) {
    pos = add(Ne, v3(0.02, 0.02, 0.16));
    tgt = add(Ne, v3(0, 0.02, 0));
  } else {
    // 32 s 起：爆发把镜头推开，再绕等离子球上升
    const kick = easeOut(prog(T, 32, 33.4));
    const p5 = add(Ne, v3(0.0, lerp(0.1, 1.2, kick), lerp(1.2, 9.0, kick) * back));
    const th = (T - 33.5) * 0.13 + (T > 41 ? Math.pow(T - 41, 2) * 0.012 : 0);
    let R = (14.5 - clamp(T - 34, 0, 10) * 0.35) * back;
    let cy = 0.6 + clamp(T - 34, 0, 13) * 0.32;
    const p6 = add(Ne, v3(R * Math.sin(th), cy, R * Math.cos(th)));
    const k6 = sstep(33.0, 35.0, T);
    pos = v3lerp(p5, p6, k6);
    let ty = 0.25 + 0.6 * k6;
    if (T > 46.8) ty += 14 * easeIn(prog(T, 46.8, 48.2));
    if (portrait) ty -= 3.2 * win(T, 32.0, 32.8, 43.0, 44.5);   // 竖屏：把等离子核心抬到“它发光”上方
    tgt = add(Ne, v3(0, ty, 0));
    const s = shakeAt(T, 0.3 * Math.exp(-(T - 32) * 2.2) + 0.015, 7.0);
    pos = add(pos, s);
    roll = 0.05 * Math.sin((T - 32) * 0.35) * sstep(34, 38, T);
    if (T > 40) fov = lerp(fov, portrait ? 70 : 48, easeInOut(prog(T, 40, 47)));
  }
  return { pos, tgt, fov, roll };
}

// ---------------------------------------------------------------- 管内微观镜头（26.6–32.1 s）
export function microCamera(T, portrait) {
  const u = prog(T, 26.6, 32);
  const z = lerp(9.5, 5.0, easeOut(u)) - 0.8 * easeIn(prog(T, 31.0, 32.0));
  const s = shakeAt(T, 0.04 + 0.12 * Math.pow(prog(T, 31.0, 32.0), 2), 8.0, 5);
  return { pos: v3(s.x, s.y + 0.2, z), tgt: v3(0, 0, 0), fov: portrait ? 66 : 46, roll: 0.04 * Math.sin(T * 0.4) };
}

// ---------------------------------------------------------------- 开场的“白光狭缝”：一束白光落在碳焰的位置
export function beams(T) {
  const I = sstep(0.2, 3.0, T) * (1 - sstep(7.2, 8.05, T));
  const r = lerp(0.42, 0.12, easeIn(prog(T, 6.6, 8.0)));
  const o = v3(-4.0, 10, -2.8), to = v3(-3.0, -0.6, 0.0);
  const d = v3(to.x - o.x, to.y - o.y, to.z - o.z);
  const L = Math.hypot(d.x, d.y, d.z);
  return [{ o, d: v3(d.x / L, d.y / L, d.z / L), r, I: I * 1.1, sh: 0.0, rot: 0, blades: 5, bars: 0.0 }];
}

// ---------------------------------------------------------------- 各元素的光
export function elements(T, music) {
  const word = (k, tau = 0.25) => music.pulse('word', T, tau, (e) => e.idx === k);
  const heart = music.pulse('heart', T, 0.25);
  const hit = music.pulse('hit', T, 0.18);
  const out = {};
  // 碳焰：8 s 点燃；12 s 重击闪耀；24 s 电涌后被吹斜、离开画面
  {
    const birth = sstep(7.98, 8.35, T);
    let I = birth * (0.95 + 0.15 * heart + 0.18 * hit) * (1 + 1.3 * word(0));
    const surge = Math.exp(-Math.max(0, T - 24) / 0.6) * (T >= 24 ? 1 : 0);
    out.C = { I, scale: 1.15 * (1 + 0.25 * word(0)), spark: birth * (0.35 + 1.2 * word(0) + 1.2 * surge), wind: 1.2 * surge, light: I };
  }
  // 氢焰：10 s 点燃（几乎看不见的淡蓝）；13 s 重击
  {
    const birth = sstep(9.98, 10.4, T);
    const I = birth * (0.9 + 0.15 * hit) * (1 + 1.6 * word(1));
    const surge = Math.exp(-Math.max(0, T - 24) / 0.6) * (T >= 24 ? 1 : 0);
    out.H = { I, scale: 1.05 * (1 + 0.25 * word(1)), spark: 0, wind: 1.2 * surge, light: I * 0.6 };
  }
  // 氩管：14 s 启辉（霓虹灯式闪两下再常亮）
  {
    const dt = T - 14.0;
    let on = 0;
    if (dt >= 0) on = dt < 0.3 ? [1, 0, 0.6, 0, 1, 1][Math.floor(dt / 0.05)] || 1 : 1;
    const I = on * (1.0 + 0.1 * Math.sin(T * 50) + 1.5 * Math.exp(-Math.max(dt, 0) / 0.2) * (dt >= 0 ? 1 : 0));
    out.Ar = { I, elec: on * 0.6, light: I * 0.8 };
  }
  // 氖管：16–24 s 黑着；18 s 起电极蓄电、管内细小电弧；24 s 电涌闪三下又熄灭
  {
    const charge = sstep(18, 24, T);
    const snare = music.pulse('snare', T, 0.12);
    let I = 0;
    const dt = T - 24.0;
    if (dt >= 0 && dt < 0.75) {
      const pat = [1, 1, 0, 0, 0.8, 0.8, 0, 0, 0, 0.5, 0.5, 0, 0, 0.25, 0];
      I = (pat[Math.floor(dt / 0.05)] || 0) * 2.2;
    }
    out.Ne = { I, elec: (dt < 0 ? charge * (0.4 + 0.6 * snare) : Math.exp(-dt / 0.5)), charge, snare, light: I };
  }
  return out;
}

// ---------------------------------------------------------------- 管内微观世界参数
export function micro(T, music) {
  const flow = T < 27.3 ? lerp(0.15, 0.3, prog(T, 26.6, 27.3)) : T < 30 ? lerp(0.3, 0.75, prog(T, 27.3, 29.5)) * (1 - sstep(29.6, 30.0, T)) : T < 31 ? 0.003 : lerp(0.05, 1.0, Math.pow(prog(T, 31, 32), 1.5));
  let exc = T < 30 ? lerp(0.02, 0.08, prog(T, 27.3, 29.8)) : T < 31 ? 0 : Math.pow(prog(T, 31, 31.95), 2.2);
  return {
    atomI: sstep(26.6, 27.4, T) * (1 - 0.6 * win(T, 30.0, 30.2, 30.9, 31.1)),
    flow, exc, speed: T < 31 ? 12 : lerp(12, 40, prog(T, 31, 32)),
    conv: easeIn(prog(T, 31.45, 32.0)),
  };
}

// ---------------------------------------------------------------- 后期与全局
export function look(T, music, portrait) {
  const ne = [1.0, 0.45, 0.22];
  const flashes = [];
  const fl = (t0, k, tau, c) => { if (T >= t0) flashes.push([k * Math.exp(-(T - t0) / tau), c]); };
  fl(8.0, 0.22, 0.25, [1.0, 0.6, 0.25]);
  fl(24.0, 0.45, 0.12, [0.85, 0.9, 1.0]);
  fl(32.0, 0.75, 0.09, [1.0, 0.7, 0.5]);
  fl(64.0, 0.9, 0.16, [1.0, 0.55, 0.32]);
  let flash = 0, fc = [0, 0, 0];
  for (const [k, c] of flashes) {
    flash += k;
    fc = fc.map((v, i) => v + c[i] * k);
  }
  // 四记重击：各自的元素色闪光
  const bigCols = [[1.0, 0.62, 0.25], [0.55, 0.7, 1.0], [0.7, 0.45, 1.0], [1.0, 0.35, 0.15]];
  for (const e of music.list('big')) {
    if (T < e.t || T > e.t + 1) continue;
    const k = 0.18 * Math.exp(-(T - e.t) / 0.1);
    flash += k;
    fc = fc.map((v, i) => v + bigCols[e.idx][i] * k);
  }
  const w = 0.1 * music.pulse('word', T, 0.18);
  flash += w;
  fc = fc.map((v) => v + w);
  const colr = flash > 1e-4 ? fc.map((v) => v / flash) : [1, 1, 1];
  const fade = sstep(0.0, 1.2, T) * (1 - sstep(70.6, 72.0, T));
  const dip = T >= 31.9 ? 0.45 * Math.exp(-Math.max(0, T - 32.0) / 0.35) : 0;
  return { flash, flashC: colr, fade, bloom: 0.9 + 0.2 * win(T, 32, 34, 46, 48), exposure: 1.0 - dip, threshold: 0.45 };
}
