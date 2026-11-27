// 粒子形态：每个函数返回 Float32Array(N*4)，每个粒子 xyz + w。
// w ∈ [0,1)：属性值（颜色、脉冲相位）；w ≥ 2：同样是属性值 + 2，但该粒子不参与形态自转。
// 坐标单位：相机默认在 30 左右的距离，画面高度约 20 个单位。

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TAU = Math.PI * 2;
function gaussFn(r) {
  return () => {
    let u = 0;
    while (u === 0) u = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * r());
  };
}
function unitVec(r) {
  const z = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - z * z);
  return [Math.cos(a) * s, Math.sin(a) * s, z];
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 三维值噪声（行星大陆用）
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let out = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const wt = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
    out += wt * hash3(xi + dx, yi + dy, zi + dz);
  }
  return out;
}
function fbm(x, y, z) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; }
  return s / 0.9375;
}

function make(N, seed, fn) {
  const out = new Float32Array(N * 4);
  const r = rng(seed), g = gaussFn(r);
  const p = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    p[0] = p[1] = p[2] = p[3] = 0;
    fn(i, r, g, p);
    out[i * 4] = p[0]; out[i * 4 + 1] = p[1]; out[i * 4 + 2] = p[2]; out[i * 4 + 3] = p[3];
  }
  return out;
}

// ———————————————————————————————————— 形态 ————————————————————————————————————

// 奇点：全部收进一个点
function point(N) {
  return make(N, 1, (i, r, g, p) => {
    p[0] = g() * 0.05; p[1] = g() * 0.05; p[2] = g() * 0.05; p[3] = r();
  });
}

// 恒星（终章坍缩后）：柔和的核心 + 指数衰减的光晕，避免单点泛光出现方块
function star(N) {
  return make(N, 19, (i, r, g, p) => {
    const d = unitVec(r);
    const rr = r() < 0.55 ? Math.abs(g()) * 0.32 : 0.3 - Math.log(1 - r() * 0.985) * 0.55;
    p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = Math.max(0, 0.99 - rr * 0.18);
  });
}

// 吸积盘（标题页）：水平盘面 + 面向镜头的引力透镜光环 + 远处星空
function disk(N) {
  return make(N, 2, (i, r, g, p) => {
    const u = r();
    if (u < 0.6) {
      let rr, th, tries = 0;
      do {
        rr = 3.5 + 8.8 * Math.pow(r(), 1.65);
        th = r() * TAU;
        tries++;
      } while (tries < 6 && r() > 0.55 + 0.45 * Math.cos(2 * (th - Math.log(rr) * 2.4)));
      p[0] = Math.cos(th) * rr; p[2] = Math.sin(th) * rr;
      p[1] = g() * 0.045 * (0.5 + rr * 0.11);
      p[3] = Math.max(0, 1 - (rr - 3.5) / 8.8) * 0.96;
    } else if (u < 0.69) {
      const rr = 3.5 + Math.abs(g()) * 0.16, th = r() * TAU;
      p[0] = Math.cos(th) * rr; p[2] = Math.sin(th) * rr; p[1] = g() * 0.025; p[3] = 0.98;
    } else if (u < 0.86) {
      // 透镜像：盘的背面被弯折到黑洞上下方，形成竖直光环
      const rr = 3.05 + Math.pow(r(), 2.2) * 2.6 + g() * 0.04, th = r() * TAU;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr * 0.96; p[2] = -0.4 + g() * 0.05;
      p[3] = 2 + Math.max(0, 0.95 - (rr - 3.05) / 2.6 * 0.8);
    } else if (u < 0.9) {
      const th = r() * TAU, rr = 2.92 + g() * 0.025; // 光子环
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = -0.3; p[3] = 2.97;
    } else {
      const d = unitVec(r), rr = 24 + r() * 40;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 2 + r() * 0.35;
    }
  });
}

