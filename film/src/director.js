// 导演：给定配乐时间 T，算出镜头、光束、各粒子系统与后期的全部参数（纯函数，可任意定格）
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3, v3lerp } from './util.js';

export const BASE_Y = -18;     // 坠落终点 / 蓝焰旋涡底部

export function emberPos(T) {
  let x = 0.05 * Math.sin(T * 0.7), y = 0.12 * Math.sin(T * 1.3), z = 0;
  if (T >= 16) {
    const k = prog(T, 16, 24);
    x += (0.45 * noise1(T * 1.7, 1) + 0.3) * k;
    y += 0.3 * noise1(T * 2.1, 2) * k;
    z += 0.2 * noise1(T * 1.3, 3) * k;
  }
  if (T >= 24) {
    const u = prog(T, 24, 30);
    const f = easeInOut(u);
    const x24 = 0.05 * Math.sin(24 * 0.7) + 0.45 * noise1(24 * 1.7, 1) + 0.3;
    x = lerp(x24, 0, f) + 0.25 * Math.sin(u * 5) * (1 - u);
    y = lerp(0.12 * Math.sin(24 * 1.3), BASE_Y, f) + 0.1 * Math.sin(T * 1.3) * (1 - u);
    z = 0;
  }
  if (T >= 30) {
    x = 0;
    y = BASE_Y + 0.05 * Math.sin(T * 2.0);
    z = 0;
  }
  return v3(x, y, z);
}

