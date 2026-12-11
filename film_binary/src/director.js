// 导演：给定配乐时间 T，算出镜头、光束、两颗星、双螺旋与后期的全部参数（纯函数，可任意定格）
// 《双星 BINARY》：两粒光相遇（8–14 s）→ 环绕与碰撞（14–24 s）→ 被冲散、越走越远（24–31 s）
//                → 奔向彼此（31–32 s）→ 绕共同的中心旋转上升成双螺旋（32–48 s）→ 星空与人（48–72 s）
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3, v3lerp } from './util.js';

const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a, k) => v3(a.x * k, a.y * k, a.z * k);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);
const norm = (a) => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

export const MEET = v3(0, 0, 0);      // 32 s 相遇点 = 双螺旋底部 = 共同的中心

// 风（尘埃 / 风暴）速度，单位 / 秒
export function windVel(T) {
  const storm = win(T, 15.5, 18.5, 23.5, 26.0);
  const gust = 1 + 0.5 * noise1(T * 0.9, 9);
  return v3(0.08 + 3.0 * storm * gust, 0.03 + 0.4 * storm * noise1(T * 0.7, 4), 0.02 + 0.8 * storm * noise1(T * 0.5, 5));
}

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

// ---------------------------------------------------------------- 两颗星
// 环绕角速度（弧度 / 秒）：14 s 碰撞后开始绕行，风暴里更快更乱，24 s 被冲散后迅速停下
function omega(T) {
  if (T < 14.2) return 0;
  let w = 2.6 * sstep(14.2, 15.0, T);
  const storm = win(T, 16, 18, 23.5, 24.0);
  w += storm * (1.4 + 1.2 * noise1(T * 0.9, 41));
  if (T > 24) w *= Math.exp(-(T - 24) / 0.35);
  return w;
}
const THETA = new Integrator((t) => v3(omega(t), 0, 0), 33);
const theta = (T) => THETA.at(T).x;

function frame(portrait) {
  const d1 = norm(portrait ? v3(0.42, -0.86, -0.22) : v3(1, -0.1, -0.25));
  const e2 = norm(sub(v3(0, 0.38, 1), mul(d1, dot(v3(0, 0.38, 1), d1))));
  const sep = norm(portrait ? v3(0.22, 1, 0.0) : v3(1, 0.07, 0.0));
  return { d1, e2, sep };
}

// 两颗星的相对方向 u（A 在 C − u·r/2，B 在 C + u·r/2）与间距 r
function rel(T, portrait) {
  const { d1, e2, sep } = frame(portrait);
  const th = theta(Math.min(T, 32));
  const uo = add(mul(d1, Math.cos(th)), mul(e2, Math.sin(th)));
  const th24 = theta(24);
  const u24 = add(mul(d1, Math.cos(th24)), mul(e2, Math.sin(th24)));
  const sg = dot(u24, sep) >= 0 ? 1 : -1;
  let u = uo;
  if (T > 24) u = norm(v3lerp(uo, mul(sep, sg), easeInOut(prog(T, 24, 25.6))));
  const r0 = portrait ? 3.3 : 3.0;
  let r;
  if (T < 14.5) {
    const s = 0.1 * sstep(10.2, 12, T) + 0.27 * easeOut(prog(T, 12, 12.5)) + 0.3 * easeOut(prog(T, 13, 13.5)) + 0.33 * easeOut(prog(T, 14, 14.5));
    r = lerp(r0, 0.42, s);
  } else {
    const storm = win(T, 16, 18, 23.0, 24.0);
    r = 0.42 + 0.2 * sstep(14.5, 15.6, T) + storm * (0.32 * noise1(T * 1.4, 43) + 0.12 * Math.sin(T * 5.3));
    r = Math.max(0.16, r);
  }
  if (T > 24) {
    const rMax = portrait ? 8.0 : 11.0;
    const r24 = 0.62;
    r = lerp(r24, rMax, 1 - Math.exp(-(T - 24) / 1.5)) + 0.12 * Math.max(0, T - 30);
  }
  if (T > 31) {
    const rr = (portrait ? 8.0 : 11.0) * (1 - Math.exp(-7 / 1.5)) + 0.12;
    r = rr * (1 - easeIn(prog(T, 31, 32)));
  }
  return { u, r };
}

export function pairCenter(T) {
  const storm = win(T, 16, 18, 23.5, 25);
  return v3(0.35 * noise1(T * 0.6, 51) * storm + 0.04 * Math.sin(T * 0.5), 0.2 * noise1(T * 0.8, 52) * storm + 0.05 * Math.sin(T * 0.37) * (1 - sstep(30, 32, T)), 0);
}