// 星空（1965 页）：球壳星场 + 银河带 + 中心一颗“火种”
function starfield(N, burst = false) {
  return make(N, burst ? 4 : 3, (i, r, g, p) => {
    const u = r();
    if (u < 0.88) {
      const d = unitVec(r), rr = 9 + 48 * Math.pow(r(), 0.75);
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = r() * 0.55;
    } else if (u < 0.99) {
      const th = r() * TAU, rr = 26 + r() * 22;
      let x = Math.cos(th) * rr, y = g() * 2.2, z = Math.sin(th) * rr;
      const c = Math.cos(0.5), s = Math.sin(0.5); // 倾斜的银河带
      p[0] = x; p[1] = y * c - z * s; p[2] = y * s + z * c; p[3] = 0.25 + r() * 0.3;
    } else {
      if (burst) {
        const d = unitVec(r), rr = 0.4 + Math.pow(r(), 0.7) * 5.5;
        p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 0.85 + r() * 0.14;
      } else {
        p[0] = g() * 0.22; p[1] = g() * 0.22; p[2] = g() * 0.22; p[3] = 0.99;
      }
    }
  });
}

// 倍增方阵：按 Z 序（莫顿码）排列，前 2^k 个粒子恰好铺满一个正方形或 2:1 长方形
function grid(N) {
  const bits = Math.round(Math.log2(N));
  const xb = Math.ceil(bits / 2), yb = Math.floor(bits / 2);
  const W = 1 << xb, H = 1 << yb;
  const cell = 17 / 256;
  return make(N, 5, (i, r, g, p) => {
    let x = 0, y = 0;
    for (let b = 0; b < bits; b++) {
      const bit = (i >> b) & 1;
      if (b % 2 === 0) x |= bit << (b >> 1); else y |= bit << (b >> 1);
    }
    p[0] = (x - (W - 1) / 2) * cell;
    p[2] = (y - (H - 1) / 2) * cell * (W / H > 1.5 ? 1 : 1);
    p[1] = 0;
    p[3] = i / N;
  });
}

// 晶圆（算力页）
function wafer(N) {
  const R = 9, dw = 1.2, dh = 0.86, gap = 0.12;
  const dies = [];
  for (let gx = -10; gx <= 10; gx++) for (let gy = -12; gy <= 12; gy++) {
    const cx = gx * (dw + gap), cy = gy * (dh + gap);
    const fx = Math.abs(cx) + dw / 2, fy = Math.abs(cy) + dh / 2;
    if (fx * fx + fy * fy < (R - 0.25) * (R - 0.25)) dies.push([cx, cy, hash3(gx, gy, 7)]);
  }
  return make(N, 6, (i, r, g, p) => {
    const u = r();
    let x, y, w;
    if (u < 0.07) {
      const th = r() * TAU, rr = R + g() * 0.04;
      x = Math.cos(th) * rr; y = Math.sin(th) * rr; w = 0.7;
      if (Math.abs(y + R) < 0.6 && Math.abs(x) < 1.4) y = -R + 0.5; // 缺口
    } else {
      const d = dies[Math.floor(r() * dies.length)];
      const v = r();
      if (v < 0.55) { // 布线
        if (r() < 0.5) { x = d[0] + (r() - 0.5) * dw * 0.92; y = d[1] + (Math.floor(r() * 7) / 6 - 0.5) * dh * 0.84; }
        else { y = d[1] + (r() - 0.5) * dh * 0.92; x = d[0] + (Math.floor(r() * 9) / 8 - 0.5) * dw * 0.84; }
      } else if (v < 0.8) {
        const s = Math.floor(r() * 4);
        const t = r() - 0.5;
        if (s === 0) { x = d[0] + t * dw; y = d[1] - dh / 2; }
        else if (s === 1) { x = d[0] + t * dw; y = d[1] + dh / 2; }
        else if (s === 2) { y = d[1] + t * dh; x = d[0] - dw / 2; }
        else { y = d[1] + t * dh; x = d[0] + dw / 2; }
      } else { x = d[0] + (r() - 0.5) * dw; y = d[1] + (r() - 0.5) * dh; }
      w = d[2] * 0.85;
    }
    p[0] = x; p[2] = y; p[1] = g() * 0.02; p[3] = w;
  });
}

