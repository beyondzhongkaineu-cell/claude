// 《共振 · 什么是美》—— 纸面线描动画，逐帧确定性渲染（每一帧只是时间 T 的函数）
// 页面参数：?w=1920&h=1080&T=秒（定格预览）
'use strict';

// ---------------------------------------------------------------- 文案（T 为配乐秒数）
const LINES = [
  { t0: 1.4, t1: 5.7, cn: '什么是美？', en: 'WHAT IS BEAUTY?', pos: 'q', big: true },
  { t0: 6.6, t1: 10.2, cn: '葵花籽，每粒相隔 137.5°', en: 'SUNFLOWER SEEDS, EACH TURNED 137.5° FROM THE LAST' },
  { t0: 11.0, t1: 14.3, cn: '冰的晶格，让雪花长成六角', en: 'THE LATTICE OF ICE GROWS SNOWFLAKES IN SIXES' },
  { t0: 15.3, t1: 17.9, cn: '美，似乎就是秩序', en: 'BEAUTY, IT SEEMS, IS ORDER' },
  { t0: 19.3, t1: 23.4, cn: '可真正打动人的，常常不完美', en: 'YET WHAT MOVES US IS OFTEN IMPERFECT' },
  { t0: 25.2, t1: 29.6, cn: '花会谢，所以我们停下来看', en: 'FLOWERS FADE — SO WE STOP TO LOOK' },
  { t0: 30.4, t1: 32.75, cn: '那么，美在哪里？', en: 'SO WHERE IS BEAUTY?', pos: 'q' },
  { t0: 33.8, t1: 37.7, cn: '拨动一根弦，同音的弦也会振动', en: 'PLUCK ONE STRING, AND ITS TWIN BEGINS TO SING' },
  { t0: 38.3, t1: 41.4, cn: '世界一直在振动', en: 'THE WORLD IS ALWAYS VIBRATING' },
  { t0: 41.7, t1: 44.8, cn: '当它碰上你心里相同的频率', en: 'WHEN IT MEETS THE SAME FREQUENCY IN YOU' },
  { t0: 45.4, t1: 48.8, cn: '那一刻，你会说：真美', en: 'AND IN THAT MOMENT YOU SAY: HOW BEAUTIFUL' },
  { t0: 49.5, t1: 56.6, cn: '美，是世界与心的共振', en: 'BEAUTY IS THE WORLD RESONATING WITH THE HEART', pos: 'title', big: true },
  { t0: 58.0, t1: 62.4, cn: '共振', en: 'RESONANCE', sub: '关于“什么是美”，我的回答', pos: 'sig' },
];

// Loyel 渐变蓝
const C = { p10: '#F4F7FB', p20: '#E8EEF6', p30: '#CCDBEB', p40: '#9FBDDA', p50: '#6C9AC4', p60: '#497DAE', p70: '#376392', p80: '#2E5076', p90: '#2B4868', p100: '#263B54' };
const CN = '"Noto Serif SC Film"';
const EN = '"Cormorant Film"';

// ---------------------------------------------------------------- 工具
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (x, a, b) => clamp((x - a) / (b - a));
const ss = (a, b, x) => { const t = prog(x, a, b); return t * t * (3 - 2 * t); };
const win = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));
const eo = (t) => 1 - Math.pow(1 - t, 3);
const eio = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const GOLD = (137.508 * Math.PI) / 180;

// ---------------------------------------------------------------- 画布
const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920, H = +qs.get('h') || 1080;
const PORT = H > W;
const cv = document.getElementById('c');
cv.width = W; cv.height = H;
const g = cv.getContext('2d', { willReadFrequently: true });
const u = Math.min(W, H) / 2;         // 单位长度：短边的一半
const cx = W / 2, cy = H / 2;
const X = (x) => cx + x * u, Y = (y) => cy + y * u;
const LW = (u / 540) * 1.5;           // 线宽基准（1080 短边 = 1.5 px）

let EV = [];
const evs = (k) => EV.filter((e) => e.kind === k);
function pulse(kind, T, tau = 0.25) {
  let s = 0;
  for (const e of evs(kind)) {
    const d = T - e.t;
    if (d >= 0 && d < tau * 6) s += (e.v || 1) * Math.exp(-d / tau);
  }
  return s;
}