// 两颗星的位置（T < 32）
export function stars(T, portrait) {
  const C = pairCenter(T);
  const { u, r } = rel(T, portrait);
  let A = sub(C, mul(u, r / 2));
  let B = add(C, mul(u, r / 2));
  const bob = (1 - sstep(13, 14.5, T)) + sstep(24, 26, T) * (1 - sstep(31, 31.6, T));
  A = add(A, mul(v3(Math.sin(T * 0.7), Math.sin(T * 1.1) * 0.8, 0), 0.06 * bob));
  B = add(B, mul(v3(Math.sin(T * 0.6 + 2), Math.sin(T * 0.9 + 1) * 0.8, 0), 0.06 * bob));
  return { A, B, C, r, u };
}

// 两颗星的亮度：A 8 s 点亮、B 10 s 点亮；心跳让各自的光跳动；分离时变暗；静默中只剩微光；31–32 s 聚能
export function starLight(T, music) {
  const pre = (who) => 0.16 * music.pulse('heart', T, 0.22, (e) => e.who === who) * (T < 7.95 ? 1 : 0);
  const hb = (who) => music.pulse('heart', T, 0.25, (e) => e.who === who || e.who === 'both');
  const hit = music.pulse('hit', T, 0.18);
  const word = music.pulse('word', T, 0.3);
  const bA = sstep(7.95, 8.3, T), bB = sstep(9.95, 10.3, T);
  let IA = bA * (0.9 + 0.3 * hb('a') + 0.18 * hit + 0.25 * word) + pre('a');
  let IB = bB * (0.85 + 0.3 * hb('b') + 0.18 * hit + 0.25 * word) + pre('b');
  let scale = 1.0 - 0.3 * win(T, 13.6, 14.4, 23.6, 24.4), spark = 0.25 * bA;
  const close = win(T, 13.6, 14.4, 23.6, 24.4);
  IA *= 1 - 0.3 * close;
  IB *= 1 - 0.3 * close;
  const storm = win(T, 16, 18, 23.5, 25);
  const wind = storm * (1.1 + 0.6 * noise1(T * 2.0, 7));
  spark += storm * 0.9 + 0.8 * Math.exp(-Math.max(0, T - 14) / 0.35) * (T >= 14 ? 1 : 0);
  if (T > 24) {
    const u = prog(T, 24.3, 29.8);
    IA = lerp(1, 0.26, Math.pow(u, 0.8)) * (0.9 + 0.5 * hb('a'));
    IB = lerp(1, 0.18, Math.pow(u, 0.7)) * (0.9 + 0.5 * hb('b'));
    scale = lerp(0.7 + 0.3 * sstep(24, 24.6, T), 0.7, u);
    spark *= 1 - u * 0.85;
  }
  if (T > 30) {
    IA = IB = 0.12 + 0.5 * hb('a');
    scale = 0.65;
    spark = 0.03;
  }
  if (T > 31) {
    const u = prog(T, 31, 32);
    IA = IB = lerp(IA, 2.2, Math.pow(u, 2.0));
    scale = lerp(0.65, 1.2, u * u);
    spark = lerp(0.03, 1.4, u * u);
  }
  if (T >= 32) { IA = IB = 0; spark = 0; }
  return { IA, IB, scale, spark, wind, storm };
}

// 引力线亮度：12 s “心动”时出现；分离时被拉细、闪烁；静默中只剩一丝；31 s 起两颗星沿线奔向彼此
export function threadLook(T, music) {
  if (T < 11.95 || T >= 32) return { I: 0, W: 0.02, rush: 0 };
  let I = 0.085 * sstep(11.95, 12.4, T);
  I *= 1 - 0.55 * sstep(14, 15, T) * (1 - sstep(23.8, 24.4, T));
  if (T > 24) {
    const u = prog(T, 24.2, 30);
    I = lerp(0.3, 0.07, Math.pow(u, 0.6));
    I *= 1 - 0.35 * sstep(27.3, 28, T) * (0.5 + 0.5 * Math.sin(T * 19.0) * Math.sin(T * 6.1));
  }
  if (T > 30) I = 0.06 + 0.25 * music.pulse('heart', T, 0.4);
  let rush = 0;
  if (T > 31) {
    rush = easeIn(prog(T, 31, 32));
    I = lerp(I, 0.9, Math.pow(prog(T, 31, 32), 0.7));
  }
  return { I, W: T > 24 ? 0.035 : 0.045, rush };
}