// 三股流汇成一束（三台引擎）
function streams(N) {
  const Y0 = [5.2, 0.2, -4.8], Z0 = [-2.5, 2.2, 0.3];
  return make(N, 7, (i, r, g, p) => {
    const s = i % 3;
    const t = r();
    const conv = smooth(0.12, 0.6, t);
    const cy = Y0[s] * (1 - conv), cz = Z0[s] * (1 - conv);
    const R = 1.15 * (1 - conv) + 0.42 + 0.25 * smooth(0.6, 1, t);
    const ang = t * 46 + s * 2.094 + (r() < 0.5 ? 0 : Math.PI);
    const rr = R * (0.75 + 0.25 * r());
    p[0] = -17 + 34 * t;
    p[1] = cy + Math.cos(ang) * rr + g() * 0.08;
    p[2] = cz + Math.sin(ang) * rr + g() * 0.08;
    p[3] = Math.min(0.99, t * 0.85 + s * 0.04);
  });
}

// 对数螺线（每转一圈半径翻倍）
function spiral(N) {
  const turns = 5.2, b = Math.log(2) / TAU, a = 0.32, TH = turns * TAU;
  const E = Math.exp(b * TH) - 1;
  return make(N, 8, (i, r, g, p) => {
    const u = r();
    if (u < 0.86) {
      const th = Math.log(1 + r() * E) / b; // 弧长均匀
      const rr = a * Math.exp(b * th);
      const sp = rr * 0.05 + 0.03;
      p[0] = Math.cos(th) * rr + g() * sp; p[1] = Math.sin(th) * rr + g() * sp; p[2] = g() * sp;
      p[3] = th / TH * 0.99;
    } else {
      const k = 1 + Math.floor(r() * turns); // 每次翻倍处的刻度
      const th = k * TAU, rr0 = a * Math.exp(b * th);
      const along = (r() - 0.5) * rr0 * 0.22;
      const rr = rr0 + along;
      p[0] = Math.cos(th) * rr + g() * 0.03; p[1] = Math.sin(th) * rr + g() * 0.03; p[2] = g() * 0.03;
      p[3] = 0.99;
    }
  });
}

// 被撕碎的考卷
function tiles(N) {
  const K = 46, T = [];
  const rr = rng(91);
  for (let k = 0; k < K; k++) {
    const c = [(rr() - 0.5) * 30, (rr() - 0.5) * 17, (rr() - 0.5) * 18 - 2];
    const ax = rr() * TAU, ay = rr() * TAU, az = rr() * TAU;
    T.push({ c, rot: [ax, ay, az], w: rr() });
  }
  const W = 2.1, H = 2.9;
  return make(N, 9, (i, r, g, p) => {
    const t = T[Math.floor(r() * K)];
    let x, y;
    const v = r();
    if (v < 0.42) {
      const s = Math.floor(r() * 4), q = r() - 0.5;
      if (s < 2) { x = q * W; y = (s ? 0.5 : -0.5) * H; } else { y = q * H; x = (s === 2 ? -0.5 : 0.5) * W; }
    } else if (v < 0.88) {
      const row = Math.floor(r() * 9);
      const len = 0.35 + 0.55 * hash3(row, Math.floor(t.w * 1000), 3);
      y = (0.36 - row * 0.085) * H;
      x = (-0.4 + r() * len * 0.8) * W;
    } else { x = (r() - 0.5) * W; y = (r() - 0.5) * H; }
    let z = g() * 0.01;
    // 旋转 XYZ
    const [a, b, c] = t.rot;
    let y1 = y * Math.cos(a) - z * Math.sin(a), z1 = y * Math.sin(a) + z * Math.cos(a);
    let x2 = x * Math.cos(b) + z1 * Math.sin(b), z2 = -x * Math.sin(b) + z1 * Math.cos(b);
    let x3 = x2 * Math.cos(c) - y1 * Math.sin(c), y3 = x2 * Math.sin(c) + y1 * Math.cos(c);
    p[0] = t.c[0] + x3; p[1] = t.c[1] + y3; p[2] = t.c[2] + z2; p[3] = t.w * 0.95;
  });
}