// 纸纹：一次生成
let grain;
function makeGrain() {
  grain = document.createElement('canvas');
  grain.width = W; grain.height = H;
  const c = grain.getContext('2d');
  const im = c.createImageData(W, H);
  const r = rng(7);
  for (let i = 0; i < W * H; i++) {
    const v = r();
    im.data[i * 4] = 38; im.data[i * 4 + 1] = 59; im.data[i * 4 + 2] = 84;
    im.data[i * 4 + 3] = v < 0.5 ? Math.floor(v * 18) : 0;
  }
  c.putImageData(im, 0, 0);
  // 几道极淡的纤维
  c.globalAlpha = 0.05;
  c.strokeStyle = C.p50;
  for (let k = 0; k < 160; k++) {
    const x = r() * W, y = r() * H, a = r() * Math.PI, l = (0.02 + 0.05 * r()) * u;
    c.lineWidth = LW * 0.6;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 6, y + Math.sin(a) * l * 0.5 + r() * 6, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
}

function paper() {
  const gr = g.createRadialGradient(cx, cy * 0.9, u * 0.2, cx, cy, Math.hypot(W, H) * 0.62);
  gr.addColorStop(0, C.p10);
  gr.addColorStop(0.75, '#EEF3F9');
  gr.addColorStop(1, C.p20);
  g.globalAlpha = 1;
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.drawImage(grain, 0, 0);
}

// 折线按长度部分绘制
function polyLen(pts) {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return L;
}
function strokePart(pts, p, color, width, alpha = 1, L = null) {
  if (p <= 0 || alpha <= 0 || pts.length < 2) return;
  L = L || polyLen(pts);
  const tot = L[L.length - 1] * clamp(p);
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    if (L[i] <= tot) g.lineTo(pts[i][0], pts[i][1]);
    else {
      const k = (tot - L[i - 1]) / (L[i] - L[i - 1] || 1);
      g.lineTo(lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k));
      break;
    }
  }
  g.stroke();
}
function circle(x, y, r, color, width, alpha = 1, fill = null) {
  if (alpha <= 0 || r <= 0) return;
  g.globalAlpha = alpha;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (width > 0) { g.strokeStyle = color; g.lineWidth = width; g.stroke(); }
}
function arcPts(x, y, r, a0, a1, n = 64) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
  return pts;
}
// Catmull–Rom 平滑
function smooth(pts, seg = 10) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < seg; k++) {
      const t = k / seg, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------------------------------------------------------------- 元素
// 向日葵：第 i 粒，角度 i·137.5°，半径 ∝ √i（Vogel 模型）
const SEEDS = 380;
function sunflower(x0, y0, R, n, alpha, T, flashKind = true) {
  if (alpha <= 0) return;
  const c = R / Math.sqrt(SEEDS);
  const nn = Math.floor(n);
  for (let i = 1; i <= nn; i++) {
    const a = i * GOLD - Math.PI / 2, r = c * Math.sqrt(i);
    const fresh = clamp((n - i) / 18);
    const s = (0.18 + 0.42 * Math.sqrt(i / SEEDS)) * c * (0.6 + 0.4 * eo(fresh));
    const x = x0 + Math.cos(a) * r, y = y0 + Math.sin(a) * r;
    const col = i % 21 === 0 ? C.p60 : C.p90;
    circle(x, y, s, col, Math.max(1.0, LW * 1.0 * Math.sqrt(R / u)), alpha * (0.62 + 0.38 * fresh), null);
    if (fresh < 1) circle(x, y, s * (1 + 2.5 * (1 - fresh)), C.p50, LW, alpha * 0.4 * (1 - fresh));
  }
}

// 雪花（六重对称的树枝状晶体）：返回六条臂的折线组
function snowArm(R) {
  // 以 +x 方向为主臂，返回若干线段（各自为折线）
  const segs = [[[0, 0], [R, 0]]];
  const br = [[0.28, 0.2], [0.48, 0.28], [0.66, 0.22], [0.82, 0.13]];
  for (const [f, l] of br) {
    for (const sgn of [1, -1]) {
      const a = (sgn * Math.PI) / 3;
      const bx = R * f, L = R * l;
      segs.push([[bx, 0], [bx + Math.cos(a) * L, Math.sin(a) * L]]);
      // 小枝
      if (l > 0.18) {
        const mx = bx + Math.cos(a) * L * 0.55, my = Math.sin(a) * L * 0.55;
        segs.push([[mx, my], [mx + Math.cos(a * 0) * L * 0.28, my]]);
      }
    }
  }
  // 端部小六边形
  const hx = R * 0.93;
  const hex = [];
  for (let k = 0; k <= 6; k++) hex.push([hx + Math.cos((k * Math.PI) / 3) * R * 0.05, Math.sin((k * Math.PI) / 3) * R * 0.05]);
  segs.push(hex);
  return segs;
}
function snowflake(x0, y0, R, armP, alpha, rot = 0) {
  if (alpha <= 0) return;
  const arm = snowArm(R);
  // 中心六边形
  const hexP = clamp(armP[0] * 2);
  const hex = [];
  for (let k = 0; k <= 6; k++) hex.push([x0 + Math.cos((k * Math.PI) / 3 + rot) * R * 0.12, y0 + Math.sin((k * Math.PI) / 3 + rot) * R * 0.12]);
  strokePart(hex, hexP, C.p70, LW * 1.4, alpha);
  const hex2 = hex.map(([x, y]) => [x0 + (x - x0) * 0.55, y0 + (y - y0) * 0.55]);
  strokePart(hex2, hexP, C.p50, LW * 1.0, alpha * 0.8);
  for (let k = 0; k < 6; k++) {
    const p = armP[k];
    if (p <= 0) continue;
    const a = (k * Math.PI) / 3 - Math.PI / 2 + rot, ca = Math.cos(a), sa = Math.sin(a);
    arm.forEach((seg, j) => {
      const pts = seg.map(([x, y]) => [x0 + x * ca - y * sa, y0 + x * sa + y * ca]);
      const pj = j === 0 ? eo(clamp(p * 1.6)) : eo(clamp((p - 0.25 - 0.06 * j) * 2.2));
      strokePart(pts, pj, j === 0 ? C.p100 : C.p80, LW * (j === 0 ? 2.0 : 1.3) * Math.max(0.6, R / (0.6 * u)), alpha);
    });
  }
}

// 斐波那契方块 + 螺旋
const FIB = [1, 1, 2, 3, 5, 8];
function fibLayout() {
  // 经典排布：正方形依次顺时针接在外侧，整体 13×8
  const sq = [];
  let x = 0, y = 0, w = 1, h = 1;   // 当前包围盒
  sq.push({ x: 0, y: 0, s: 1, dir: 0 });
  const dirs = ['r', 'd', 'l', 'u'];
  let bx0 = 0, by0 = 0, bx1 = 1, by1 = 1;
  for (let i = 1; i < FIB.length; i++) {
    const s = FIB[i], d = dirs[(i - 1) % 4];
    let q;
    if (d === 'r') { q = { x: bx1, y: by0, s }; bx1 += s; }
    else if (d === 'd') { q = { x: bx0, y: by1, s }; by1 += s; }
    else if (d === 'l') { q = { x: bx0 - s, y: by1 - s, s }; bx0 -= s; }
    else { q = { x: bx0, y: by0 - s, s }; by0 -= s; }
    q.dir = i;
    sq.push(q);
  }
  return { sq, bx0, by0, bx1, by1 };
}
const FL = fibLayout();
// 求一条首尾相接的螺旋：每块里从一个角绕相邻角转 90° 到对角
const SPIRAL = (() => {
  const sq = FL.sq;
  const corners = (q) => [[q.x, q.y], [q.x + q.s, q.y], [q.x + q.s, q.y + q.s], [q.x, q.y + q.s]];
  const eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  for (const dir of [1, -1]) for (const start of corners(sq[0])) {
    let pin = start, ok = true;
    const pts = [];
    for (const q of sq) {
      const cs = corners(q);
      if (!cs.some((c) => eq(c, pin))) { ok = false; break; }
      let found = null;
      for (const c of cs) {
        if (Math.abs(Math.hypot(pin[0] - c[0], pin[1] - c[1]) - q.s) > 1e-6) continue;
        const a0 = Math.atan2(pin[1] - c[1], pin[0] - c[0]);
        const end = [c[0] + Math.cos(a0 + dir * Math.PI / 2) * q.s, c[1] + Math.sin(a0 + dir * Math.PI / 2) * q.s];
        if (cs.some((k) => eq(k, end))) { found = { c, a0, end }; break; }
      }
      if (!found) { ok = false; break; }
      for (let j = 0; j <= 24; j++) {
        const a = found.a0 + dir * (j / 24) * (Math.PI / 2);
        pts.push([found.c[0] + Math.cos(a) * q.s, found.c[1] + Math.sin(a) * q.s]);
      }
      pin = found.end;
    }
    if (ok) return pts;
  }
  return [];
})();
function fibonacci(x0, y0, width, sqP, spiralP, alpha) {
  if (alpha <= 0) return;
  const { sq, bx0, by0, bx1, by1 } = FL;
  const k = width / (bx1 - bx0);
  const ox = x0 - ((bx0 + bx1) / 2) * k, oy = y0 - ((by0 + by1) / 2) * k;
  const P = (x, y) => [ox + x * k, oy + y * k];
  sq.forEach((q, i) => {
    const p = sqP[i];
    if (p <= 0) return;
    const pts = [P(q.x, q.y), P(q.x + q.s, q.y), P(q.x + q.s, q.y + q.s), P(q.x, q.y + q.s), P(q.x, q.y)];
    strokePart(pts, eo(p), C.p60, LW * 1.2, alpha * 0.85);
    // 方块内的数字
    if (p > 0.6 && q.s >= 2) {
      g.globalAlpha = alpha * 0.55 * prog(p, 0.6, 1);
      g.fillStyle = C.p50;
      g.font = `400 ${Math.round(q.s * k * 0.2)}px ${EN}, serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const [mx, my] = P(q.x + q.s / 2, q.y + q.s / 2);
      g.fillText(String(q.s), mx, my);
    }
  });
  // 螺旋：每个方块一段四分之一圆弧（圆心取方块的一个角，前后两段首尾相接）
  const pts = SPIRAL.map(([x, y]) => P(x, y));
  strokePart(pts, spiralP, C.p100, LW * 2.4, alpha);
}

// 一笔圆（毛笔：多根“笔毫”，尾部飞白）
function enso(x0, y0, R, p, alpha) {
  if (p <= 0 || alpha <= 0) return;
  const a0 = -Math.PI * 0.62, sweep = Math.PI * 2 * 0.925;
  const N = 220, K = 16;
  const path = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N, a = a0 + s * sweep;
    const rr = R * (1 + 0.018 * Math.sin(a * 3 + 1) + 0.012 * Math.sin(a * 7) + 0.03 * s * s);
    const w = R * 0.11 * (0.35 + 0.9 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.25 + 0.08)), 0.6)) * (1 - 0.55 * s * s);
    path.push({ x: x0 + Math.cos(a) * rr, y: y0 + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a), w, s });
  }
  const upto = Math.floor(N * clamp(p));
  for (let k = 0; k < K; k++) {
    const o = (k / (K - 1)) * 2 - 1;
    g.globalAlpha = alpha * (0.5 + 0.5 * (1 - Math.abs(o))) * 0.9;
    g.strokeStyle = C.p100;
    g.lineWidth = (R * 0.11 * 2.2) / K + LW * 0.6;
    g.lineCap = 'round';
    g.beginPath();
    let pen = false;
    for (let i = 0; i <= upto; i++) {
      const q = path[i];
      const dry = q.s > 0.55 ? hash(k * 31.7 + Math.floor(i / 5) * 0.37) < (q.s - 0.55) * 1.9 * (0.6 + 0.8 * Math.abs(o)) : false;
      const x = q.x + q.nx * q.w * o, y = q.y + q.ny * q.w * o;
      if (dry) { pen = false; continue; }
      if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
    }
    g.stroke();
  }
  // 起笔处的墨点
  circle(path[0].x, path[0].y, R * 0.075, C.p100, 0, alpha * 0.85 * ss(0, 0.05, p), C.p100);
}

// 花：五瓣线描 + 茎 + 叶；花瓣可脱落
function petalShape(len, wid) {
  const out = [];
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const k = (1 - Math.cos(t)) / 2;
    out.push([len * k, 0.5 * wid * Math.sin(t) * (0.35 + 0.65 * k)]);
  }
  return out;
}
const PETAL = petalShape(1, 0.5);
function petalFall(k, T) {
  const td = [25.5, 26.25, 27.0, 27.75, 28.5][k];
  return Math.max(0, T - td);
}
function flower(x0, y0, R, drawP, T, alpha, stemA) {
  if (alpha <= 0) return;
  // 茎与叶
  const stem = smooth([[x0, y0 + R * 0.25], [x0 + R * 0.08, y0 + R * 0.9], [x0 - R * 0.05, y0 + R * 1.5], [x0 + R * 0.04, y0 + R * 2.05]], 12);
  strokePart(stem, clamp(drawP * 1.4), C.p80, LW * 1.6, alpha * stemA);
  const leaf = (sx, sy, dir) => {
    const pts = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, a = t * Math.PI * 2;
      const L = R * 0.55, Wd = R * 0.16;
      const x = L * (0.5 - 0.5 * Math.cos(a / 2 > Math.PI / 2 ? Math.PI - a / 2 : a / 2) * 0) ;
      const px = L * Math.sin(Math.PI * t) ** 0 * t;
      pts.push([sx + dir * (L * (t < 0.5 ? t * 2 : 2 - t * 2)), sy - (t < 0.5 ? 1 : -1) * Wd * Math.sin(Math.PI * (t < 0.5 ? t * 2 : 2 - t * 2)) - R * 0.25 * (t < 0.5 ? t * 2 : 2 - t * 2)]);
    }
    return pts;
  };
  strokePart(leaf(x0 + R * 0.05, y0 + R * 1.25, 1), clamp(drawP * 1.6 - 0.5), C.p70, LW * 1.3, alpha * stemA);
  strokePart(leaf(x0 - R * 0.02, y0 + R * 1.65, -1), clamp(drawP * 1.6 - 0.6), C.p70, LW * 1.3, alpha * stemA);
  // 花瓣
  for (let k = 0; k < 5; k++) {
    const ang = -Math.PI / 2 + (k * 2 * Math.PI) / 5 + 0.15;
    const tf = petalFall(k, T);
    let px = x0, py = y0, rot = ang, a = alpha, sc = 1;
    if (tf > 0) {
      const sgn = k % 2 ? 1 : -1;
      if (k === 4) {
        // 最后一瓣：落到中线（31.8 s 着地）
        const u2 = prog(T, 28.5, 31.8);
        const e = u2 * u2 * (3 - 2 * u2) * 0.35 + u2 * 0.65;
        const landX = x0 + R * 0.35, landY = Y(0) - R * 0.02;
        px = lerp(x0 + Math.cos(ang) * R * 0.2, landX, e) + Math.sin(u2 * 7) * R * 0.25 * (1 - u2);
        py = lerp(y0 + Math.sin(ang) * R * 0.2, landY, e);
        rot = ang + sgn * u2 * 2.4 + Math.sin(u2 * 5) * 0.3;
        rot = lerp(rot, 0.12, ss(0.85, 1, u2));
        sc = lerp(1, 0.55, u2);
        a = alpha;
      } else {
        px = x0 + Math.cos(ang) * R * 0.2 + sgn * Math.sin(tf * 1.4 + k) * R * 0.45 * Math.min(1, tf) + sgn * tf * R * 0.18;
        py = y0 + Math.sin(ang) * R * 0.2 + tf * tf * R * 0.35 + tf * R * 0.5;
        rot = ang + sgn * tf * 1.6;
        a = alpha * (1 - ss(1.6, 3.0, tf));
        sc = lerp(1, 0.6, clamp(tf / 3));
      }
    }
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const L = R * 0.62 * sc;
    const pts = PETAL.map(([x, y]) => [px + (x * ca - y * sa) * L, py + (x * sa + y * ca) * L]);
    if (k < 4 || tf <= 0) a *= tf > 0 ? 1 : stemA;
    strokePart(pts, clamp(drawP * 1.5 - k * 0.1), C.p90, LW * 1.6, a);
    // 花瓣脉络
    const vein = [[px, py], [px + ca * L * 0.7, py + sa * L * 0.7]];
    strokePart(vein, clamp(drawP * 1.5 - k * 0.1 - 0.3), C.p50, LW * 0.9, a * 0.6);
  }
  // 花心
  alpha *= stemA;
  circle(x0, y0, R * 0.13, C.p90, LW * 1.5, alpha * clamp(drawP * 2), C.p10);
  for (let i = 1; i < 30; i++) {
    const a = i * GOLD, r = R * 0.022 * Math.sqrt(i);
    circle(x0 + Math.cos(a) * r, y0 + Math.sin(a) * r, R * 0.009, C.p70, 0, alpha * clamp(drawP * 2 - 0.5), C.p70);
  }
}

// 侧脸（面朝左），单位高度 1；mind = 心之所在
const PROFILE = smooth([
  [0.33, 1.02], [0.31, 0.8], [0.31, 0.64], [0.4, 0.46], [0.42, 0.3], [0.37, 0.13], [0.24, 0.02], [0.05, -0.02], [-0.12, 0.02],
  [-0.24, 0.12], [-0.3, 0.25], [-0.31, 0.33], [-0.35, 0.39], [-0.41, 0.46], [-0.36, 0.5], [-0.33, 0.52], [-0.35, 0.56], [-0.31, 0.585],
  [-0.34, 0.615], [-0.3, 0.66], [-0.29, 0.72], [-0.2, 0.77], [-0.1, 0.8], [-0.06, 0.88], [-0.06, 1.02],
], 10);
const MIND = [0.06, 0.34];
function profile(x0, y0, Hh, p, alpha) {
  // (x0, y0) = 心的位置；Hh = 头像高度
  const pts = PROFILE.map(([x, y]) => [x0 + (x - MIND[0]) * Hh, y0 + (y - MIND[1]) * Hh]);
  strokePart(pts, p, C.p100, LW * 2.2, alpha);
  // 眼
  if (p > 0.7) circle(x0 + (-0.22 - MIND[0]) * Hh, y0 + (0.31 - MIND[1]) * Hh, Hh * 0.008, C.p100, 0, alpha * prog(p, 0.7, 0.9), C.p100);
}

// 弦：两端琴钉；位移为驻波（基频 + 二次谐波），用若干次曝光做出“振动的虚影”
function string(xa, ya, xb, yb, amp, phase, alpha, extra = null) {
  const N = 90;
  const dx = xb - xa, dy = yb - ya, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
  const shots = amp > 0.5 ? 7 : 1;
  for (let s = 0; s < shots; s++) {
    const ph = phase + (s / shots) * Math.PI * 2;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      let d = amp * (Math.sin(Math.PI * t) * Math.cos(ph) + 0.25 * Math.sin(2 * Math.PI * t) * Math.cos(2 * ph + 0.7));
      if (extra) d += extra(t);
      pts.push([xa + dx * t + nx * d, ya + dy * t + ny * d]);
    }
    strokePart(pts, 1, C.p100, LW * (shots > 1 ? 1.2 : 1.6), alpha * (shots > 1 ? 0.42 : 1));
  }
  circle(xa, ya, LW * 5, C.p100, 0, alpha, C.p100);
  circle(xb, yb, LW * 5, C.p100, 0, alpha, C.p100);
}

// 同心波纹
function rings(x0, y0, T, spacing, speed, maxR, alpha, width, color = C.p70, fade = 0.9) {
  if (alpha <= 0) return;
  const ph = (T * speed) % spacing;
  for (let r = ph; r < maxR; r += spacing) {
    if (r < spacing * 0.3) continue;
    const a = alpha * Math.pow(1 - r / maxR, fade);
    circle(x0, y0, r, color, width, a);
  }
}

// ---------------------------------------------------------------- 文字
function fontCN(size, w = 400) { return `${w} ${size}px ${CN}, "WenQuanYi Zen Hei", serif`; }
function fontEN(size, w = 500) { return `${w} ${size}px ${EN}, serif`; }
const SZ = {
  cap: PORT ? Math.round(W * 0.056) : Math.round(H * 0.05),
  big: PORT ? Math.round(W * 0.1) : Math.round(H * 0.085),
  en: PORT ? Math.round(W * 0.03) : Math.round(H * 0.03),
};
function lineY(L) {
  if (L.pos === 'q') return PORT ? H * 0.4 : H * 0.34;
  if (L.pos === 'title') return H * 0.5;
  if (L.pos === 'sig') return PORT ? H * 0.45 : H * 0.42;
  return PORT ? H * 0.84 : H * 0.86;
}
function drawText(T) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const L of LINES) {
    if (T < L.t0 - 0.05 || T > L.t1 + 0.05) continue;
    const u0 = T - L.t0;
    let size = L.big ? SZ.big : SZ.cap;
    if (L.pos === 'sig') size = Math.round(SZ.big * 0.9);
    const weight = L.big || L.pos === 'sig' ? 600 : 400;
    g.font = fontCN(size, weight);
    const chars = [...L.cn];
    const sp = size * (L.big ? 0.14 : 0.08);
    let ws = chars.map((c) => g.measureText(c).width);
    let tot = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
    const maxW = W * 0.86;
    if (tot > maxW) {
      size = Math.floor((size * maxW) / tot);
      g.font = fontCN(size, weight);
      ws = chars.map((c) => g.measureText(c).width);
      tot = ws.reduce((a, b) => a + b, 0) + sp * (size / (L.big ? SZ.big : SZ.cap)) * (chars.length - 1);
    }
    const gap = (tot - ws.reduce((a, b) => a + b, 0)) / Math.max(1, chars.length - 1);
    const y = lineY(L);
    const outA = 1 - ss(L.t1 - 0.55, L.t1, T);
    // 可读性：标题后面铺一层纸色光晕
    if (L.pos === 'title' || L.pos === 'sig') {
      const a = ss(L.t0 - 0.4, L.t0 + 0.6, T) * outA;
      const gr = g.createRadialGradient(cx, y, 0, cx, y, tot * 0.75);
      gr.addColorStop(0, 'rgba(244,247,251,0.92)');
      gr.addColorStop(0.6, 'rgba(244,247,251,0.6)');
      gr.addColorStop(1, 'rgba(244,247,251,0)');
      g.globalAlpha = a;
      g.fillStyle = gr;
      g.fillRect(cx - tot, y - size * 2.4, tot * 2, size * 4.8);
    }
    let x = cx - tot / 2;
    chars.forEach((ch, i) => {
      const ti = i * (L.big ? 0.09 : 0.045);
      const f = eo(prog(u0, ti, ti + (L.big ? 0.9 : 0.6)));
      const a = f * outA;
      if (a > 0.003) {
        g.font = fontCN(size, weight);
        g.globalAlpha = a;
        g.filter = f < 0.98 ? `blur(${((1 - f) * size * 0.12).toFixed(1)}px)` : 'none';
        g.fillStyle = C.p100;
        g.fillText(ch, x + ws[i] / 2, y + (1 - f) * size * 0.2);
      }
      x += ws[i] + gap;
    });
    g.filter = 'none';
    // 英文
    const es = L.big ? Math.round(SZ.en * 1.15) : SZ.en;
    const enStart = Math.min(1.0, chars.length * 0.045 + 0.35);
    const ea = ss(enStart, enStart + 0.7, u0) * outA;
    if (ea > 0.003) {
      g.font = fontEN(es, 500);
      g.letterSpacing = `${(es * 0.28 * (1 + (1 - ea) * 0.5)).toFixed(1)}px`;
      g.globalAlpha = ea * 0.95;
      g.fillStyle = C.p60;
      let ew = g.measureText(L.en).width;
      let es2 = es;
      while (ew > W * 0.9 && es2 > 10) { es2 -= 1; g.font = fontEN(es2, 500); g.letterSpacing = `${(es2 * 0.28).toFixed(1)}px`; ew = g.measureText(L.en).width; }
      const ey = y + size * 0.62 + es2 * 1.5;
      g.fillText(L.en, cx + es2 * 0.14, ey);
      g.letterSpacing = '0px';
      if (L.sub) {
        g.font = fontCN(Math.round(SZ.cap * 0.42), 400);
        g.globalAlpha = ea * 0.85;
        g.fillStyle = C.p70;
        g.fillText(L.sub, cx, ey + es2 * 2.2);
      }
    }
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- 场景布局
// 横屏左右排布；竖屏上下排布
const POS = PORT
  ? { side: (k) => [0, k < 0 ? -1.0 : 0.78], A: [0, -0.62], B: [0, 0.5], headH: 0.95, strA: [[-0.8, -0.42], [0.8, -0.42]], strB: [[-0.8, 0.42], [0.8, 0.42]], spread: 1.0 }
  : { side: (k) => [k * 1.22, -0.08], A: [-0.95, -0.08], B: [1.0, -0.08], headH: 1.05, strA: [[-1.45, -0.08], [-0.18, -0.08]], strB: [[0.18, -0.08], [1.45, -0.08]], spread: 1.0 };
const P = (p) => [X(p[0]), Y(p[1])];

// 世界小图（向日葵 + 雪花 + 螺旋），围绕 A
function worldCluster(T, p, alpha) {
  if (alpha <= 0) return;
  const [ax, ay] = P(POS.A);
  const s = u * (PORT ? 0.9 : 1);
  sunflower(ax - s * 0.13, ay - s * 0.13, s * 0.2, SEEDS * eo(clamp(p * 1.3)), alpha, T);
  snowflake(ax + s * 0.2, ay - s * 0.02, s * 0.15, [0, 1, 2, 3, 4, 5].map((k) => clamp(p * 2.2 - 0.3 - k * 0.08)), alpha, 0.2);
  fibonacci(ax - s * 0.05, ay + s * 0.24, s * 0.36, FIB.map((_, i) => clamp(p * 2.5 - 0.6 - i * 0.1)), clamp(p * 1.8 - 0.8), alpha);
}

// ---------------------------------------------------------------- 主渲染
function renderAt(T) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.filter = 'none';
  paper();

  const center = [X(0), Y(0)];
  // ---------- 0–6：一条线 + 提问
  if (T < 6.2) {
    const p = eo(prog(T, 0.4, 2.6));
    const shrink = eio(prog(T, 5.4, 6.0));
    const half = (PORT ? 0.78 : 1.25) * u * p * (1 - shrink);
    const ly = PORT ? Y(0.12) : Y(0.16);
    strokePart([[cx - half, ly], [cx + half, ly]], 1, C.p100, LW * 1.6, 1);
    if (shrink > 0) circle(cx, lerp(ly, Y(-0.08), shrink), LW * 3.5, C.p100, 0, 1, C.p100);
  }

  // ---------- 6–18：秩序
  // 向日葵
  if (T >= 5.95 && T < 18.6) {
    const n = 1 + (SEEDS - 1) * eio(prog(T, 6.0, 10.4));
    const mv = eio(prog(T, 10.2, 10.9));
    const pos = POS.side(-1);
    const x = lerp(X(0), X(pos[0]), mv), y = lerp(Y(PORT ? -0.1 : -0.1), Y(pos[1]), mv);
    const R = lerp(PORT ? 0.72 : 0.6, PORT ? 0.34 : 0.38, mv) * u;
    const a = 1 - ss(17.6, 18.4, T);
    // 每颗钟琴种子发出一圈淡波纹
    for (const e of evs('seed')) {
      const d = T - e.t;
      if (d < 0 || d > 1.6) continue;
      circle(x, y, R * 0.15 + d * u * 0.5, C.p50, LW, 0.25 * (1 - d / 1.6) * a);
    }
    sunflower(x, y, R, n, a, T);
    // 黄金角标注
    const ann = win(T, 7.0, 7.6, 9.8, 10.3);
    if (ann > 0) {
      const a1 = 1 * GOLD - Math.PI / 2, a2 = 2 * GOLD - Math.PI / 2;
      const rr = R * 0.42;
      strokePart([[x, y], [x + Math.cos(a1) * rr, y + Math.sin(a1) * rr]], 1, C.p80, LW * 1.4, ann);
      strokePart([[x, y], [x + Math.cos(a2) * rr, y + Math.sin(a2) * rr]], 1, C.p80, LW * 1.4, ann);
      strokePart(arcPts(x, y, rr * 0.45, a1, a2), eo(prog(T, 7.3, 8.3)), C.p80, LW * 2.0, ann);
      const am = (a1 + a2) / 2;
      const lx = x + Math.cos(am) * rr * 0.8, lyy = y + Math.sin(am) * rr * 0.8;
      g.font = `600 ${Math.round(u * 0.075)}px ${EN}, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const tw = g.measureText('137.5°').width;
      g.globalAlpha = ann * 0.92;
      g.fillStyle = C.p10;
      g.beginPath(); g.roundRect(lx - tw / 2 - u * 0.025, lyy - u * 0.05, tw + u * 0.05, u * 0.1, u * 0.02); g.fill();
      g.strokeStyle = C.p40; g.lineWidth = LW * 0.8; g.stroke();
      g.globalAlpha = ann;
      g.fillStyle = C.p80;
      g.fillText('137.5°', lx, lyy);
    }
  }
  // 雪花
  if (T >= 10.4 && T < 18.6) {
    const armP = [0, 1, 2, 3, 4, 5].map((k) => prog(T, 10.5 + k * 0.75, 10.5 + k * 0.75 + 0.7));
    const mv = eio(prog(T, 14.2, 14.9));
    const pos = POS.side(1);
    const y0 = PORT ? 0.15 : -0.1;
    const x = lerp(X(0), X(pos[0]), mv), y = lerp(Y(y0), Y(pos[1]), mv);
    const R = lerp(PORT ? 0.58 : 0.6, PORT ? 0.34 : 0.36, mv) * u;
    const a = 1 - ss(17.6, 18.4, T);
    for (const e of evs('arm')) {
      const d = T - e.t;
      if (d < 0 || d > 1.2) continue;
      circle(x, y, R * (0.3 + d * 0.9), C.p50, LW, 0.3 * (1 - d / 1.2) * a);
    }
    snowflake(x, y, R, armP, a, (T - 10.5) * 0.02);
  }
  // 斐波那契
  if (T >= 14.9 && T < 18.6) {
    const sqP = FIB.map((_, i) => prog(T, 15.0 + i * 0.375, 15.0 + i * 0.375 + 0.35));
    const sp = eio(prog(T, 16.5, 17.8));
    const a = 1 - ss(17.6, 18.4, T);
    fibonacci(X(0), Y(PORT ? 0 : -0.04), u * (PORT ? 1.05 : 1.15), sqP, sp, a);
  }

  // ---------- 18–30：残缺
  // 机器圆
  if (T >= 18.5 && T < 24.6) {
    const pos = PORT ? [0, -0.62] : [-0.72, -0.06];
    const R = u * (PORT ? 0.38 : 0.42);
    const p = eio(prog(T, 18.75, 19.3));
    const a = 1 - ss(23.4, 24.2, T);
    const [x, y] = P(pos);
    circle(x, y, LW * 3, C.p70, 0, a * ss(18.5, 18.75, T), C.p70);
    const rl = win(T, 18.6, 18.75, 19.3, 19.8);
    strokePart([[x, y], [x + Math.cos(-Math.PI / 2 + p * Math.PI * 2) * R, y + Math.sin(-Math.PI / 2 + p * Math.PI * 2) * R]], 1, C.p50, LW, a * rl);
    strokePart(arcPts(x, y, R, -Math.PI / 2, Math.PI * 1.5, 180), p, C.p80, LW * 1.4, a);
    if (p >= 1) {
      // 冷冰冰的刻度
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        const l = k % 6 === 0 ? 0.06 : 0.03;
        strokePart([[x + Math.cos(ang) * R, y + Math.sin(ang) * R], [x + Math.cos(ang) * R * (1 - l), y + Math.sin(ang) * R * (1 - l)]], 1, C.p50, LW, a * ss(19.3, 19.8, T) * 0.7);
      }
    }
  }
  // 一笔圆
  if (T >= 20.9 && T < 24.6) {
    const pos = PORT ? [0, 0.42] : [0.72, -0.06];
    const [x, y] = P(pos);
    const p = prog(T, 21.0, 22.6);
    const pe = 1 - Math.pow(1 - p, 1.6);
    enso(x, y, u * (PORT ? 0.38 : 0.42), pe, 1 - ss(23.6, 24.4, T));
  }
  // 花
  if (T >= 23.8 && T < 33) {
    const [x, y] = P(PORT ? [0, -0.45] : [0, -0.42]);
    const R = u * (PORT ? 0.42 : 0.36);
    const drawP = prog(T, 24.0, 25.4);
    const stemA = 1 - ss(28.8, 29.8, T);
    const a = 1 - ss(32.3, 32.9, T) * 1;
    flower(x, y, R, drawP, T, a, stemA);
  }

  // ---------- 30–33：中线；落下的花瓣让它轻轻一颤
  if (T >= 29.9 && T < 33.2) {
    const p = eo(prog(T, 30.0, 30.9));
    const half = (PORT ? 0.8 : 1.45) * u * p;
    const ly = Y(0);
    const land = T - 31.8;
    const xl = X(0) + u * 0.36 * 0.36 / 0.36 * (PORT ? 0.42 / 0.36 : 1);
    const bump = (t) => 0;
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const x = cx - half + (2 * half * i) / 120;
      let d = 0;
      if (land > 0) d = u * 0.012 * Math.exp(-land * 2.2) * Math.sin(land * 22) * Math.exp(-Math.pow((x - (X(0) + u * 0.13)) / (u * 0.35), 2));
      pts.push([x, ly + d]);
    }
    const split = eio(prog(T, 32.7, 33.0));
    if (split <= 0) strokePart(pts, 1, C.p100, LW * 1.8, 1);
  }

  // ---------- 33–38：两根弦
  if (T >= 32.7 && T < 38.5) {
    const split = eio(prog(T, 32.7, 33.0));
    const a = 1 - ss(37.8, 38.4, T);
    const [a0, a1] = POS.strA.map(P), [b0, b1] = POS.strB.map(P);
    const mid = [X(0), Y(0)];
    const mixp = (p, q) => [lerp(mid[0] + (p[0] - mid[0]) * 1.0, p[0], 1), lerp(p[1], p[1], 1)];
    // 拨弦：A 弦在 33.0 被拨，振幅指数衰减；B 弦 33.6 起被“带响”
    const tA = T - 33.0, tB = T - 33.6;
    const ampA = tA < 0 ? 0 : u * 0.11 * Math.exp(-tA / 1.6);
    const ampB = tB < 0 ? 0 : u * 0.075 * (1 - Math.exp(-tB / 0.7)) * Math.exp(-Math.max(0, tB - 1.2) / 2.2);
    // 拨之前的一瞬：被手指拉成三角形
    const pre = win(T, 32.82, 32.95, 32.98, 33.0);
    const tri = (t) => -u * 0.11 * pre * (t < 0.3 ? t / 0.3 : (1 - t) / 0.7);
    const lerpP = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k)];
    const A0 = lerpP(PORT ? [X(-0.8), Y(0)] : [X(-1.45), Y(0)], a0, split), A1 = lerpP(PORT ? [X(0.8), Y(0)] : mid, a1, split);
    const B0 = lerpP(PORT ? [X(-0.8), Y(0)] : mid, b0, split), B1 = lerpP(PORT ? [X(0.8), Y(0)] : [X(1.45), Y(0)], b1, split);
    string(A0[0], A0[1], A1[0], A1[1], ampA, tA * 38, a, tri);
    string(B0[0], B0[1], B1[0], B1[1], ampB, tB * 38, a);
    // 同频提示：两弦中点之间的淡淡音波
    const link = win(T, 33.7, 34.3, 37.4, 38.4);
    if (link > 0) {
      const ma = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2], mb = [(B0[0] + B1[0]) / 2, (B0[1] + B1[1]) / 2];
      for (let k = 0; k < 6; k++) {
        const ph = ((T - 33.6) * 0.9 + k / 6) % 1;
        const x = lerp(ma[0], mb[0], ph), y = lerp(ma[1], mb[1], ph);
        const dir = Math.atan2(mb[1] - ma[1], mb[0] - ma[0]);
        strokePart(arcPts(x, y, u * 0.09, dir - 0.5, dir + 0.5, 16), 1, C.p50, LW * 1.3, link * 0.6 * Math.sin(Math.PI * ph));
      }
    }
  }

  // ---------- 38–57：世界与心
  const worldA = ss(38.2, 38.8, T) * (1 - ss(56.4, 57.6, T));
  if (T >= 38.0 && T < 58) {
    const climax = ss(45.0, 46.0, T);
    const dim = 1 - 0.55 * ss(48.8, 49.8, T);
    // 世界的波纹（每拍一圈，向四周扩散）
    const [ax, ay] = P(POS.A), [bx, by] = P(POS.B);
    if (T < 46.5) {
      for (const e of evs('wave')) {
        const d = T - e.t;
        if (d < 0 || d > 3.2) continue;
        circle(ax, ay, u * (0.32 + d * 0.72), C.p60, LW * 1.5, 0.55 * (1 - d / 3.2) * (1 - climax));
      }
    }
    // 心里的回响：41.0 起逐渐变强，41.7 起开始向外发出自己的波纹
    const heart = ss(39.8, 41.7, T);
    if (heart > 0 && T < 46.5) {
      for (const e of evs('wave')) {
        const d = T - e.t - 1.25;
        if (d < 0 || d > 2.6 || e.t < 39.7) continue;
        const r = u * (0.04 + d * (e.t > 41.6 ? 0.7 : 0.12));
        circle(bx, by, r, C.p70, LW * 1.5, heart * 0.6 * (1 - d / 2.6) * (1 - climax));
      }
      circle(bx, by, u * 0.035 * (1 + 0.5 * pulse('wave', T - 1.25, 0.2)), C.p70, LW * 1.5, heart * (1 - climax * 0.4), C.p40);
    }
    // 45 s：两个波源同时持续发波 → 干涉条纹（莫尔纹）
    if (climax > 0) {
      const beat = pulse('beat', T, 0.18);
      const sp = u * 0.07;
      const maxR = Math.hypot(W, H) * 1.05;
      const al = 0.42 * climax * dim * (1 + 0.5 * beat) * (1 - ss(56.0, 57.4, T));
      rings(ax, ay, T, sp, u * 0.42, maxR, al, LW * 1.25, C.p70, 0.6);
      rings(bx, by, T, sp, u * 0.42, maxR, al, LW * 1.25, C.p70, 0.6);
      circle(bx, by, u * 0.035, C.p70, LW * 1.5, climax * dim, C.p40);
    }
    // 图形本身
    const wp = prog(T, 38.3, 40.0);
    worldCluster(T, wp, worldA * (1 - 0.6 * climax) * dim);
    profile(bx, by, u * POS.headH, eio(prog(T, 38.4, 40.0)), worldA * (1 - 0.45 * climax) * dim);
  }

  // ---------- 57–63：回到一条线
  if (T >= 56.8) {
    const p = eo(prog(T, 57.0, 58.6));
    const half = (PORT ? 0.62 : 0.9) * u * p;
    const ly = PORT ? H * 0.585 : H * 0.655;
    strokePart([[cx - half, ly], [cx + half, ly]], 1, C.p100, LW * 1.4, 1 - ss(61.8, 62.6, T));
    // 线上一个小小的驻波，余音
    const amp = u * 0.02 * Math.exp(-Math.max(0, T - 57.0) / 2.0) * p;
    if (amp > 0.5) string(cx - half, ly, cx + half, ly, amp, (T - 57) * 30, 0.6 * (1 - ss(61.8, 62.6, T)));
  }

  // ---------- 文字
  drawText(T);

  // ---------- 边框 + 淡入淡出
  const frameA = ss(0.2, 1.4, T) * (1 - ss(62.0, 62.9, T));
  g.globalAlpha = 0.55 * frameA;
  g.strokeStyle = C.p30;
  g.lineWidth = LW * 1.2;
  const m = Math.min(W, H) * 0.035;
  g.strokeRect(m, m, W - 2 * m, H - 2 * m);
  const fade = 1 - ss(0, 0.5, T) + ss(62.3, 63.0, T);
  if (fade > 0) {
    g.globalAlpha = clamp(fade);
    g.fillStyle = C.p10;
    g.fillRect(0, 0, W, H);
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- 导出
function grab() {
  const d = g.getImageData(0, 0, W, H).data;
  // RGBA → base64（分块避免超长字符串拼接）
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < d.length; i += CH) s += String.fromCharCode.apply(null, d.subarray(i, i + CH));
  return btoa(s);
}
async function init() {
  await Promise.all([
    document.fonts.load(fontCN(40, 400), '美'), document.fonts.load(fontCN(40, 600), '美'),
    document.fonts.load(fontEN(20, 500), 'A'), document.fonts.load(fontEN(20, 600), 'A'),
  ]);
  EV = (await (await fetch('events.json')).json()).events;
  makeGrain();
  return { W, H };
}
window.film = { init, renderAt, grab };
window.filmReady = init().then((r) => {
  if (qs.has('T')) renderAt(+qs.get('T'));
  window.filmDone = true;
  return r;
}).catch((e) => { window.filmError = String((e && e.stack) || e); });