// ---------------------------------------------------------------- 双螺旋（32–49 s）
export function helixH(T) {
  return 18 * easeOut(prog(T, 32, 35.2)) + 1.6 * Math.max(0, T - 35.2) + 40 * Math.pow(prog(T, 44, 48), 2.0);
}
export function helixTheta(T) {
  const t = Math.max(0, T - 32);
  return 1.35 * t + 0.9 * Math.pow(Math.max(0, T - 44), 2) + 0.6;
}
export function helixR(T) {
  return 2.2 + 1.0 * prog(T, 32, 46);
}
export function helixHeads(T) {
  const H = helixH(T), th = helixTheta(T), R = helixR(T);
  return [v3(MEET.x + Math.cos(th) * R, MEET.y + H, MEET.z + Math.sin(th) * R), v3(MEET.x - Math.cos(th) * R, MEET.y + H, MEET.z - Math.sin(th) * R)];
}

// ---------------------------------------------------------------- 镜头
export function camera(T, portrait) {
  const shake = (amp, f, s = 0) => v3(noise1(T * f, 11 + s) * amp, noise1(T * f, 23 + s) * amp, noise1(T * f, 37 + s) * amp * 0.5);
  let pos, tgt, fov = portrait ? 62 : 40, roll = 0;
  const C = pairCenter(T);
  const p0end = v3(0.4 * Math.sin(0.8), 0.6 - 8 * 0.03, 13 - 8 * 0.18);
  if (T < 8) {
    pos = v3(0.4 * Math.sin(T * 0.1), 0.6 - T * 0.03, 13 - T * 0.18);
    tgt = v3(0, 0.6 - T * 0.05, 0);
  } else if (T < 14.5) {
    const k = easeInOut(prog(T, 8, 14.5));
    pos = v3lerp(p0end, portrait ? v3(0.9, 0.5, 8.6) : v3(1.2, 0.45, 6.8), k);
    tgt = v3lerp(v3(0, 0.2, 0), v3(C.x, C.y + 0.05, C.z), sstep(8, 11, T));
  } else if (T < 24) {
    const k = easeInOut(prog(T, 14.5, 24));
    const P1 = portrait ? v3(0.9, 0.5, 8.6) : v3(1.2, 0.45, 6.8);
    const P2 = portrait ? v3(-0.8, 0.35, 6.2) : v3(-1.0, 0.3, 5.0);
    pos = add(v3lerp(P1, P2, k), v3(C.x * 0.6, C.y * 0.6, 0));
    const s = shake(0.04 + 0.12 * win(T, 16, 18, 23, 24), 2.3);
    pos = add(pos, s);
    tgt = v3(C.x * 0.8, C.y + 0.05, C.z);
    roll = 0.03 * noise1(T * 0.8, 5) * win(T, 16, 18, 23, 24);
  } else if (T < 31) {
    const u = easeOut(prog(T, 24, 30.5));
    const P2 = portrait ? v3(-0.8, 0.35, 6.2) : v3(-1.0, 0.3, 5.0);
    const P3 = portrait ? v3(0.3, 1.2, 17.5) : v3(0.2, 1.4, 15.5);
    pos = v3lerp(P2, P3, u);
    pos = add(pos, shake(0.14 * Math.exp(-(T - 24) * 1.5), 6.0));
    tgt = v3(0, lerp(0.1, portrait ? -1.9 : 0.1, easeInOut(prog(T, 24, 26))), 0);
    roll = 0.05 * Math.sin(prog(T, 24, 27) * 3) * (1 - prog(T, 24, 27));
  } else if (T < 32) {
    const u = prog(T, 31, 32);
    const P3 = portrait ? v3(0.3, 1.2, 17.5) : v3(0.2, 1.4, 15.5);
    const P4 = v3(0.0, 0.35, 4.3);
    pos = v3lerp(P3, P4, easeIn(u) * 0.85 + u * 0.15);
    pos = add(pos, shake(0.05 * sstep(31.4, 32, T), 9.0));
    tgt = v3(0, lerp(portrait ? -1.9 : 0.1, 0.05, easeInOut(u)), 0);
  } else {
    // 32 s 起：爆发后被推开，再绕双螺旋上升（44 s 起加速“起飞”）
    const b = MEET;
    const kick = easeOut(prog(T, 32, 33.2));
    const p5 = v3(b.x, b.y + lerp(0.35, 2.4, kick), b.z + lerp(4.3, 13.0, kick));
    const H = helixH(T);
    const th = (T - 34) * 0.2 + (T > 44 ? Math.pow(T - 44, 2) * 0.06 : 0);
    let R = (portrait ? 16.5 : 14.5) - clamp(T - 34, 0, 10) * 0.2;
    let cy = Math.max(1.8, H - 4.5);
    if (T > 44) {
      const u = prog(T, 44, 48);
      R = lerp(R, portrait ? 14 : 12.5, easeInOut(u));
      fov = lerp(fov, portrait ? 74 : 56, easeInOut(u));
    }
    const p6 = v3(R * Math.sin(th), cy, R * Math.cos(th));
    const k6 = sstep(33.2, 34.8, T);
    pos = v3lerp(p5, p6, k6);
    const ty = Math.max(2.4, H - 1.2) + 16 * easeInOut(prog(T, 47.2, 48.6));
    tgt = v3lerp(v3(b.x, b.y + 0.5 + kick * 2.5, b.z), v3(0, ty, 0), k6);
    pos = add(pos, shake(0.32 * Math.exp(-(T - 32) * 2.2) + 0.03, 7.0));
    roll = T > 44 ? 0.12 * Math.sin((T - 44) * 0.9) * prog(T, 44, 47) : 0;
  }
  return { pos, tgt, fov, roll };
}