// 三叶结（递归回路）
function knot(N) {
  const P = 2, Q = 3, R = 5.4, rr = 2.5;
  return make(N, 10, (i, r, g, p) => {
    const u = r(), phi = u * TAU;
    const rad = R + rr * Math.cos(Q * phi);
    const sp = 0.26 + 0.1 * r();
    p[0] = rad * Math.cos(P * phi) + g() * sp;
    p[1] = rad * Math.sin(P * phi) + g() * sp;
    p[2] = rr * 1.25 * Math.sin(Q * phi) + g() * sp;
    p[3] = u * 0.999;
  });
}

// 天才之国：塔楼阵列 + 地面电路 + 上升的火花
function city(N) {
  const G = 46, S = 1.05, Y = -3.2;
  const H = (gx, gz) => {
    const d = Math.hypot(gx - G / 2, gz - G / 2) / (G / 2);
    const h = hash3(gx, gz, 11);
    return (0.25 + Math.pow(h, 3) * 7.5) * (1.15 - d * 0.75) + 0.15;
  };
  return make(N, 11, (i, r, g, p) => {
    const gx = Math.floor(r() * G), gz = Math.floor(r() * G);
    const cx = (gx - G / 2) * S, cz = (gz - G / 2) * S;
    const h = H(gx, gz), hw = hash3(gx, gz, 5);
    const u = r();
    if (u < 0.46) { p[0] = cx + g() * 0.05; p[2] = cz + g() * 0.05; p[1] = Y + r() * h; p[3] = hw * 0.7; }
    else if (u < 0.66) { p[0] = cx + g() * 0.07; p[2] = cz + g() * 0.07; p[1] = Y + h + g() * 0.07; p[3] = 0.6 + hw * 0.39; }
    else if (u < 0.9) {
      if (r() < 0.5) { p[0] = cx + (r() - 0.5) * S; p[2] = cz - S / 2; } else { p[2] = cz + (r() - 0.5) * S; p[0] = cx - S / 2; }
      p[1] = Y; p[3] = 0.15 + hw * 0.2;
    } else { p[0] = cx + g() * 0.04; p[2] = cz + g() * 0.04; p[1] = Y + h + Math.pow(r(), 2) * 9; p[3] = 0.5 + hw * 0.3; }
  });
}

// 时间隧道：墙面 + 每 7 个单位一道“年轮”
function tunnel(N) {
  return make(N, 12, (i, r, g, p) => {
    const u = r();
    if (u < 0.76) {
      const th = r() * TAU, rr = 6.2 + g() * 0.9 + Math.pow(r(), 3) * 4;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = -70 + r() * 84; p[3] = r() * 0.6;
    } else if (u < 0.95) {
      const k = Math.floor(r() * 12), th = r() * TAU, rr = 5.9 + g() * 0.05;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = 14 - k * 7 + g() * 0.04; p[3] = 0.97;
    } else {
      const th = r() * TAU, rr = Math.pow(r(), 0.5) * 2.4;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = -70 + r() * 84; p[3] = 0.35;
    }
  });
}