// 风（尘埃 / 风暴）速度，单位 / 秒
export function windVel(T) {
  const storm = win(T, 15.5, 18.5, 24.5, 27.5);
  const gust = 1 + 0.5 * noise1(T * 0.9, 9);
  return v3(0.08 + 3.2 * storm * gust, 0.03 + 0.4 * storm * noise1(T * 0.7, 4), 0.02 + 0.8 * storm * noise1(T * 0.5, 5));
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

// 镜头
export function camera(T, portrait) {
  const shake = (amp, f, s = 0) => v3(noise1(T * f, 11 + s) * amp, noise1(T * f, 23 + s) * amp, noise1(T * f, 37 + s) * amp * 0.5);
  let pos, tgt, fov = portrait ? 62 : 40, roll = 0;
  const e = emberPos(T);
  const p0end = v3(0.4 * Math.sin(0.8), 0.6 - 8 * 0.03, 13 - 8 * 0.18);
  if (T < 8) {
    pos = v3(0.4 * Math.sin(T * 0.1), 0.6 - T * 0.03, 13 - T * 0.18);
    tgt = v3(0, 0.6 - T * 0.05, 0);
  } else if (T < 16) {
    const k = easeInOut(prog(T, 8, 16));
    pos = v3lerp(p0end, v3(1.6, 0.5, 8.8), k);
    tgt = v3lerp(v3(0, 0.2, 0), v3(e.x, e.y + 0.15, e.z), sstep(8, 10, T));
  } else if (T < 24) {
    const k = easeInOut(prog(T, 16, 24));
    pos = v3lerp(v3(1.6, 0.5, 8.8), v3(-1.2, 0.3, 7.2), k);
    const s = shake(0.05 + 0.14 * prog(T, 16, 24), 2.3);
    pos = v3(pos.x + s.x, pos.y + s.y, pos.z + s.z);
    tgt = v3(e.x * 0.7, e.y + 0.1, e.z);
    roll = 0.03 * noise1(T * 0.8, 5) * prog(T, 16, 24);
  } else if (T < 30) {
    const u = prog(T, 24, 30);
    const el = emberPos(T - 0.3);
    const off = v3lerp(v3(-1.45, 0.3, 7.2), v3(0.4, 1.5, 6.0), easeInOut(u));
    pos = v3(el.x + off.x, el.y + off.y, el.z + off.z);
    const s = shake(0.12 * (1 - u), 2.0);
    pos = v3(pos.x + s.x, pos.y + s.y, pos.z + s.z);
    tgt = v3(e.x, e.y, e.z);
    roll = 0.06 * Math.sin(u * 3) * (1 - u);
  } else if (T < 32) {
    const u = prog(T, 30, 32);
    const offA = v3(0.4, 1.5, 6.0), offB = v3(0, 0.3, 4.2);
    const off = v3lerp(offA, offB, easeOut(prog(T, 30, 31.2)));
    pos = v3(e.x + off.x, e.y + off.y, e.z + off.z - u * 0.4);
    const s = shake(0.04 * sstep(31, 32, T), 9.0);
    pos = v3(pos.x + s.x, pos.y + s.y, pos.z + s.z);
    tgt = v3(e.x, e.y + 0.05, e.z);
  } else {
    // 32 s 起：爆发后被推开，再绕蓝焰旋涡上升
    const b = emberPos(32);
    const kick = easeOut(prog(T, 32, 33.2));
    const p5 = v3(b.x, b.y + lerp(0.3, 3.0, kick), b.z + lerp(3.8, 13.5, kick));
    const th = (T - 34) * 0.16 + (T > 44 ? Math.pow(T - 44, 2) * 0.05 : 0);
    let R = 16 - clamp(T - 34, 0, 10) * 0.25;
    let cy = BASE_Y + 4 + clamp(T - 34, 0, 10) * 1.5;
    if (T > 44) {
      const u = prog(T, 44, 48);
      cy += 36 * Math.pow(u, 1.6);
      R = lerp(R, 12.5, easeInOut(u));
      fov = lerp(fov, portrait ? 74 : 56, easeInOut(u));
    }
    const p6 = v3(R * Math.sin(th), cy, R * Math.cos(th));
    const k6 = sstep(33.4, 34.8, T);
    pos = v3lerp(p5, p6, k6);
    const ty = T > 44 ? cy + lerp(2, 4, easeInOut(prog(T, 44, 47.2))) + 14 * easeInOut(prog(T, 47.3, 48.6)) : cy + 2;
    tgt = v3lerp(v3(b.x, b.y + 0.5 + kick * 3, b.z), v3(0, ty, 0), k6);
    const s = shake(0.35 * Math.exp(-(T - 32) * 2.2) + 0.03, 7.0);
    pos = v3(pos.x + s.x, pos.y + s.y, pos.z + s.z);
    roll = T > 44 ? 0.12 * Math.sin((T - 44) * 0.9) * prog(T, 44, 47) : 0;
  }
  return { pos, tgt, fov, roll };
}

// 光束：主光自上方斜射入，12/13 s 两束侧光出现；14 s 起叶片阴影扫过；风暴中闪烁；坠落时熄灭
export function beams(T, music) {
  const storm = win(T, 16, 18, 23.5, 25.5);
  const flick = (s) => 1 - storm * 0.55 * (0.5 + 0.5 * noise1(T * 9.0, s)) - storm * 0.3 * (noise1(T * 23.0, s + 1) > 0.55 ? 1 : 0);
  const out = sstep(24.0, 27.5, T);
  const ign = music.pulse('word', T, 0.35);
  const shadowAmt = sstep(10, 14, T) * 0.8 + storm * 0.2;
  const rot = T * 0.25 + sstep(12, 30, T) * (T - 12) * 0.9;
  const list = [
    { o: v3(-5, 17, -3), to: v3(0.6, -2.5, 0.8), r: 0.95, I: sstep(0.3, 3.2, T) * 0.95 * flick(1) * (1 - out) * (1 - 0.35 * sstep(14, 14.3, T) * (1 - storm)), sh: shadowAmt, rot, blades: 5, bars: 0.0 },
    { o: v3(8.5, 16, -7), to: v3(-0.6, -3, 0), r: 0.7, I: sstep(12.0, 12.25, T) * (0.75 + ign * 0.6) * flick(3) * (1 - out), sh: shadowAmt * 0.8, rot: -rot * 1.3, blades: 3, bars: 0.5 },
    { o: v3(-10, 15, 4), to: v3(1.2, -3, -1.6), r: 0.6, I: sstep(13.0, 13.25, T) * (0.65 + ign * 0.5) * flick(5) * (1 - out), sh: shadowAmt * 0.9, rot: rot * 0.8 + 1.0, blades: 4, bars: 0.35 },
  ];
  return list.map((b) => {
    const d = v3(b.to.x - b.o.x, b.to.y - b.o.y, b.to.z - b.o.z);
    const L = Math.hypot(d.x, d.y, d.z);
    return { ...b, d: v3(d.x / L, d.y / L, d.z / L) };
  });
}

// 火种亮度：8 s 点燃 → 风暴中摇曳 → 坠落渐暗 → 静默中几乎熄灭 → 31–32 s 聚能
export function flame(T, music) {
  if (T < 7.95) return { I: 0, scale: 1, spark: 0, wind: 0, light: 0 };
  const birth = sstep(7.95, 8.35, T);
  const heart = music.pulse('heart', T, 0.25);
  const hit = music.pulse('hit', T, 0.18);
  let I = birth * (0.9 + 0.25 * heart + 0.2 * hit);
  let scale = 1.0;
  let spark = 0.35 * birth;
  const storm = win(T, 16, 18, 23.5, 25);
  const wind = storm * (1.3 + 0.6 * noise1(T * 2.0, 7));
  spark += storm * 1.2;
  if (T > 24) {
    const u = prog(T, 24, 29.8);
    I *= lerp(1, 0.14, Math.pow(u, 0.8));
    scale = lerp(1, 0.6, u);
    spark *= 1 - u * 0.8;
  }
  if (T > 30) {
    I = 0.1 + 0.25 * heart;
    scale = 0.55;
    spark = 0.05;
  }
  if (T > 31) {
    const u = prog(T, 31, 32);
    I = lerp(I, 2.6, Math.pow(u, 2.2));
    scale = lerp(0.55, 1.25, Math.pow(u, 2));
    spark = lerp(0.05, 1.5, u * u);
  }
  if (T >= 32) {
    I = 0;
    spark = 0;
  }
  return { I, scale, spark, wind, light: I };
}

// 后期与全局
export function look(T, music, portrait) {
  const flash = 0.18 * Math.exp(-Math.max(0, T - 8) / 0.3) * (T >= 8 ? 1 : 0)
    + 0.3 * Math.exp(-Math.max(0, T - 24) / 0.15) * (T >= 24 ? 1 : 0)
    + 1.0 * Math.exp(-Math.max(0, T - 32) / 0.12) * (T >= 32 ? 1 : 0)
    + 0.14 * music.pulse('big', T, 0.1)
    + 1.1 * Math.exp(-Math.max(0, T - 64) / 0.16) * (T >= 64 ? 1 : 0)
    + 0.12 * music.pulse('word', T, 0.18)
    + 0.05 * music.pulse('crash', T, 0.3) * sstep(32, 34, T);
  const fade = sstep(0.0, 1.2, T) * (1 - sstep(70.6, 72.0, T));
  return { flash, fade, bloom: 0.85 + 0.25 * win(T, 32, 34, 47, 49), exposure: 1.0, threshold: 0.5 };
}