// 光束：主光自上方斜射入；12 / 13 s 两束侧光随“心动 · 靠近”亮起；14 s 起叶片阴影扫过；风暴中闪烁；分离时熄灭
export function beams(T, music) {
  const storm = win(T, 16, 18, 23.5, 25.5);
  const flick = (s) => 1 - storm * 0.55 * (0.5 + 0.5 * noise1(T * 9.0, s)) - storm * 0.3 * (noise1(T * 23.0, s + 1) > 0.55 ? 1 : 0);
  const out = sstep(24.0, 27.5, T);
  const ign = music.pulse('word', T, 0.35);
  const shadowAmt = sstep(10, 14, T) * 0.8 + storm * 0.2;
  const rot = T * 0.25 + sstep(12, 30, T) * (T - 12) * 0.9;
  const list = [
    { o: v3(-5, 17, -3), to: v3(0.4, -2.5, 0.6), r: 0.95, I: sstep(0.3, 3.2, T) * 0.95 * flick(1) * (1 - out) * (1 - 0.35 * sstep(14, 14.3, T) * (1 - storm)), sh: shadowAmt, rot, blades: 5, bars: 0.0 },
    { o: v3(8.5, 16, -7), to: v3(1.0, -3, 0), r: 0.7, I: sstep(12.0, 12.25, T) * (0.72 + ign * 0.6) * flick(3) * (1 - out), sh: shadowAmt * 0.8, rot: -rot * 1.3, blades: 3, bars: 0.5 },
    { o: v3(-10, 15, 4), to: v3(-0.8, -3, -1.6), r: 0.6, I: sstep(13.0, 13.25, T) * (0.62 + ign * 0.5) * flick(5) * (1 - out), sh: shadowAmt * 0.9, rot: rot * 0.8 + 1.0, blades: 4, bars: 0.35 },
  ];
  return list.map((b) => {
    const d = v3(b.to.x - b.o.x, b.to.y - b.o.y, b.to.z - b.o.z);
    const L = Math.hypot(d.x, d.y, d.z);
    return { ...b, d: v3(d.x / L, d.y / L, d.z / L) };
  });
}

// 后期与全局
export function look(T, music, portrait) {
  const ex = (t0, a, tau) => (T >= t0 ? a * Math.exp(-(T - t0) / tau) : 0);
  const flash = ex(8, 0.16, 0.3) + ex(10, 0.13, 0.3) + ex(14, 0.2, 0.18) + ex(24, 0.3, 0.15) + ex(32, 1.0, 0.12)
    + 0.14 * music.pulse('big', T, 0.1)
    + ex(64, 1.1, 0.16)
    + 0.1 * music.pulse('word', T, 0.18)
    + 0.05 * music.pulse('crash', T, 0.3) * sstep(32, 34, T);
  const fade = sstep(0.0, 1.2, T) * (1 - sstep(70.6, 72.0, T));
  return { flash, fade, bloom: 0.85 + 0.25 * win(T, 32, 34, 47, 49), exposure: 1.0, threshold: 0.5 };
}