// 蛋白质：α 螺旋 + β 折叠 + 无规卷曲，折成一个紧凑的球
function protein(N) {
  const r0 = rng(77);
  const g0 = gaussFn(r0);
  const pts = [];
  const types = [];
  let pos = [0, 0, 0];
  let dir = [1, 0, 0];
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const seq = [];
  for (let k = 0; k < 15; k++) seq.push(k % 3 === 0 ? 'H' : (k % 3 === 1 ? 'L' : (r0() < 0.55 ? 'E' : 'H')), 'L');
  for (const s of seq) {
    if (s === 'L') {
      const n = 5 + Math.floor(r0() * 5);
      for (let k = 0; k < n; k++) {
        const pull = Math.hypot(...pos) > 5.2 ? 0.16 : 0.02;
        dir = norm([dir[0] * 0.72 - pos[0] * pull + g0() * 0.45, dir[1] * 0.72 - pos[1] * pull + g0() * 0.45, dir[2] * 0.72 - pos[2] * pull + g0() * 0.45]);
        pos = [pos[0] + dir[0] * 0.42, pos[1] + dir[1] * 0.42, pos[2] + dir[2] * 0.42];
        pts.push(pos); types.push(0);
      }
    } else if (s === 'H') {
      const n = 14 + Math.floor(r0() * 9);
      const ax = norm([dir[0] - pos[0] * 0.08, dir[1] - pos[1] * 0.08, dir[2] - pos[2] * 0.08]);
      let up = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm(cross(ax, up)), v = cross(ax, u);
      const base = pos;
      for (let k = 0; k < n; k++) {
        const th = k * (TAU / 3.6);
        const c = [base[0] + ax[0] * k * 0.17, base[1] + ax[1] * k * 0.17, base[2] + ax[2] * k * 0.17];
        pos = [c[0] + (Math.cos(th) * u[0] + Math.sin(th) * v[0]) * 0.55, c[1] + (Math.cos(th) * u[1] + Math.sin(th) * v[1]) * 0.55, c[2] + (Math.cos(th) * u[2] + Math.sin(th) * v[2]) * 0.55];
        pts.push(pos); types.push(1);
      }
      pos = [base[0] + ax[0] * n * 0.17, base[1] + ax[1] * n * 0.17, base[2] + ax[2] * n * 0.17];
      dir = ax;
    } else {
      const n = 7 + Math.floor(r0() * 4);
      dir = norm([dir[0] - pos[0] * 0.1 + g0() * 0.2, dir[1] - pos[1] * 0.1 + g0() * 0.2, dir[2] - pos[2] * 0.1 + g0() * 0.2]);
      for (let k = 0; k < n; k++) {
        pos = [pos[0] + dir[0] * 0.48, pos[1] + dir[1] * 0.48, pos[2] + dir[2] * 0.48];
        pts.push(pos); types.push(2);
      }
    }
  }
  // 居中、缩放
  const c = [0, 0, 0];
  for (const q of pts) { c[0] += q[0]; c[1] += q[1]; c[2] += q[2]; }
  c[0] /= pts.length; c[1] /= pts.length; c[2] /= pts.length;
  let maxR = 0;
  for (const q of pts) maxR = Math.max(maxR, Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]));
  const sc = 7.6 / maxR;
  const P = pts.map((q) => [(q[0] - c[0]) * sc, (q[1] - c[1]) * sc, (q[2] - c[2]) * sc]);
  const M = P.length - 1;
  const cr = (a, b, cc, d, t) => { // Catmull-Rom
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
  };
  return make(N, 13, (i, r, g, p) => {
    const s = r() * M, k = Math.floor(s), t = s - k;
    const A = P[Math.max(0, k - 1)], B = P[k], C = P[Math.min(M, k + 1)], D = P[Math.min(M, k + 2)];
    const ty = types[k];
    const sp = ty === 2 ? 0.05 : 0.065;
    const side = r() < 0.05 ? 0.35 : 0;
    p[0] = cr(A[0], B[0], C[0], D[0], t) + g() * (sp + side);
    p[1] = cr(A[1], B[1], C[1], D[1], t) + g() * (sp + side);
    p[2] = cr(A[2], B[2], C[2], D[2], t) + g() * (sp + side);
    if (ty === 2) { const wv = (r() - 0.5) * 0.7; p[1] += wv * 0.6; p[0] += wv * 0.3; }
    p[3] = (s / M) * 0.99;
  });
}

// 行星：大陆、夜间城市灯光、大气层、轨道环
function planet(N) {
  const R = 6.6;
  return make(N, 14, (i, r, g, p) => {
    const u = r();
    if (u < 0.72) {
      let d, n, tries = 0;
      do { d = unitVec(r); n = fbm(d[0] * 1.9 + 3, d[1] * 1.9 + 1, d[2] * 1.9 + 7); tries++; } while (n < 0.5 && r() < 0.7 && tries < 8);
      const land = n >= 0.5;
      let rr = R + (land ? (n - 0.5) * 0.5 : 0);
      if (land && r() < 0.16) rr += 0.02;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr;
      p[3] = land ? (r() < 0.14 ? 0.97 : 0.45 + (n - 0.5) * 1.2) : 0.1 + r() * 0.1;
    } else if (u < 0.85) {
      const d = unitVec(r), rr = R + 0.25 + Math.pow(r(), 3) * 0.9;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 0.3;
    } else {
      const ring = r() < 0.55 ? 0 : 1;
      const th = r() * TAU, rr = (ring ? 10.8 : 9.2) + g() * 0.05;
      let x = Math.cos(th) * rr, y = g() * 0.03, z = Math.sin(th) * rr;
      const inc = ring ? 0.55 : -0.25;
      const y2 = y * Math.cos(inc) - z * Math.sin(inc), z2 = y * Math.sin(inc) + z * Math.cos(inc);
      p[0] = x; p[1] = y2; p[2] = z2; p[3] = 0.75 + ring * 0.2;
    }
  });
}

// 戴森云：恒星 + 多层倾斜的采能环
function dyson(N) {
  const rings = [];
  const rr0 = rng(55);
  for (let k = 0; k < 8; k++) rings.push({ R: 3.6 + k * 1.05, a: rr0() * Math.PI, b: (rr0() - 0.5) * 1.6, seg: 18 + k * 6 });
  return make(N, 15, (i, r, g, p) => {
    const u = r();
    if (u < 0.2) {
      const d = unitVec(r), rr = Math.pow(r(), 0.5) * 1.25;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 0.99;
    } else if (u < 0.28) {
      const d = unitVec(r), rr = 1.25 + Math.pow(r(), 3) * 2.2;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 0.8;
    } else if (u < 0.92) {
      const k = Math.floor(r() * rings.length), ring = rings[k];
      const segIdx = Math.floor(r() * ring.seg);
      const th = (segIdx + 0.12 + r() * 0.62) / ring.seg * TAU;
      let x = Math.cos(th) * (ring.R + g() * 0.04), y = g() * 0.05, z = Math.sin(th) * (ring.R + g() * 0.04);
      const y1 = y * Math.cos(ring.b) - z * Math.sin(ring.b), z1 = y * Math.sin(ring.b) + z * Math.cos(ring.b);
      const x2 = x * Math.cos(ring.a) - y1 * Math.sin(ring.a), y2 = x * Math.sin(ring.a) + y1 * Math.cos(ring.a);
      p[0] = x2; p[1] = y2; p[2] = z1; p[3] = 0.25 + k * 0.07 + (segIdx % 5 === 0 ? 0.1 : 0);
    } else {
      const d = unitVec(r), rr = 15 + r() * 28;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr; p[3] = 2 + r() * 0.3;
    }
  });
}

// 岔路：一条主干分成两支，上支落成晶格，下支散成混沌
function fork(N) {
  return make(N, 16, (i, r, g, p) => {
    const u = r();
    const up = r() < 0.5;
    const sgn = up ? 1 : -1;
    if (u < 0.24) {
      const t = r();
      p[0] = -17 + t * 14; p[1] = g() * 0.22 * (1 - t * 0.3); p[2] = g() * 0.22; p[3] = t * 0.35;
    } else if (u < 0.52) {
      const t = r();
      const x0 = -3, x1 = 6.2, y1 = 4.6 * sgn;
      const bx = x0 + (x1 - x0) * t;
      const by = y1 * (t * t * (3 - 2 * t));
      const sp = 0.16 + (up ? 0 : t * 0.35);
      p[0] = bx + g() * sp; p[1] = by + g() * sp; p[2] = g() * sp; p[3] = 0.35 + t * 0.35;
    } else if (up) {
      const n = 8, s = 4.4;
      const ix = Math.floor(r() * n), iy = Math.floor(r() * n), iz = Math.floor(r() * n);
      const along = r() < 0.6;
      let x = (ix / (n - 1) - 0.5) * s, y = (iy / (n - 1) - 0.5) * s, z = (iz / (n - 1) - 0.5) * s;
      if (along) { const ax = Math.floor(r() * 3), q = (r() - 0.5) * s; if (ax === 0) x = q; else if (ax === 1) y = q; else z = q; }
      const c = Math.cos(0.6), sn = Math.sin(0.6);
      const x1 = x * c - z * sn, z1 = x * sn + z * c;
      const c2 = Math.cos(0.45), s2 = Math.sin(0.45);
      const y2 = y * c2 - z1 * s2, z2 = y * s2 + z1 * c2;
      p[0] = 9.6 + x1 + g() * 0.02; p[1] = 4.6 + y2 + g() * 0.02; p[2] = z2; p[3] = 0.55 + r() * 0.2;
    } else {
      const d = unitVec(r), rr = Math.pow(r(), 0.6) * 3.4 * (0.6 + 0.8 * fbm(d[0] * 3, d[1] * 3, d[2] * 3));
      p[0] = 9.4 + d[0] * rr * 1.2 + g() * 0.25; p[1] = -4.6 + d[1] * rr; p[2] = d[2] * rr; p[3] = 0.2 + r() * 0.6;
    }
  });
}

// 表盘（时间表页）
function dial(N) {
  return make(N, 17, (i, r, g, p) => {
    const u = r();
    if (u < 0.36) {
      const th = r() * TAU, rr = 9 + g() * 0.04;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = g() * 0.04; p[3] = (th / TAU) * 0.99;
    } else if (u < 0.6) {
      const k = Math.floor(r() * 60), major = k % 5 === 0;
      const th = k / 60 * TAU, len = major ? 1.3 : 0.55;
      const rr = 9 - 0.25 - r() * len;
      p[0] = Math.cos(th) * rr + g() * 0.02; p[1] = Math.sin(th) * rr + g() * 0.02; p[2] = 0; p[3] = (k / 60) * 0.99;
    } else if (u < 0.74) {
      const th = r() * TAU, rr = 6.2 + g() * 0.03;
      p[0] = Math.cos(th) * rr; p[1] = Math.sin(th) * rr; p[2] = g() * 0.03; p[3] = (th / TAU) * 0.99;
    } else if (u < 0.84) {
      const t = r(), th = TAU * 0.25 - TAU * 0.12;
      p[0] = Math.cos(th) * t * 8.2 + g() * 0.03; p[1] = Math.sin(th) * t * 8.2 + g() * 0.03; p[2] = 0.1; p[3] = 0.98;
    } else {
      const d = unitVec(r), rr = 11 + r() * 30;
      p[0] = d[0] * rr; p[1] = d[1] * rr; p[2] = d[2] * rr - 8; p[3] = r() * 0.4;
    }
  });
}

// 文字（终章）：在离屏画布上写字，再采样像素
function textForm(N, text, fontFamily) {
  const cv = document.createElement('canvas');
  const W = 1600, H = 420;
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fs = 300;
  ctx.font = `900 ${fs}px ${fontFamily}`;
  const mw = ctx.measureText(text).width;
  if (mw > W * 0.94) { fs = Math.floor(fs * W * 0.94 / mw); ctx.font = `900 ${fs}px ${fontFamily}`; }
  ctx.fillText(text, W / 2, H / 2 + fs * 0.04);
  const data = ctx.getImageData(0, 0, W, H).data;
  const samples = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (data[(y * W + x) * 4 + 3] > 140) samples.push(x, y);
  const S = samples.length / 2;
  const scale = 25 / W;
  return make(N, 18, (i, r, g, p) => {
    if (S === 0 || r() < 0.08) {
      const d = unitVec(r), rr = 6 + r() * 24;
      p[0] = d[0] * rr * 1.4; p[1] = d[1] * rr * 0.7; p[2] = d[2] * rr - 6; p[3] = 2 + r() * 0.3;
      return;
    }
    const k = Math.floor(r() * S);
    const x = samples[k * 2] + (r() - 0.5) * 2, y = samples[k * 2 + 1] + (r() - 0.5) * 2;
    p[0] = (x - W / 2) * scale; p[1] = -(y - H / 2) * scale; p[2] = g() * 0.12;
    p[3] = Math.min(0.99, x / W);
  });
}

const builders = {
  point, star, disk, starfield, burst: (N) => starfield(N, true), grid, wafer, streams, spiral, tiles, knot, city, tunnel, protein, planet, dyson, fork, dial,
};

const cache = new Map();
export function getFormation(name, N, opts = {}) {
  const key = name + ':' + N + (opts.text || '');
  if (cache.has(key)) return cache.get(key);
  let arr;
  if (name === 'text') arr = textForm(N, opts.text, opts.font);
  else arr = builders[name](N);
  cache.set(key, arr);
  return arr;
}
