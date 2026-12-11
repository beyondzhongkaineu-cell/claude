'use strict';
// 《无用之用 · 什么是美》—— 纸雕剧场风格，Canvas 2D 逐帧绘制（画面是时间 T 的纯函数）
// 时间轴与配乐共用一张表（music/compose_v2.py 导出 events.json）：3/4 拍，90 BPM，1 拍 2/3 s，1 小节 2 s
//   0–6    夜：纸星星垂下，长笛每个音点亮一颗星；“什么是美？”
//   6–18   活下去：白天的田野；10.0 起火 / 水 / 粮食 / 屋顶每拍弹出一个；山崖升起，镜头推进洞口
//   18–30  洞穴：火把光；手印每拍喷出一只，野猪壁画从左到右显影；“他们还是画了”
//   30–38  骨笛：鹤骨笛升起，每个笛音从对应孔里飘出一片纸花瓣
//   38–44  留白：纸月亮升起，《庄子·人间世》；月亮变成太阳
//   44–58  花开：山坡升起，每拍开两朵纸花，纸鸟飞过；52.0 标题
//   58–66  黄昏：落日，“无用之用”纸印章落下，淡出

// ================= 文案（字体子集工具只从 TEXT 与 END 两个标记之间取字） =================
/*TEXT*/
const LINES = [
  { t0: 0.6, t1: 5.5, cn: '什么是美？', en: 'What is beauty?', pos: 'q', tone: 'dark', scale: 1.6 },
  { t0: 6.7, t1: 9.9, cn: '活下去，需要很多有用的东西', en: 'To stay alive, we need a great many useful things', pos: 'top', tone: 'light' },
  { t0: 14.3, t1: 17.3, cn: '然而，在洞穴深处——', en: 'And yet, deep inside a cave —', pos: 'top', tone: 'light' },
  { t0: 18.7, t1: 22.5, cn: '六万多年前，人已在岩壁上留下手印', en: 'More than 67,000 years ago, people left the outlines of their hands on the rock', pos: 'cave', tone: 'dark', sub: '印尼苏拉威西东南穆纳岛 · 手印距今至少 6.78 万年（Nature 2026）' },
  { t0: 22.8, t1: 26.4, cn: '画，不能充饥', en: 'A painting feeds no one', pos: 'cave', tone: 'dark', sub: '野猪壁画距今至少 4.55 万年（Science Advances 2021）' },
  { t0: 26.67, t1: 29.7, cn: '他们还是画了', en: 'They painted anyway', pos: 'cave', tone: 'dark' },
  { t0: 30.5, t1: 34.2, cn: '约九千年前，贾湖人用鹤骨做笛', en: 'About 9,000 years ago, at Jiahu, people made flutes from crane bones', pos: 'low', tone: 'dark', sub: '河南舞阳贾湖遗址 · 丹顶鹤尺骨（Nature 1999）' },
  { t0: 34.4, t1: 37.8, cn: '笛声挡不了雨，也喂不饱人', en: 'A flute keeps off no rain, and fills no stomach', pos: 'low', tone: 'dark' },
  { t0: 38.6, t1: 43.7, cn: '人皆知有用之用，|而莫知无用之用也', en: 'Everyone knows the use of the useful; no one knows the use of the useless.', pos: 'mid', tone: 'dark', sub: '——《庄子·人间世》' },
  { t0: 44.4, t1: 48.2, cn: '美，不能让我们活下去', en: 'Beauty does not keep us alive', pos: 'top', tone: 'light' },
  { t0: 48.5, t1: 51.8, cn: '却让我们想要活下去', en: 'yet it makes us want to live', pos: 'top', tone: 'light' },
  { t0: 52.0, t1: 57.6, cn: '美，是无用之用', en: 'BEAUTY IS THE USE OF THE USELESS', pos: 'title', tone: 'light', big: true },
  { t0: 58.7, t1: 65.2, cn: '关于“什么是美”，我的第二个回答', en: 'What is beauty? — my second answer', pos: 'sig', tone: 'dark' },
];
const LABELS = ['火', '水', '粮食', '屋顶'];
const SEAL = ['无', '用', '之', '用'];   // 印章读法：右列上→下，左列上→下
/*END*/

// ================= 色板（多色、低饱和；没有任何通用亮蓝） =================
const K = {
  indigo: '#1F2A44', plum: '#3B2A4A', mauve: '#6B4E71', terra: '#B5523B', ochre: '#D9A441', saffron: '#E8B04A',
  sage: '#8FA77A', olive: '#5E6B3A', moss: '#3F5A3A', cream: '#F3E9D8', sand: '#E6D3B3', umber: '#6B4A34',
  rose: '#D98C8C', coral: '#E07A5F', lilac: '#A69CC9', teal: '#5F8F86', peach: '#F2C6A0', redochre: '#9E3B2B', orchid: '#C27B98',
};
const SKY = {
  night: ['#141B30', '#262241', '#47355B'],
  day: ['#E3BB8E', '#EDD3AF', '#F4EADA'],
  flute: ['#211830', '#33263F', '#47344F'],
  quiet: ['#111829', '#1F2A44', '#3B2A4A'],
  dawn: ['#9890C2', '#DCA29E', '#F2C6A0'],
  dusk: ['#1D2640', '#5B4364', '#C48383'],
};
const SKYK = [[0, 'night'], [5.8, 'night'], [7.0, 'day'], [17.9, 'day'], [18.0, 'flute'], [38.0, 'flute'], [39.8, 'quiet'], [42.8, 'quiet'], [44.6, 'dawn'], [58.0, 'dawn'], [61.5, 'dusk']];
const CN = '"WenKai Film"';
const EN = '"Fraunces Film"';

// ================= 工具 =================
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (x, a, b) => clamp((x - a) / (b - a));
const ss = (a, b, x) => { const t = prog(x, a, b); return t * t * (3 - 2 * t); };
const eo = (t) => 1 - Math.pow(1 - t, 3);
const eio = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-5.5 * t) * Math.cos(11 * t));
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (a) => '#' + a.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => lerp(v, B[i], t))); };
const rgba = (c, a) => { const A = hex(c); return `rgba(${A[0]},${A[1]},${A[2]},${a})`; };

// ================= 画布 =================
const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920, H = +qs.get('h') || 1080;
const PORT = H > W;
const cv = document.getElementById('c');
cv.width = W; cv.height = H;
const g = cv.getContext('2d', { willReadFrequently: true });
const u = Math.min(W, H) / 2;
const cx = W / 2, cy = H / 2;
const X = (x) => cx + x * u, Y = (y) => cy + y * u;
const XS = W / 2 / u, YS = H / 2 / u;
const SB = u * 0.02;          // 纸片投影的基准模糊半径

let EV = [];
const evs = (k) => EV.filter((e) => e.kind === k);
function pulse(kind, T, tau = 0.2) {
  let s = 0;
  for (const e of evs(kind)) { const d = T - e.t; if (d >= 0 && d < tau * 6) s += (e.v || 1) * Math.exp(-d / tau); }
  return s;
}

// ================= 纸片绘制 =================
function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
function shade(c, k = 1, dark = 0.34) {
  c.shadowColor = `rgba(26,14,30,${dark})`; c.shadowBlur = SB * k; c.shadowOffsetX = SB * 0.1 * k; c.shadowOffsetY = SB * 0.38 * k;
}
// 一张纸：投影 + 顶边受光 + 底边背光
function pfill(c, path, col, k = 1, rim = true, rule = 'nonzero', sc = 1) {
  c.save(); if (k > 0) shade(c, k); c.fillStyle = col; c.fill(path, rule); c.restore();
  if (rim) {
    c.save(); c.clip(path, rule);
    c.lineWidth = (SB * 0.55) / sc;
    c.strokeStyle = 'rgba(255,248,235,0.17)'; c.translate(0, (SB * 0.18) / sc); c.stroke(path);
    c.translate(0, (-SB * 0.42) / sc); c.strokeStyle = 'rgba(30,15,30,0.10)'; c.stroke(path);
    c.restore();
  }
}
function smoothPath(pts, closed = true, p = new Path2D()) {
  const n = pts.length;
  const P = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  p.moveTo(pts[0][0], pts[0][1]);
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  if (closed) p.closePath();
  return p;
}
function blob(x, y, rx, ry, seed, n = 28, amp = 0.08) {
  const r = rng(seed); const ph = [r() * 6.28, r() * 6.28, r() * 6.28];
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + amp * (Math.sin(3 * a + ph[0]) * 0.6 + Math.sin(5 * a + ph[1]) * 0.3 + Math.sin(9 * a + ph[2]) * 0.2);
    pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  return pts;
}
// 精灵：在离屏画布上画好（含投影），锚点 (ax, ay) 像素
function sprite(w, h, ax, ay, draw) {
  const pad = SB * 3;
  const c = mk(w + pad * 2, h + pad * 2);
  const x = c.getContext('2d');
  x.translate(pad + ax, pad + ay);
  draw(x);
  return { c, ax: pad + ax, ay: pad + ay };
}
function drawSpr(s, x, y, sc = 1, rot = 0, alpha = 1, sy = null) {
  if (alpha <= 0.002 || sc <= 0.001) return;
  g.save();
  g.globalAlpha *= alpha;
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.scale(sc, sy === null ? sc : sy);
  g.drawImage(s.c, -s.ax, -s.ay);
  g.restore();
}

// ================= 山坡（一层一张纸） =================
const PB = PORT ? 1 : 0;
function hillY(L, x) { let y = L.base; for (const [a, f, ph] of L.w) y += a * Math.sin(f * x + ph); return y; }
const HILLS = {
  night: [
    { col: '#4A3A63', base: 0.30 + 0.45 * PB, w: [[0.10, 1.3, 0.4], [0.05, 2.9, 1.7]], depth: 0.25, tin: 0.0, tout: 5.6 },
    { col: '#3A2C4E', base: 0.50 + 0.5 * PB, w: [[0.09, 1.7, 2.1], [0.04, 3.7, 0.3]], depth: 0.5, tin: 0.15, tout: 5.7 },
    { col: '#251C33', base: 0.72 + 0.6 * PB, w: [[0.07, 2.2, 1.0], [0.03, 4.9, 2.6]], depth: 0.9, tin: 0.3, tout: 5.8 },
  ],
  day: [
    { col: '#9DB287', base: -0.02 + 0.3 * PB, w: [[0.07, 1.1, 0.8], [0.03, 2.6, 2.0]], depth: 0.25, tin: 6.1, trees: true },
    { col: K.olive, base: 0.2 + 0.38 * PB, w: [[0.06, 1.6, 2.4], [0.025, 3.3, 0.2]], depth: 0.45, tin: 6.25 },
    { col: K.ochre, base: 0.42 + 0.4 * PB, w: [[0.025, 1.2, 1.1], [0.015, 2.7, 0.5]], depth: 0.7, tin: 6.4, field: true },
    { col: K.terra, base: 0.84 + 0.38 * PB, w: [[0.02, 2.0, 0.3], [0.01, 4.2, 1.2]], depth: 1.0, tin: 6.55, front: true },
  ].concat(PORT ? [{ col: K.umber, base: 1.5, w: [[0.03, 1.7, 0.6]], depth: 1.1, tin: 6.7, front: true }] : []),
  bloom: [
    { col: '#C49AAD', base: 0.12 + 0.35 * PB, w: [[0.08, 1.2, 2.2], [0.04, 2.5, 0.7]], depth: 0.2, tin: 43.9 },
    { col: '#9DB287', base: 0.30 + 0.45 * PB, w: [[0.07, 1.5, 0.6], [0.03, 3.1, 1.9]], depth: 0.4, tin: 44.05, fl: 0 },
    { col: '#6E8A5A', base: 0.52 + 0.5 * PB, w: [[0.06, 1.9, 1.4], [0.03, 3.8, 2.8]], depth: 0.65, tin: 44.2, fl: 1 },
    { col: '#3F5A3A', base: 0.78 + 0.55 * PB, w: [[0.05, 2.3, 2.0], [0.025, 4.4, 0.9]], depth: 0.9, tin: 44.35, fl: 2 },
  ].concat(PORT ? [{ col: '#2C4230', base: 1.5, w: [[0.04, 2.0, 1.1]], depth: 1.05, tin: 44.5 }] : []),
};
const HM = 0.5;   // 左右各留 0.5u 给视差
function makeHill(L, seed) {
  const x0 = -XS - HM, x1 = XS + HM;
  let ymin = 9;
  for (let x = x0; x <= x1; x += 0.02) ymin = Math.min(ymin, hillY(L, x));
  const top = Y(ymin) - SB * 3 - (L.trees ? 0.32 * u : 0);
  const hgt = H + 0.25 * u - top;
  const c = mk((x1 - x0) * u, hgt);
  const k = c.getContext('2d');
  const px = (x) => (x - x0) * u, py = (y) => Y(y) - top;
  const r = rng(seed);
  if (L.trees) {  // 远山上的圆树
    for (let i = 0; i < 9; i++) {
      const x = x0 + 0.3 + (i / 8) * (x1 - x0 - 0.6) + (r() - 0.5) * 0.2;
      const y = hillY(L, x) + 0.01;
      const s = 0.05 + r() * 0.04;
      const trunk = new Path2D(); trunk.rect(px(x) - s * u * 0.1, py(y) - s * u * 1.2, s * u * 0.2, s * u * 1.3);
      pfill(k, trunk, K.umber, 0.5, false);
      const cr = new Path2D(); cr.arc(px(x), py(y) - s * u * 1.6, s * u, 0, Math.PI * 2);
      pfill(k, cr, i % 2 ? K.olive : '#7C8F5C', 0.6);
    }
  }
  const p = new Path2D();
  p.moveTo(0, hgt + 10);
  for (let x = x0; x <= x1 + 0.001; x += 0.02) p.lineTo(px(x), py(hillY(L, x)));
  p.lineTo(c.width, hgt + 10); p.closePath();
  pfill(k, p, L.col, 1.2);
  if (L.field) {   // 麦田的条纹
    k.save(); k.clip(p);
    for (let i = 0; i < 26; i++) {
      const y = hillY(L, 0) + 0.03 + i * 0.03;
      k.strokeStyle = i % 2 ? 'rgba(181,82,59,0.10)' : 'rgba(255,240,210,0.12)';
      k.lineWidth = u * 0.01;
      k.beginPath(); k.moveTo(0, py(y)); k.bezierCurveTo(c.width * 0.3, py(y + 0.02), c.width * 0.6, py(y - 0.02), c.width, py(y)); k.stroke();
    }
    k.restore();
  }
  return { c, x0, top };
}
function drawHill(L, dx, dy) {
  g.drawImage(L.spr.c, X(L.spr.x0) + dx, L.spr.top + dy);
}
const camX = (T) => 0.045 * Math.sin(0.21 * T + 0.4);
function hillLayer(L, T, extraDy = 0) {
  if (T < L.tin - 0.05) return null;
  let dy = (1 - eo(prog(T, L.tin, L.tin + 1.0))) * H * 0.9;
  if (L.tout !== undefined) dy += eio(prog(T, L.tout, L.tout + 0.9)) * H * 0.9;
  if (dy >= H * 0.95) return null;
  const dx = -camX(T) * L.depth * u;
  drawHill(L, dx, dy + extraDy);
  return { dx, dy: dy + extraDy };
}

// ================= 小物件精灵 =================
function star5(c, r, k = 0.45) {
  const p = new Path2D();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * k : r;
    if (i === 0) p.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else p.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  p.closePath(); return p;
}
function petalPath(len, wid) {
  const p = new Path2D();
  p.moveTo(0, 0);
  p.bezierCurveTo(wid * 0.9, -len * 0.2, wid * 0.7, -len * 0.8, 0, -len);
  p.bezierCurveTo(-wid * 0.7, -len * 0.8, -wid * 0.9, -len * 0.2, 0, 0);
  p.closePath(); return p;
}
const S = {};   // 精灵表
function buildSprites() {
  // 星星
  S.stars = [K.cream, K.saffron, K.peach, K.lilac, K.rose].map((col) => sprite(0.16 * u, 0.16 * u, 0.08 * u, 0.08 * u, (c) => {
    pfill(c, star5(c, 0.07 * u), col, 0.8);
    const inner = star5(c, 0.032 * u); c.fillStyle = 'rgba(255,255,255,0.18)'; c.fill(inner);
  }));
  // 弯月（夜）
  S.crescent = sprite(0.34 * u, 0.34 * u, 0.17 * u, 0.17 * u, (c) => {
    const p = new Path2D(); p.arc(0, 0, 0.15 * u, 0, Math.PI * 2);
    const q = new Path2D(); q.arc(0.07 * u, -0.04 * u, 0.13 * u, 0, Math.PI * 2);
    const tmp = mk(0.34 * u, 0.34 * u); const t = tmp.getContext('2d'); t.translate(0.17 * u, 0.17 * u);
    t.fillStyle = K.cream; t.fill(p); t.globalCompositeOperation = 'destination-out'; t.fill(q);
    c.save(); shade(c, 1); c.drawImage(tmp, -0.17 * u, -0.17 * u); c.restore();
  });
  // 纸花瓣
  S.petals = [K.rose, K.coral, K.saffron, K.lilac, K.peach, K.teal, K.sage, K.cream, K.orchid].map((col) => sprite(0.08 * u, 0.12 * u, 0.04 * u, 0.1 * u, (c) => {
    pfill(c, petalPath(0.085 * u, 0.05 * u), col, 0.7);
    c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = u * 0.004;
    c.beginPath(); c.moveTo(0, -0.01 * u); c.quadraticCurveTo(0.004 * u, -0.045 * u, 0, -0.07 * u); c.stroke();
  }));
  // 白天的太阳与云
  S.daySun = sprite(0.4 * u, 0.4 * u, 0.2 * u, 0.2 * u, (c) => {
    const a = new Path2D(); a.arc(0, 0, 0.13 * u, 0, Math.PI * 2); pfill(c, a, K.saffron, 1);
    const b = new Path2D(); b.arc(-0.015 * u, -0.015 * u, 0.09 * u, 0, Math.PI * 2); pfill(c, b, '#F0C468', 0.6);
  });
  S.clouds = [0, 1, 2].map((i) => sprite(0.6 * u, 0.25 * u, 0.3 * u, 0.15 * u, (c) => {
    const r = rng(40 + i); const p = new Path2D();
    for (let k = 0; k < 4; k++) p.arc((-0.18 + k * 0.12 + (r() - 0.5) * 0.04) * u, (-0.02 - r() * 0.05) * u, (0.06 + r() * 0.04) * u, 0, Math.PI * 2);
    p.rect(-0.24 * u, -0.03 * u, 0.48 * u, 0.06 * u);
    pfill(c, p, K.cream, 0.8, false);
  }));
  buildItems();
  buildCave();
  buildFlute();
  buildBloom();
}

// ---- 有用之物：火、水、粮食、屋顶（锚点在底部中心，高度 s 像素）
function buildItems() {
  const s = POS.items.s * u;
  S.logs = sprite(s, s * 0.5, s * 0.5, s * 0.35, (c) => {
    const r = rng(3);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2; const st = new Path2D();
      st.ellipse(Math.cos(a) * s * 0.3, s * 0.02 + Math.sin(a) * s * 0.06, s * (0.07 + r() * 0.02), s * 0.045, 0, 0, Math.PI * 2);
      pfill(c, st, i % 2 ? '#8C7A86' : '#A3929B', 0.6);
    }
    for (const a of [-0.32, 0.32]) {
      c.save(); c.rotate(a);
      const l = new Path2D(); l.roundRect(-s * 0.3, -s * 0.06, s * 0.6, s * 0.075, s * 0.035); pfill(c, l, a < 0 ? K.umber : '#4F3626', 0.8);
      c.restore();
    }
  });
  S.water = sprite(s * 0.9, s * 1.1, s * 0.45, s * 1.0, (c) => {
    const rip = new Path2D(); rip.ellipse(0, -s * 0.01, s * 0.38, s * 0.07, 0, 0, Math.PI * 2); pfill(c, rip, '#4E7A72', 0.6);
    const drop = (k, dy) => { const p = new Path2D(); p.moveTo(0, (-0.95 * k + dy) * s); p.quadraticCurveTo(0.33 * k * s, (-0.58 * k + dy) * s, 0.3 * k * s, (-0.35 * k + dy) * s); p.arc(0, (-0.35 * k + dy) * s, 0.3 * k * s, 0, Math.PI, false); p.quadraticCurveTo(-0.33 * k * s, (-0.58 * k + dy) * s, 0, (-0.95 * k + dy) * s); p.closePath(); return p; };
    pfill(c, drop(1, -0.04), K.teal, 1.1);
    pfill(c, drop(0.68, -0.06), '#7FAAA0', 0.7);
    pfill(c, drop(0.36, -0.08), '#A9C9BF', 0.5);
    const hl = new Path2D(); hl.ellipse(-0.12 * s, -0.5 * s, 0.035 * s, 0.08 * s, 0.4, 0, Math.PI * 2); c.fillStyle = 'rgba(255,250,240,0.55)'; c.fill(hl);
  });
  S.grain = sprite(s, s * 1.1, s * 0.5, s * 1.02, (c) => {
    const r = rng(11);
    const stalks = [];
    for (let i = 0; i < 7; i++) {
      const a = -0.42 + (i / 6) * 0.84 + (r() - 0.5) * 0.06;
      const L = s * (0.72 + r() * 0.12);
      const bx = Math.sin(a) * L, by = -Math.cos(a) * L - s * 0.04;
      stalks.push([a, bx, by]);
      c.save(); shade(c, 0.4); c.strokeStyle = '#B9862F'; c.lineWidth = s * 0.022; c.lineCap = 'round';
      c.beginPath(); c.moveTo(Math.sin(a) * s * 0.1, -s * 0.02); c.quadraticCurveTo(bx * 0.6, by * 0.6, bx, by); c.stroke(); c.restore();
    }
    for (const [a, bx, by] of stalks) {   // 下垂的谷穗
      const dir = a < 0 ? -1 : 1;
      for (let k = 0; k < 7; k++) {
        const t = k / 6;
        const ex = bx + dir * t * s * 0.12 + Math.sin(t * 9) * s * 0.012, ey = by + t * t * s * 0.14 - t * s * 0.06;
        const e = new Path2D(); e.ellipse(ex, ey, s * 0.03, s * 0.048, dir * 0.6 + t, 0, Math.PI * 2);
        pfill(c, e, k % 2 ? K.saffron : '#D9A441', 0.45, false);
      }
    }
    const band = new Path2D(); band.roundRect(-s * 0.1, -s * 0.3, s * 0.2, s * 0.065, s * 0.02); pfill(c, band, K.terra, 0.7);
    const cut = new Path2D(); cut.ellipse(0, -s * 0.01, s * 0.11, s * 0.03, 0, 0, Math.PI * 2); pfill(c, cut, '#8A6A3A', 0.5, false);
  });
  S.hut = sprite(s * 1.1, s * 1.1, s * 0.55, s * 1.02, (c) => {
    const wall = new Path2D(); wall.roundRect(-s * 0.31, -s * 0.44, s * 0.62, s * 0.44, [s * 0.04, s * 0.04, 0, 0]); pfill(c, wall, K.terra, 1);
    const door = new Path2D(); door.moveTo(-s * 0.08, 0); door.lineTo(-s * 0.08, -s * 0.18); door.arc(0, -s * 0.18, s * 0.08, Math.PI, 0); door.lineTo(s * 0.08, 0); door.closePath(); pfill(c, door, '#4F3626', 0.5);
    const roof = new Path2D(); roof.moveTo(-s * 0.47, -s * 0.36); roof.quadraticCurveTo(-s * 0.2, -s * 0.62, -s * 0.03, -s * 0.97); roof.quadraticCurveTo(0, -s * 1.0, s * 0.03, -s * 0.97); roof.quadraticCurveTo(s * 0.2, -s * 0.62, s * 0.47, -s * 0.36); roof.quadraticCurveTo(0, -s * 0.31, -s * 0.47, -s * 0.36); roof.closePath();
    pfill(c, roof, K.ochre, 1.2);
    c.save(); c.clip(roof); c.strokeStyle = 'rgba(107,74,52,0.35)'; c.lineWidth = s * 0.012;
    for (let i = 0; i < 6; i++) { const y = -s * (0.45 + i * 0.09); c.beginPath(); c.moveTo(-s * 0.5, y); c.quadraticCurveTo(0, y + s * 0.04, s * 0.5, y); c.stroke(); }
    c.restore();
    const eave = new Path2D(); eave.moveTo(-s * 0.5, -s * 0.37); eave.quadraticCurveTo(0, -s * 0.29, s * 0.5, -s * 0.37); eave.lineTo(s * 0.46, -s * 0.33); eave.quadraticCurveTo(0, -s * 0.25, -s * 0.46, -s * 0.33); eave.closePath(); pfill(c, eave, K.saffron, 0.6);
  });
}
function flamePath(h, w, tipx) {
  const p = new Path2D();
  p.moveTo(-w, 0);
  p.bezierCurveTo(-w * 1.15, -h * 0.45, tipx - w * 0.35, -h * 0.72, tipx, -h);
  p.bezierCurveTo(tipx + w * 0.35, -h * 0.72, w * 1.15, -h * 0.45, w, 0);
  p.bezierCurveTo(w * 0.6, h * 0.22, -w * 0.6, h * 0.22, -w, 0);
  p.closePath(); return p;
}
function drawFire(x, y, s, T) {
  drawSpr(S.logs, x, y, 1);
  const layers = [[K.coral, 0.78, 0.24, 0], [K.saffron, 0.58, 0.17, 1.3], [K.cream, 0.34, 0.09, 2.6]];
  g.save(); g.translate(x, y - s * 0.08);
  for (const [col, h, w, ph] of layers) {
    const hh = s * h * (1 + 0.07 * Math.sin(T * 9.3 + ph) + 0.04 * Math.sin(T * 15.1 + ph * 2));
    const tip = s * w * 0.35 * Math.sin(T * 5.7 + ph);
    g.save(); if (col === K.coral) shade(g, 0.8); g.fillStyle = col; g.fill(flamePath(hh, s * w, tip)); g.restore();
  }
  g.restore();
}

// ---- 山崖与洞口（矢量，推镜头时保持清晰）
function cliffPaths() {
  const k = POS.cliff.k, oy = POS.cliff.y;
  const P = (x, y) => [X(x * k), Y(y * k + oy)];
  const ridge = [[-1.45, 2.4], [-1.32, 0.3], [-1.05, -0.2], [-0.62, -0.48], [-0.15, -0.6], [0.32, -0.55], [0.78, -0.36], [1.15, 0.02], [1.34, 0.55], [1.45, 2.4]];
  const back = smoothPath(ridge.map(([x, y]) => P(x * 1.06, y * 1.08 - 0.06)));
  const main = smoothPath(ridge.map(([x, y]) => P(x, y)));
  const band1 = smoothPath(ridge.map(([x, y]) => P(x * 0.8, y * 0.78 + 0.24)));
  const band2 = smoothPath(ridge.map(([x, y]) => P(x * 0.62, y * 0.6 + 0.44)));
  const mouth = (s) => {
    const p = new Path2D();
    const [ax, ay] = P(-0.3 * s, 0.37), [bx, by] = P(0.3 * s, 0.37);
    p.moveTo(ax, ay);
    p.bezierCurveTo(...P(-0.34 * s, 0.1), ...P(-0.2 * s, 0.18 - 0.3 * s), ...P(0, 0.2 - 0.32 * s));
    p.bezierCurveTo(...P(0.2 * s, 0.18 - 0.3 * s), ...P(0.34 * s, 0.1), bx, by);
    p.quadraticCurveTo(...P(0, 0.41), ax, ay);
    p.closePath(); return p;
  };
  const tufts = [];
  const r = rng(77);
  for (let i = 0; i < 11; i++) {
    const t = 0.08 + (i / 10) * 0.84;
    const idx = t * (ridge.length - 3) + 1; const i0 = Math.floor(idx), f = idx - i0;
    const x = lerp(ridge[i0][0], ridge[i0 + 1][0], f), y = lerp(ridge[i0][1], ridge[i0 + 1][1], f);
    const p = new Path2D(); const [px, py] = P(x, y + 0.02); const rr = (0.035 + r() * 0.03) * u * k;
    p.arc(px, py, rr, 0, Math.PI * 2); p.arc(px + rr * 0.9, py + rr * 0.2, rr * 0.75, 0, Math.PI * 2);
    tufts.push([p, i % 3 === 0 ? K.olive : i % 3 === 1 ? '#7C8F5C' : K.moss]);
  }
  const [mx, my] = P(0, 0.22);
  return { back, main, band1, band2, rim: mouth(1.12), mouth: mouth(1), inner: mouth(0.72), tufts, mx, my };
}

// ---- 洞穴
function buildCave() {
  // 岩壁：整屏一张，层层叠叠的赭色纸
  const wall = mk(W, H); const c = wall.getContext('2d');
  c.fillStyle = '#BE8A55'; c.fillRect(0, 0, W, H);
  const r = rng(5);
  const cols = ['#C9985F', '#B77C4A', '#D2A66E', '#A9744A', '#C58F5A', '#D8B07A'];
  for (let i = 0; i < 18; i++) {
    const x = X((r() * 2 - 1) * (XS + 0.2)), y = Y((r() * 2 - 1) * (YS + 0.2));
    pfill(c, smoothPath(blob(x, y, (0.35 + r() * 0.6) * u, (0.18 + r() * 0.3) * u, 100 + i, 26, 0.18)), cols[i % cols.length], 0.7);
  }
  c.strokeStyle = 'rgba(80,50,35,0.22)'; c.lineWidth = u * 0.004;
  for (let i = 0; i < 14; i++) {
    let x = r() * W, y = r() * H; c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (r() - 0.3) * u * 0.12; y += (r() - 0.5) * u * 0.08; c.lineTo(x, y); }
    c.stroke();
  }
  S.wall = wall;
  // 洞口岩框：三层，越近越暗、开口越大
  const [hx, hy, rx, ry] = POS.hole;
  S.frames = [[0.9, '#5B4249', 1.2, 201], [1.0, '#3A2A33', 1.5, 202], [1.12, '#1C1319', 1.8, 203]].map(([k, col, sh, seed]) => {
    const f = mk(W, H); const x = f.getContext('2d');
    const p = new Path2D(); p.rect(-SB * 4, -SB * 4, W + SB * 8, H + SB * 8);
    smoothPath(blob(X(hx), Y(hy), rx * k * u, ry * k * u, seed, 40, 0.09), true, p);
    pfill(x, p, col, sh, true, 'evenodd');
    return f;
  });
  // 手印：喷出的红赭色，手的形状留白
  S.hands = POS.hands.map(([, , rot], i) => {
    const sz = 0.5 * u; const hc = mk(sz, sz); const x = hc.getContext('2d');
    const rr = rng(300 + i);
    x.translate(sz / 2, sz / 2);
    const gr = x.createRadialGradient(0, 0, 0, 0, 0, sz * 0.42);
    gr.addColorStop(0, 'rgba(160,58,40,0.92)'); gr.addColorStop(0.55, 'rgba(160,58,40,0.55)'); gr.addColorStop(1, 'rgba(160,58,40,0)');
    x.fillStyle = gr; x.beginPath(); x.arc(0, 0, sz * 0.45, 0, Math.PI * 2); x.fill();
    for (let k = 0; k < 900; k++) {
      const a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * sz * 0.46;
      x.fillStyle = `rgba(${140 + rr() * 40},${45 + rr() * 25},${30 + rr() * 15},${0.12 + rr() * 0.25})`;
      x.beginPath(); x.arc(Math.cos(a) * d, Math.sin(a) * d, u * (0.002 + rr() * 0.005), 0, Math.PI * 2); x.fill();
    }
    x.globalCompositeOperation = 'destination-out';
    x.filter = `blur(${(u * 0.004).toFixed(1)}px)`;
    x.rotate(rot); x.fillStyle = '#000'; x.fill(handPath(u * 1.25));
    x.filter = 'none';
    return hc;
  });
  // 野猪壁画（苏拉威西疣猪的剪影式红赭色画）
  const pw = POS.pig[2] * u;
  const pc = mk(pw * 1.2, pw * 0.8); const p = pc.getContext('2d');
  p.translate(pw * 0.6, pw * 0.42); p.scale(pw, pw);
  const body = new Path2D();
  body.moveTo(-0.42, -0.04);
  body.bezierCurveTo(-0.36, -0.2, -0.1, -0.24, 0.08, -0.22);
  body.bezierCurveTo(0.2, -0.22, 0.3, -0.18, 0.36, -0.11);
  body.bezierCurveTo(0.42, -0.07, 0.48, -0.03, 0.52, 0.0);
  body.lineTo(0.53, 0.05);
  body.bezierCurveTo(0.48, 0.07, 0.4, 0.08, 0.33, 0.07);
  body.lineTo(0.29, 0.1); body.lineTo(0.3, 0.27); body.lineTo(0.25, 0.28); body.lineTo(0.22, 0.13);
  body.bezierCurveTo(0.1, 0.15, -0.08, 0.15, -0.18, 0.13);
  body.lineTo(-0.22, 0.28); body.lineTo(-0.27, 0.28); body.lineTo(-0.3, 0.12);
  body.bezierCurveTo(-0.38, 0.1, -0.44, 0.06, -0.42, -0.04);
  body.closePath();
  p.fillStyle = '#8A3324'; p.save(); p.translate(0.035, 0.0); p.fill(body); p.restore();   // 远侧的腿
  p.fillStyle = K.redochre; p.fill(body);
  p.strokeStyle = '#6E2A20'; p.lineWidth = 0.008; p.stroke(body);
  p.lineCap = 'round';
  for (let i = 0; i < 16; i++) {   // 背上的鬃毛
    const t = i / 15; const bx = lerp(-0.12, 0.3, t), by = -0.22 + Math.pow(t - 0.45, 2) * 0.25;
    p.lineWidth = 0.007; p.beginPath(); p.moveTo(bx, by + 0.01); p.lineTo(bx + 0.012, by - 0.035 - Math.sin(t * 3) * 0.01); p.stroke();
  }
  for (const [wx, wy] of [[0.4, -0.04], [0.45, -0.01], [0.37, 0.0]]) { p.fillStyle = '#6E2A20'; p.beginPath(); p.arc(wx, wy, 0.012, 0, Math.PI * 2); p.fill(); }
  p.beginPath(); p.moveTo(-0.42, -0.02); p.quadraticCurveTo(-0.5, -0.04, -0.47, -0.1); p.lineWidth = 0.01; p.stroke();
  p.globalCompositeOperation = 'destination-out';   // 风化的斑驳
  const pr = rng(9);
  for (let i = 0; i < 380; i++) { p.fillStyle = `rgba(0,0,0,${0.15 + pr() * 0.4})`; p.beginPath(); p.arc(pr() * 1.1 - 0.55, pr() * 0.6 - 0.3, 0.002 + pr() * 0.006, 0, Math.PI * 2); p.fill(); }
  S.pig = { c: pc, ax: pw * 0.6, ay: pw * 0.42, w: pw };
}
function handPath(s) {
  const p = new Path2D();
  p.ellipse(0, 0.02 * s, 0.056 * s, 0.066 * s, 0, 0, Math.PI * 2);
  p.roundRect(-0.042 * s, 0.03 * s, 0.084 * s, 0.22 * s, 0.03 * s);
  const fingers = [[-0.052, 0.03, -1.0, 0.075, 0.033], [-0.035, -0.04, -0.2, 0.088, 0.027], [-0.011, -0.052, -0.05, 0.098, 0.027], [0.016, -0.048, 0.1, 0.09, 0.026], [0.04, -0.032, 0.3, 0.07, 0.023]];
  for (const [bx, by, a, len, w] of fingers) {
    const m = new DOMMatrix().translate(bx * s, by * s).rotate((a * 180) / Math.PI);
    const f = new Path2D(); f.roundRect(-w * s / 2, -len * s, w * s, len * s + w * s, (w * s) / 2);
    p.addPath(f, m);
  }
  return p;
}

// ---- 骨笛
function buildFlute() {
  const L = POS.flute.L * u, t = 0.085 * u;
  S.flute = sprite(L + 0.2 * u, 0.3 * u, L / 2 + 0.1 * u, 0.15 * u, (c) => {
    const body = new Path2D();
    body.moveTo(-L / 2 + 0.04 * u, -t * 0.42);
    body.bezierCurveTo(-L * 0.2, -t * 0.5, L * 0.2, -t * 0.47, L / 2 - 0.04 * u, -t * 0.36);
    body.lineTo(L / 2 - 0.04 * u, t * 0.38);
    body.bezierCurveTo(L * 0.2, t * 0.5, -L * 0.2, t * 0.52, -L / 2 + 0.04 * u, t * 0.44);
    body.closePath();
    const k1 = new Path2D(); k1.ellipse(-L / 2 + 0.03 * u, 0, 0.055 * u, 0.06 * u, 0.2, 0, Math.PI * 2);
    const k2 = new Path2D(); k2.ellipse(L / 2 - 0.035 * u, 0, 0.045 * u, 0.05 * u, -0.2, 0, Math.PI * 2);
    pfill(c, k1, K.sand, 1.2); pfill(c, k2, K.sand, 1.2);
    pfill(c, body, K.cream, 1.3);
    c.save(); c.clip(body);
    c.fillStyle = 'rgba(190,160,120,0.35)'; c.fillRect(-L, t * 0.12, L * 2, t);
    const r = rng(21);
    for (let i = 0; i < 12; i++) { c.fillStyle = `rgba(107,74,52,${0.05 + r() * 0.08})`; c.beginPath(); c.ellipse((r() - 0.5) * L, (r() - 0.5) * t * 0.7, u * (0.02 + r() * 0.05), u * 0.008, 0, 0, Math.PI * 2); c.fill(); }
    c.restore();
    for (let k = 0; k < 7; k++) {
      const hx = fluteHoleX(k) * u;
      const h = new Path2D(); h.ellipse(hx, -t * 0.08, 0.019 * u, 0.013 * u, 0, 0, Math.PI * 2);
      c.fillStyle = '#3B2A4A'; c.fill(h);
      c.strokeStyle = 'rgba(107,74,52,0.5)'; c.lineWidth = u * 0.003; c.stroke(h);
    }
  });
}
const fluteHoleX = (k) => POS.flute.L * (-0.2 + k * 0.075);

// ---- 花开：太阳、光芒、花、叶
const FLCOL = [K.rose, K.coral, K.saffron, K.lilac, K.cream, K.peach, K.terra, K.orchid];
function buildBloom() {
  S.sun = sprite(0.4 * u, 0.4 * u, 0.2 * u, 0.2 * u, (c) => {
    const a = new Path2D(); a.arc(0, 0, 0.17 * u, 0, Math.PI * 2); pfill(c, a, K.saffron, 1.2);
    const b = new Path2D(); b.arc(-0.02 * u, -0.02 * u, 0.12 * u, 0, Math.PI * 2); pfill(c, b, '#F0C468', 0.7);
    const d = new Path2D(); d.arc(-0.035 * u, -0.035 * u, 0.065 * u, 0, Math.PI * 2); pfill(c, d, K.peach, 0.5);
  });
  S.moon = sprite(0.44 * u, 0.44 * u, 0.22 * u, 0.22 * u, (c) => {
    const a = new Path2D(); a.arc(0, 0, 0.2 * u, 0, Math.PI * 2); pfill(c, a, K.cream, 1.3);
    const r = rng(8);
    for (let i = 0; i < 6; i++) { const q = new Path2D(); q.arc((r() - 0.5) * 0.24 * u, (r() - 0.5) * 0.24 * u, (0.015 + r() * 0.03) * u, 0, Math.PI * 2); pfill(c, q, K.sand, 0.35, false); }
  });
  S.rays = sprite(1.3 * u, 1.3 * u, 0.65 * u, 0.65 * u, (c) => {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2; const p = new Path2D();
      const r0 = 0.22 * u, r1 = (i % 2 ? 0.5 : 0.62) * u, w = 0.06 * u;
      p.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      p.lineTo(Math.cos(a + Math.PI / 2) * w + Math.cos(a) * r0, Math.sin(a + Math.PI / 2) * w + Math.sin(a) * r0);
      p.lineTo(Math.cos(a - Math.PI / 2) * w + Math.cos(a) * r0, Math.sin(a - Math.PI / 2) * w + Math.sin(a) * r0);
      p.closePath(); pfill(c, p, i % 2 ? K.peach : K.saffron, 0.7, false);
    }
  });
  const R = 0.11 * u;
  S.heads = [];
  for (let d = 0; d < 4; d++) {
    S.heads.push(FLCOL.map((col, ci) => sprite(R * 2.4, R * 2.4, R * 1.2, R * 1.2, (c) => flowerHead(c, d, col, ci, R))));
  }
  S.leaf = sprite(0.1 * u, 0.06 * u, 0.0, 0.03 * u, (c) => {
    const p = new Path2D(); p.moveTo(0, 0); p.quadraticCurveTo(0.04 * u, -0.03 * u, 0.09 * u, 0); p.quadraticCurveTo(0.04 * u, 0.025 * u, 0, 0); pfill(c, p, '#7C9A64', 0.5);
  });
  S.seal = null;   // 印章需要字体，init 里再画
}
function flowerHead(c, d, col, ci, R) {
  const center = [K.cream, K.lilac, K.sand].includes(col) ? K.plum : col === K.saffron ? K.terra : K.saffron;
  const lighter = mixHex(col, '#FFFFFF', 0.3);
  if (d === 0) {          // 五瓣圆花
    for (let i = 0; i < 5; i++) { c.save(); c.rotate((i / 5) * Math.PI * 2); pfill(c, petalPath(R, R * 0.95), col, 0.7); c.restore(); }
    const m = new Path2D(); m.arc(0, 0, R * 0.28, 0, Math.PI * 2); pfill(c, m, center, 0.5);
  } else if (d === 1) {   // 雏菊
    for (let i = 0; i < 12; i++) { c.save(); c.rotate((i / 12) * Math.PI * 2); pfill(c, petalPath(R * 1.05, R * 0.34), i % 2 ? col : lighter, 0.45, false); c.restore(); }
    const m = new Path2D(); m.arc(0, 0, R * 0.3, 0, Math.PI * 2); pfill(c, m, center, 0.5);
  } else if (d === 2) {   // 郁金香
    for (const [a, k] of [[-0.45, 0.85], [0.45, 0.85], [0, 1]]) { c.save(); c.translate(0, R * 0.55); c.rotate(a); pfill(c, petalPath(R * 1.3 * k, R * 0.75), a === 0 ? lighter : col, 0.6); c.restore(); }
  } else {                // 重瓣
    for (let i = 0; i < 8; i++) { c.save(); c.rotate((i / 8) * Math.PI * 2 + 0.2); pfill(c, petalPath(R * 1.05, R * 0.6), col, 0.55, false); c.restore(); }
    for (let i = 0; i < 6; i++) { c.save(); c.rotate((i / 6) * Math.PI * 2); pfill(c, petalPath(R * 0.65, R * 0.45), lighter, 0.45, false); c.restore(); }
    const m = new Path2D(); m.arc(0, 0, R * 0.2, 0, Math.PI * 2); pfill(c, m, center, 0.4);
  }
}
let FLOWERS = [];
function planFlowers() {
  const bl = evs('bloom');
  const r = rng(2026);
  const hills = HILLS.bloom.filter((L) => L.fl !== undefined);
  FLOWERS = [];
  bl.forEach((e, k) => {
    for (let j = 0; j < 2; j++) {
      const li = r() < 0.25 ? 0 : r() < 0.55 ? 1 : 2;
      const L = hills[li];
      // 交错铺满全宽：第 k 拍的两朵分在左右两半
      const half = j === 0 ? -1 : 1;
      const x = half * (0.08 + r() * (XS - 0.18)) * (k % 2 ? 0.98 : 1);
      const scale = (0.55 + 0.22 * li) * (0.8 + r() * 0.4) * (PORT ? 0.95 : 1);
      FLOWERS.push({
        t: e.t, L, li, x, y: hillY(L, x) + 0.02 + r() * 0.07 * (li + 1), d: Math.floor(r() * 4), ci: Math.floor(r() * FLCOL.length),
        stem: (0.1 + r() * 0.12) * (0.7 + li * 0.3), sc: scale, rot: (r() - 0.5) * 0.8, lean: (r() - 0.5) * 0.25, ph: r() * 6.28, leaf: r() < 0.7,
      });
    }
  });
  FLOWERS.sort((a, b) => a.y - b.y);
}
function drawFlowers(li, T, dx, dy) {
  const bp = pulse('bloom', T, 0.14);
  for (const f of FLOWERS) {
    if (f.li !== li || T < f.t) continue;
    const gt = eo(prog(T, f.t, f.t + 0.45));
    const sp = spring(T - f.t - 0.2);
    const bx = X(f.x) + dx, by = Y(f.y) + dy;
    const sway = Math.sin(T * 1.6 + f.ph) * 0.05 + f.lean;
    const len = f.stem * u * gt * f.sc * 1.6;
    const hx = bx + Math.sin(sway) * len, hy = by - Math.cos(sway) * len;
    g.strokeStyle = '#4E6E45'; g.lineWidth = u * 0.011 * f.sc; g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + Math.sin(sway) * len * 0.3, by - len * 0.6, hx, hy); g.stroke();
    if (f.leaf && gt > 0.5) drawSpr(S.leaf, bx + Math.sin(sway) * len * 0.3, by - len * 0.4, f.sc * 0.9 * eo(prog(gt, 0.5, 1)), f.ph > 3 ? -0.5 : Math.PI + 0.5);
    if (sp > 0.001) drawSpr(S.heads[f.d][f.ci], hx, hy, f.sc * sp * (1 + 0.05 * bp), f.rot + (1 - Math.min(1, sp)) * 1.4 + sway);
  }
}

// ================= 文字 =================
function fontCN(size, w = 400) { return `${w} ${size}px ${CN}, "Noto Serif SC", serif`; }
function fontEN(size, it = true, w = 400) { return `${it ? 'italic ' : ''}${w} ${size}px ${EN}, serif`; }
const SZ = {
  cap: PORT ? Math.round(W * 0.055) : Math.round(H * 0.05),
  big: PORT ? Math.round(W * 0.1) : Math.round(H * 0.09),
  en: PORT ? Math.round(W * 0.029) : Math.round(H * 0.029),
};
function lineY(L) {
  switch (L.pos) {
    case 'q': return PORT ? H * 0.4 : H * 0.36;
    case 'top': return PORT ? H * 0.13 : H * 0.16;
    case 'cave': return PORT ? H * 0.8 : H * 0.84;
    case 'low': return PORT ? H * 0.76 : H * 0.8;
    case 'mid': return PORT ? H * 0.43 : H * 0.5;
    case 'title': return PORT ? H * 0.3 : H * 0.33;
    case 'sig': return PORT ? H * 0.56 : H * 0.47;
    default: return H * 0.5;
  }
}
function banner(x, y, w, h, alpha, big) {
  if (alpha <= 0.003) return;
  g.save(); g.globalAlpha = alpha;
  if (big) {   // 两端折进去的缎带
    for (const s of [-1, 1]) {
      const p = new Path2D();
      const x0 = x + s * (w / 2 - h * 0.3), x1 = x + s * (w / 2 + h * 0.9);
      p.moveTo(x0, y - h * 0.25); p.lineTo(x1, y - h * 0.25); p.lineTo(x1 - s * h * 0.35, y + h * 0.2); p.lineTo(x1, y + h * 0.65); p.lineTo(x0, y + h * 0.65); p.closePath();
      pfill(g, p, '#9E4632', 1);
    }
  }
  const p = new Path2D();
  p.moveTo(x - w / 2, y - h / 2 + h * 0.04); p.lineTo(x + w / 2, y - h / 2); p.lineTo(x + w / 2 - h * 0.05, y + h / 2); p.lineTo(x - w / 2 + h * 0.03, y + h / 2 - h * 0.03); p.closePath();
  pfill(g, p, big ? K.terra : K.cream, 1.2);
  if (!big) { g.strokeStyle = 'rgba(181,82,59,0.35)'; g.lineWidth = Math.max(1, u * 0.003); g.setLineDash([u * 0.012, u * 0.01]); g.beginPath(); g.moveTo(x - w / 2 + h * 0.18, y + h / 2 - h * 0.17); g.lineTo(x + w / 2 - h * 0.2, y + h / 2 - h * 0.17); g.stroke(); g.setLineDash([]); }
  g.restore();
}
function drawText(T) {
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const L of LINES) {
    if (T < L.t0 - 0.05 || T > L.t1 + 0.05) continue;
    const u0 = T - L.t0;
    const outA = 1 - ss(L.t1 - 0.55, L.t1, T);
    const big = !!L.big;
    const base = big ? SZ.big : Math.round(SZ.cap * (L.scale || 1));
    const weight = big ? 700 : 400;
    const rows = L.cn.split('|');
    let size = base;
    const sp0 = big ? 0.16 : 0.07;
    const measure = (row, sz) => { g.font = fontCN(sz, weight); const ws = [...row].map((ch) => g.measureText(ch).width); return { ws, tot: ws.reduce((a, b) => a + b, 0) + sz * sp0 * (ws.length - 1) }; };
    let widest = Math.max(...rows.map((r) => measure(r, size).tot));
    const maxW = W * (big ? 0.8 : 0.88);
    if (widest > maxW) { size = Math.floor((size * maxW) / widest); widest = Math.max(...rows.map((r) => measure(r, size).tot)); }
    const lh = size * 1.55;
    const y0 = lineY(L) - ((rows.length - 1) * lh) / 2;
    const light = L.tone === 'light';
    const cnCol = big ? K.cream : light ? K.plum : K.cream;
    const enCol = big ? K.plum : light ? '#9E4632' : '#CFC3E6';
    // 英文尺寸
    let es = big ? Math.round(SZ.en * 1.1) : SZ.en;
    g.font = fontEN(es, !big, big ? 600 : 400);
    g.letterSpacing = big ? `${(es * 0.22).toFixed(1)}px` : '0px';
    let ew = g.measureText(L.en).width;
    while (ew > W * 0.9 && es > 10) { es -= 1; g.font = fontEN(es, !big, big ? 600 : 400); g.letterSpacing = big ? `${(es * 0.22).toFixed(1)}px` : '0px'; ew = g.measureText(L.en).width; }
    g.letterSpacing = '0px';
    const lastY = y0 + (rows.length - 1) * lh;
    const ey = lastY + size * 0.62 + es * (big ? 1.9 : 1.3);
    // 纸条
    if (light) {
      const ba = ss(L.t0 - 0.25, L.t0 + 0.25, T) * outA;
      const bw = Math.max(widest, ew) + size * 1.6;
      const bh = big ? size * 1.7 : ey - y0 + size * 1.2 + es * 0.7;
      const byc = big ? y0 : (y0 - size * 0.62 + ey + es * 0.7) / 2;
      const bs = eo(prog(T, L.t0 - 0.25, L.t0 + 0.25));
      banner(cx, byc + (1 - bs) * size * 0.4, bw * (0.85 + 0.15 * bs), bh, ba, big);
      if (big) banner(cx, ey + es * 0.05, ew + es * 3, es * 2.2, ss(L.t0 + 0.6, L.t0 + 1.0, T) * outA, false);
    }
    rows.forEach((row, ri) => {
      const { ws, tot } = measure(row, size);
      const gap = (tot - ws.reduce((a, b) => a + b, 0)) / Math.max(1, ws.length - 1);
      let x = cx - tot / 2;
      const y = y0 + ri * lh;
      [...row].forEach((ch, i) => {
        const ti = ri * 0.5 + i * (big ? 0.08 : 0.045);
        const f = eo(prog(u0, ti, ti + (big ? 0.8 : 0.6)));
        const a = f * outA;
        if (a > 0.003) {
          g.font = fontCN(size, weight);
          g.globalAlpha = a;
          g.filter = f < 0.98 ? `blur(${((1 - f) * size * 0.1).toFixed(1)}px)` : 'none';
          if (!light && !big) { g.shadowColor = 'rgba(10,6,16,0.55)'; g.shadowBlur = size * 0.25; }
          g.fillStyle = cnCol;
          g.fillText(ch, x + ws[i] / 2, y + (1 - f) * size * 0.25);
          g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0;
        }
        x += ws[i] + gap;
      });
    });
    g.filter = 'none';
    const nch = [...L.cn].length;
    const enStart = Math.min(1.1, nch * 0.045 + 0.35);
    const ea = ss(enStart, enStart + 0.7, u0) * outA;
    if (ea > 0.003) {
      g.font = fontEN(es, !big, big ? 600 : 400);
      g.letterSpacing = big ? `${(es * 0.22).toFixed(1)}px` : '0px';
      g.globalAlpha = ea;
      g.fillStyle = enCol;
      if (!light) { g.shadowColor = 'rgba(10,6,16,0.6)'; g.shadowBlur = es * 0.3; }
      g.fillText(L.en, cx + (big ? es * 0.11 : 0), ey);
      g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0;
      g.letterSpacing = '0px';
      if (L.sub) {
        let ss_ = Math.round(SZ.cap * 0.48);
        g.font = fontCN(ss_, 400);
        while (g.measureText(L.sub).width > W * 0.9 && ss_ > 10) { ss_ -= 1; g.font = fontCN(ss_, 400); }
        g.globalAlpha = ea * 0.92;
        g.fillStyle = light ? K.umber : K.sand;
        g.fillText(L.sub, cx, ey + es * 1.25 + ss_ * 0.6);
      }
    }
  }
  g.globalAlpha = 1;
}

// ================= 布局 =================
const POS = PORT ? {
  items: { xs: [-0.72, -0.24, 0.24, 0.72], y: 1.0, s: 0.3, ly: 1.14 },
  daySun: [-0.55, -0.9],
  cliff: { k: 0.8, y: 0.3 },
  hole: [0, -0.45, 0.88, 1.0],
  hands: [[-0.48, -0.78, -0.35], [-0.16, -1.05, -0.09], [0.2, -1.08, 0.14], [0.5, -0.8, 0.38]],
  pig: [0, -0.1, 0.82],
  flute: { c: [0, -0.32], a: -0.38, L: 1.55 },
  moon: [0, -0.95], sun: [0.42, -1.08],
  seal: [0, -0.32, 0.46],
  stars: 16,
} : {
  items: { xs: [-1.05, -0.36, 0.36, 1.05], y: 0.64, s: 0.42, ly: 0.79 },
  daySun: [-1.15, -0.5],
  cliff: { k: 1, y: 0 },
  hole: [0, -0.22, 1.55, 0.68],
  hands: [[-0.95, -0.42, -0.3], [-0.62, -0.62, 0.12], [0.66, -0.6, -0.1], [0.95, -0.4, 0.32]],
  pig: [0, -0.12, 1.0],
  flute: { c: [0, -0.1], a: -0.1, L: 1.8 },
  moon: [0, -0.5], sun: [1.02, -0.48],
  seal: [0, -0.46, 0.44],
  stars: 16,
};

// ================= 纸纹与暗角 =================
let TEX, VIG;
function makeTexture() {
  TEX = mk(W, H);
  const c = TEX.getContext('2d');
  // 低频斑驳：小图放大
  const sm = mk(Math.ceil(W / 24), Math.ceil(H / 24)); const s = sm.getContext('2d');
  const im0 = s.createImageData(sm.width, sm.height); const r0 = rng(31);
  for (let i = 0; i < sm.width * sm.height; i++) { const v = 128 + (r0() - 0.5) * 34; im0.data[i * 4] = im0.data[i * 4 + 1] = im0.data[i * 4 + 2] = v; im0.data[i * 4 + 3] = 255; }
  s.putImageData(im0, 0, 0);
  c.imageSmoothingEnabled = true; c.drawImage(sm, 0, 0, W, H);
  // 细颗粒
  const im = c.getImageData(0, 0, W, H); const r = rng(7);
  for (let i = 0; i < W * H; i++) { const n = (r() - 0.5) * 22; im.data[i * 4] += n; im.data[i * 4 + 1] += n; im.data[i * 4 + 2] += n; }
  c.putImageData(im, 0, 0);
  // 纤维
  for (let k = 0; k < 900; k++) {
    const x = r() * W, y = r() * H, a = r() * Math.PI, l = (0.015 + 0.05 * r()) * u;
    c.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';
    c.lineWidth = Math.max(0.6, u * 0.0015);
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 4, y + Math.sin(a) * l * 0.5 + r() * 4, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
  VIG = mk(W, H);
  const v = VIG.getContext('2d');
  const gr = v.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.hypot(W, H) * 0.62);
  gr.addColorStop(0, 'rgba(25,12,28,0)'); gr.addColorStop(1, 'rgba(25,12,28,0.38)');
  v.fillStyle = gr; v.fillRect(0, 0, W, H);
}

// ================= 天空 =================
function skyCols(T) {
  let i = 0;
  while (i < SKYK.length - 1 && SKYK[i + 1][0] <= T) i++;
  const a = SKYK[i], b = SKYK[Math.min(i + 1, SKYK.length - 1)];
  const t = a === b || a[1] === b[1] ? 0 : ss(a[0], b[0], T);
  return SKY[a[1]].map((c, k) => mixHex(c, SKY[b[1]][k], t));
}
function drawSky(T) {
  const cs = skyCols(T);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, cs[0]); gr.addColorStop(0.55, cs[1]); gr.addColorStop(1, cs[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}

// ================= 各幕 =================
const STARS = (() => {
  const r = rng(12); const n = POS.stars; const a = [];
  for (let i = 0; i < n; i++) {
    const x = -XS + 0.2 + ((i + 0.5) / n) * (2 * XS - 0.4) + (r() - 0.5) * 0.12;
    const y = -YS + 0.25 + r() * (PORT ? 1.2 : 0.7);
    a.push({ x, y, s: 0.45 + r() * 0.55, c: Math.floor(r() * 5), t: 0.15 + r() * 1.6, ph: r() * 6.28 });
  }
  return a;
})();
function sceneNight(T) {
  if (T > 7.2) return;
  const out = eio(prog(T, 5.5, 6.6));
  // 垂下来的纸星星；长笛每个音点亮一颗
  const fn = evs('fnote');
  const lit = (i) => { let s = 0; for (const [k, e] of fn.entries()) { if (k % STARS.length === (i * 5) % STARS.length) { const d = T - e.t; if (d >= 0) s += Math.exp(-d / 0.35) * (d < 3 ? 1 : 0); } } return s; };
  const [mx, my] = PORT ? [0.62, -1.3] : [1.32, -0.62];
  const items = STARS.map((st, i) => ({ ...st, i })).concat([{ x: mx, y: my, s: 1, moon: true, t: 0.1, ph: 1 }]);
  for (const st of items) {
    const drop = spring((T - st.t) * 0.9);
    if (drop <= 0) continue;
    const ay = -YS - 0.05;
    const len = (st.y - ay) * drop - out * 1.6;
    const ang = 0.05 * Math.sin(T * 1.1 + st.ph) * (st.moon ? 0.5 : 1);
    const x = X(st.x) + Math.sin(ang) * len * u, y = Y(ay) + Math.cos(ang) * len * u;
    g.strokeStyle = 'rgba(243,233,216,0.35)'; g.lineWidth = Math.max(1, u * 0.002);
    g.beginPath(); g.moveTo(X(st.x), Y(ay)); g.lineTo(x, y - (st.moon ? 0.15 : 0.06) * u * st.s); g.stroke();
    if (st.moon) { drawSpr(S.crescent, x, y, 1, ang); continue; }
    const l = lit(st.i);
    if (l > 0.02) {
      const gl = g.createRadialGradient(x, y, 0, x, y, 0.16 * u * st.s);
      gl.addColorStop(0, rgba(K.saffron, 0.45 * Math.min(1, l))); gl.addColorStop(1, rgba(K.saffron, 0));
      g.fillStyle = gl; g.fillRect(x - 0.2 * u, y - 0.2 * u, 0.4 * u, 0.4 * u);
    }
    drawSpr(S.stars[st.c], x, y, st.s * (1 + 0.3 * Math.min(1, l)), ang + Math.sin(T * 0.7 + st.ph) * 0.15);
  }
  for (const L of HILLS.night) hillLayer(L, T);
}

function sceneDay(T) {
  if (T < 5.9 || T > 18.3) return;
  // 推镜头：山崖洞口
  const z = eio(prog(T, 16.2, 18.15));
  const sc = Math.exp(Math.log(18) * z);
  const CP = S.cliffP;
  const fx = CP.mx, fy = CP.my;
  const tx = lerp(fx, cx, z), ty = lerp(fy, cy, z);
  g.save();
  g.setTransform(sc, 0, 0, sc, tx - sc * fx, ty - sc * fy);
  const pp = pulse('pulse', T, 0.1);
  // 太阳、云
  const sIn = eo(prog(T, 6.3, 7.4));
  if (T > 6.25) drawSpr(S.daySun, X(POS.daySun[0]) - camX(T) * 0.1 * u, Y(POS.daySun[1]) + (1 - sIn) * 1.7 * u, 1 + 0.04 * pp);
  [[-0.2, -0.78, 0], [0.75, -0.62, 1], [1.4, -0.85, 2]].forEach(([x, y, k], i) => {
    const xx = PORT ? x * 0.55 : x, yy = PORT ? y * 1.45 : y;
    drawSpr(S.clouds[k], X(xx + 0.03 * (T - 6)) - camX(T) * 0.15 * u, Y(yy) - (1 - eo(prog(T, 6.4 + i * 0.15, 7.4 + i * 0.15))) * 0.9 * u, PORT ? 0.8 : 1);
  });
  const it = POS.items;
  HILLS.day.forEach((L, li) => {
    const r = hillLayer(L, T, -pp * 0.006 * u * L.depth);
    if (!r) return;
    if (L.field) {
      // 有用之物：踩在麦田上，每拍弹出一个
      evs('pop').forEach((e, i) => {
        const x = X(it.xs[i]) + r.dx, y = Y(it.y) + r.dy;
        const pop = spring(T - e.t);
        const fold = 1 - eio(prog(T, 14.4 + i * 0.12, 14.8 + i * 0.12));
        const sy = pop * fold, sx = (0.85 + 0.15 * Math.min(1, pop)) * (0.6 + 0.4 * fold);
        if (sy <= 0.001) return;
        const s = it.s * u;
        if (i === 0) {
          g.save(); g.translate(x, y); g.scale(sx, sy); drawFire(0, 0, s, T); g.restore();
        } else {
          drawSpr([null, S.water, S.grain, S.hut][i], x, y, sx, 0, 1, sy * (1 + 0.03 * pp));
        }
        // 标签
        const la = ss(e.t + 0.1, e.t + 0.4, T) * fold;
        if (la > 0.01) {
          const ls = Math.round(SZ.cap * 0.62);
          g.font = fontCN(ls, 700);
          const tw = g.measureText(LABELS[i]).width;
          const lx = x, ly = Y(it.ly) + r.dy;
          g.save(); g.globalAlpha = la;
          const tag = new Path2D(); tag.roundRect(lx - tw / 2 - ls * 0.55, ly - ls * 0.72, tw + ls * 1.1, ls * 1.44, ls * 0.25);
          pfill(g, tag, K.cream, 0.8);
          g.fillStyle = K.plum; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(LABELS[i], lx, ly + ls * 0.04);
          g.restore();
        }
      });
    }
  });
  // 山崖从下面升起
  if (T > 14.6) {
    const rise = (1 - eo(prog(T, 14.6, 15.9))) * H * 1.1;
    g.translate(0, rise);
    pfill(g, CP.back, '#5A4157', 1.6, true, 'nonzero', sc);
    pfill(g, CP.main, K.umber, 1.6, true, 'nonzero', sc);
    pfill(g, CP.band1, '#7E5B44', 1.0, true, 'nonzero', sc);
    pfill(g, CP.band2, '#8C6A4F', 1.0, true, 'nonzero', sc);
    for (const [p, col] of CP.tufts) pfill(g, p, col, 0.8, true, 'nonzero', sc);
    pfill(g, CP.rim, '#3B2A33', 1.0, true, 'nonzero', sc);
    pfill(g, CP.mouth, '#1E141A', 1.0, false, 'nonzero', sc);
    // 洞里隐约的火光
    const fl = 0.75 + 0.15 * Math.sin(T * 11) + 0.1 * Math.sin(T * 17.3);
    g.save(); g.clip(CP.mouth);
    const gl = g.createRadialGradient(CP.mx, CP.my + 0.08 * u, 0, CP.mx, CP.my + 0.08 * u, 0.28 * u * POS.cliff.k);
    gl.addColorStop(0, rgba(K.saffron, 0.32 * fl)); gl.addColorStop(0.5, rgba(K.coral, 0.12 * fl)); gl.addColorStop(1, rgba(K.coral, 0));
    g.fillStyle = gl; g.fillRect(CP.mx - 0.5 * u, CP.my - 0.5 * u, u, u);
    g.restore();
  }
  g.restore();
}

function torch(T) { return 0.86 + 0.07 * Math.sin(T * 13.1) + 0.05 * Math.sin(T * 7.3 + 1) + 0.03 * Math.sin(T * 23.7 + 2); }
function sceneCave(T) {
  if (T < 17.95 || T > 30.8) return;
  const outA = 1 - ss(29.75, 30.4, T);
  const push = 1 + 0.05 * prog(T, 18, 30);
  g.save();
  g.globalAlpha = outA;
  g.translate(cx, cy); g.scale(push, push); g.translate(-cx, -cy);
  g.drawImage(S.wall, 0, 0);
  // 手印
  evs('hand').forEach((e, i) => {
    const [hx, hy] = POS.hands[i];
    const a = ss(e.t - 0.02, e.t + 0.3, T);
    if (a <= 0) return;
    const sc = 1 + 0.12 * (1 - eo(prog(T, e.t, e.t + 0.4)));
    g.save(); g.globalAlpha = outA * a * 0.95; g.translate(X(hx), Y(hy)); g.scale(sc, sc);
    g.drawImage(S.hands[i], -S.hands[i].width / 2, -S.hands[i].height / 2); g.restore();
  });
  // 野猪：从左往右显影
  const pe = evs('paint')[0];
  if (pe && T > pe.t) {
    const rv = eio(prog(T, pe.t, pe.t + 2.6));
    const P = S.pig;
    const [px, py] = [X(POS.pig[0]), Y(POS.pig[1])];
    g.save(); g.globalAlpha = outA * 0.95;
    g.beginPath(); g.rect(px - P.ax, py - P.ay, P.c.width * rv, P.c.height); g.clip();
    g.drawImage(P.c, px - P.ax, py - P.ay);
    g.restore();
    // 显影的笔锋：一道淡淡的赭色
    if (rv > 0 && rv < 1) {
      const ex = px - P.ax + P.c.width * rv;
      const gr = g.createLinearGradient(ex - 0.06 * u, 0, ex + 0.01 * u, 0);
      gr.addColorStop(0, 'rgba(158,59,43,0)'); gr.addColorStop(1, 'rgba(158,59,43,0.18)');
      g.save(); g.globalAlpha = outA; g.fillStyle = gr; g.fillRect(ex - 0.06 * u, py - P.ay, 0.07 * u, P.c.height); g.restore();
    }
  }
  // 火把光：四周暗下去，“他们还是画了”时亮起来
  const f = torch(T);
  const warm = ss(26.67, 28.0, T);
  const r0 = (0.5 + 0.06 * f + 0.35 * warm) * u, r1 = (2.0 + 0.5 * warm) * u;
  const lx = X(PORT ? 0 : -0.1), ly = Y(PORT ? -0.5 : -0.2);
  const dk = g.createRadialGradient(lx, ly, r0, lx, ly, r1);
  dk.addColorStop(0, 'rgba(30,18,26,0)'); dk.addColorStop(1, `rgba(30,18,26,${0.78 - 0.18 * warm})`);
  g.fillStyle = dk; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const gw = g.createRadialGradient(lx, ly + 0.3 * u, 0, lx, ly + 0.3 * u, 1.4 * u);
  gw.addColorStop(0, rgba(K.saffron, (0.1 + 0.08 * warm) * f)); gw.addColorStop(1, rgba(K.saffron, 0));
  g.fillStyle = gw; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  g.restore();
  // 岩框（不随推镜头，离场时向外散开）
  const spread = eio(prog(T, 29.7, 30.7));
  S.frames.forEach((fr, i) => {
    const k = 1.03 + spread * (0.5 + i * 0.3) + 0.012 * i * (1 + Math.sin(T * 0.4));
    g.save(); g.globalAlpha = 1 - spread * 0.9;
    g.translate(cx, cy); g.scale(k, k); g.translate(-cx, -cy);
    g.drawImage(fr, 0, 0); g.restore();
  });
  // 入洞：从洞口的黑过渡出来
  const inA = 1 - ss(18.0, 18.9, T);
  if (inA > 0) { g.fillStyle = `rgba(30,20,26,${inA})`; g.fillRect(0, 0, W, H); }
}

// 骨笛 + 花瓣
let PET = [];
function planPetals() {
  const r = rng(99);
  const notes = evs('note');
  PET = notes.map((e, i) => {
    const hole = clamp(Math.round(((e.p - 69) / 10) * 6), 0, 6);
    return { t: e.t, hole, c: i % S.petals.length, vx: (r() - 0.5) * 0.12, rot: r() * 6.28, spin: (r() - 0.5) * 1.6, ph: r() * 6.28, s: 0.9 + r() * 0.5 };
  });
}
function flutePose(T) {
  const F = POS.flute;
  const rise = eo(prog(T, 30.1, 31.2));
  const out = eio(prog(T, 37.8, 38.8));
  const x = X(F.c[0]), y = Y(F.c[1]) + (1 - rise) * 1.3 * u + out * 1.4 * u;
  const a = F.a + (1 - rise) * 0.35 - out * 0.2;
  return { x, y, a, alpha: 1 };
}
function holeWorld(T, k) {
  const p = flutePose(T); const hx = fluteHoleX(k) * u, hy = -0.085 * u * 0.08;
  return [p.x + Math.cos(p.a) * hx - Math.sin(p.a) * hy, p.y + Math.sin(p.a) * hx + Math.cos(p.a) * hy];
}
function sceneFlute(T) {
  if (T < 29.8 || T > 44.8) return;
  // 背景里一团暖紫的光
  if (T < 39) {
    const a = ss(29.8, 30.8, T) * (1 - ss(37.8, 39, T));
    const gr = g.createRadialGradient(X(0), Y(POS.flute.c[1]), 0, X(0), Y(POS.flute.c[1]), 1.3 * u);
    gr.addColorStop(0, rgba(K.mauve, 0.45 * a)); gr.addColorStop(1, rgba(K.mauve, 0));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  // 花瓣（从笛孔飘出，一直往上，飘进月光）
  for (const p of PET) {
    const d = T - p.t;
    if (d < 0) continue;
    const [hx, hy] = holeWorld(p.t, p.hole);
    const x = hx + (p.vx * d + 0.07 * Math.sin(d * 1.4 + p.ph)) * u;
    const y = hy - (0.06 + 0.2 * d + 0.012 * d * d) * u;
    const a = Math.min(1, d / 0.25) * (1 - ss(43.2, 44.6, T));
    if (y < -0.2 * u || a <= 0) continue;
    drawSpr(S.petals[p.c], x, y, p.s * spring(d * 0.8), p.rot + p.spin * d, a);
  }
  if (T > 38.9) return;
  const P = flutePose(T);
  drawSpr(S.flute, P.x, P.y, 1, P.a);
  // 正在响的孔亮一下
  evs('note').forEach((e, i) => {
    const d = T - e.t; if (d < 0 || d > 0.8) return;
    const [hx, hy] = holeWorld(T, PET[i].hole);
    const gl = g.createRadialGradient(hx, hy, 0, hx, hy, 0.07 * u);
    gl.addColorStop(0, rgba(K.saffron, 0.6 * Math.exp(-d / 0.25))); gl.addColorStop(1, rgba(K.saffron, 0));
    g.fillStyle = gl; g.fillRect(hx - 0.08 * u, hy - 0.08 * u, 0.16 * u, 0.16 * u);
  });
}

// 月亮 → 太阳
function sunPos(T) {
  const [mx, my] = POS.moon, [sx, sy] = POS.sun;
  const rise = eo(prog(T, 38.2, 40.6));
  const morph = eio(prog(T, 42.8, 44.4));
  const set = eio(prog(T, 57.7, 61.0));
  const x = lerp(mx, sx, morph);
  const y = lerp(lerp(YS + 0.4, my, rise), sy, morph) + set * (PORT ? 2.5 : 1.3);
  return [X(x), Y(y), morph];
}
function sceneSky(T) {
  if (T < 38.0) return;
  const [x, y, m] = sunPos(T);
  // 光晕
  const hr = (0.55 + 0.1 * m) * u;
  const halo = g.createRadialGradient(x, y, 0.15 * u, x, y, hr);
  const hc = m < 1 ? mixHex(K.lilac, K.peach, m) : K.peach;
  halo.addColorStop(0, rgba(hc, 0.35)); halo.addColorStop(1, rgba(hc, 0));
  g.fillStyle = halo; g.fillRect(x - hr, y - hr, hr * 2, hr * 2);
  // 光芒（花开时转起来）
  const ra = spring((T - 44.0) * 0.8);
  if (ra > 0) drawSpr(S.rays, x, y, ra * (1 + 0.04 * pulse('bloom', T, 0.15)), T * 0.06, Math.min(1, ra) * (1 - ss(57.8, 59.4, T)));
  // 涟漪（竖琴单音）
  for (const e of evs('drop')) {
    const d = T - e.t; if (d < 0 || d > 3) continue;
    g.strokeStyle = rgba(K.lilac, 0.5 * (1 - d / 3)); g.lineWidth = Math.max(1, u * 0.004);
    g.beginPath(); g.arc(x, y, (0.24 + d * 0.22) * u, 0, Math.PI * 2); g.stroke();
  }
  drawSpr(S.moon, x, y, lerp(1, 0.85, m), 0, 1 - m);
  drawSpr(S.sun, x, y, 1, 0, m);
}

// 花开：山坡 + 花 + 鸟 + 飘落的花瓣
const BIRDS = (() => {
  const r = rng(55);
  const cols = [K.cream, K.lilac, K.teal, K.coral, K.saffron, K.rose, K.cream];
  return cols.map((c, i) => ({ t: 49.0 + i * 0.55 + r() * 0.3, y: (PORT ? -1.25 : -0.72) + r() * (PORT ? 0.55 : 0.35), c, s: 0.8 + r() * 0.5, ph: r() * 6.28, sp: 0.5 + r() * 0.15 }));
})();
function drawBird(x, y, s, flap, col) {
  g.save(); g.translate(x, y); g.scale(s, s);
  shade(g, 0.6);
  const w1 = new Path2D(); w1.moveTo(-0.01 * u, 0); w1.lineTo(-0.05 * u, -0.07 * u * flap); w1.lineTo(0.03 * u, -0.004 * u); w1.closePath();
  g.fillStyle = mixHex(col, '#000000', 0.15); g.fill(w1);
  const b = new Path2D(); b.moveTo(-0.07 * u, 0.005 * u); b.quadraticCurveTo(-0.02 * u, -0.02 * u, 0.05 * u, -0.012 * u); b.lineTo(0.075 * u, -0.004 * u); b.lineTo(0.05 * u, 0.008 * u); b.quadraticCurveTo(-0.01 * u, 0.025 * u, -0.07 * u, 0.005 * u); b.closePath();
  g.fillStyle = col; g.fill(b);
  const w2 = new Path2D(); w2.moveTo(-0.015 * u, 0); w2.lineTo(0.005 * u, -0.08 * u * flap); w2.lineTo(0.035 * u, -0.002 * u); w2.closePath();
  g.fillStyle = col; g.fill(w2);
  g.restore();
}
const DRIFT = (() => { const r = rng(66); return Array.from({ length: 18 }, (_, i) => ({ t: 45.5 + i * 0.9 + r() * 0.5, y: -YS + r() * YS * 1.4, c: Math.floor(r() * 9), s: 0.8 + r() * 0.6, ph: r() * 6.28, v: 0.18 + r() * 0.1 })); })();
function sceneBloom(T) {
  if (T < 43.8) return;
  HILLS.bloom.forEach((L, i) => {
    const r = hillLayer(L, T, -pulse('bloom', T, 0.12) * 0.004 * u * L.depth);
    if (r && L.fl !== undefined) drawFlowers(L.fl, T, r.dx, r.dy);
  });
  for (const b of BIRDS) {
    const d = T - b.t; if (d < 0) continue;
    const x = -XS - 0.3 + d * b.sp * (PORT ? 0.55 : 0.75) * 1.2;
    if (x > XS + 0.3) continue;
    drawBird(X(x), Y(b.y + 0.04 * Math.sin(d * 2 + b.ph)), b.s, Math.sin(d * 8 + b.ph), b.c);
  }
  for (const p of DRIFT) {
    const d = T - p.t; if (d < 0) continue;
    const x = XS + 0.2 - d * p.v * 1.3, y = p.y + d * 0.06 + 0.05 * Math.sin(d * 1.3 + p.ph);
    if (x < -XS - 0.2) continue;
    drawSpr(S.petals[p.c], X(x), Y(y), p.s * 0.8, d * 0.9 + p.ph, 0.9);
  }
}

// 黄昏：印章
function makeSeal() {
  const s = POS.seal[2] * u;
  S.seal = sprite(s * 1.1, s * 1.1, s * 0.55, s * 0.55, (c) => {
    const p = new Path2D(); p.roundRect(-s / 2, -s / 2, s, s, s * 0.06);
    pfill(c, p, K.terra, 1.6);
    c.save(); c.clip(p);
    c.strokeStyle = K.cream; c.lineWidth = s * 0.03; c.strokeRect(-s / 2 + s * 0.07, -s / 2 + s * 0.07, s * 0.86, s * 0.86);
    c.fillStyle = K.cream; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = fontCN(Math.round(s * 0.36), 700);
    const cell = s * 0.39;
    const at = [[cell / 2, -cell / 2], [cell / 2, cell / 2], [-cell / 2, -cell / 2], [-cell / 2, cell / 2]];
    SEAL.forEach((ch, i) => c.fillText(ch, at[i][0], at[i][1] + s * 0.01));
    const r = rng(4);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.5})`; c.beginPath(); c.arc((r() - 0.5) * s, (r() - 0.5) * s, s * (0.002 + r() * 0.01), 0, Math.PI * 2); c.fill(); }
    c.restore();
  });
}
function sceneEnd(T) {
  if (T < 58.0) return;
  const dusk = ss(58.0, 61.5, T);
  g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = rgba('#8A6A8E', 0.45 * dusk); g.fillRect(0, 0, W, H); g.restore();
  const e = evs('final')[0];
  const t0 = e ? e.t : 58.0;
  const k = eo(prog(T, t0, t0 + 0.28));
  if (k > 0) {
    const sc = lerp(1.6, 1, k) * (1 + 0.03 * Math.exp(-Math.max(0, T - t0 - 0.28) / 0.15) * (T > t0 + 0.28 ? 1 : 0));
    drawSpr(S.seal, X(POS.seal[0]), Y(POS.seal[1]), sc, -0.05, Math.min(1, k * 2) * (1 - ss(64.6, 65.8, T)));
  }
}

// ================= 主绘制 =================
function renderAt(T) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
  drawSky(T);
  sceneNight(T);
  sceneSky(T);
  sceneDay(T);
  sceneFlute(T);
  sceneBloom(T);
  sceneCave(T);
  sceneEnd(T);
  // 纸纹 + 暗角
  g.save(); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.6; g.drawImage(TEX, 0, 0); g.restore();
  g.drawImage(VIG, 0, 0);
  drawText(T);
  // 开头淡入、结尾淡出
  const fade = Math.max(1 - ss(0, 0.7, T), ss(64.8, 66.0, T));
  if (fade > 0) { g.globalAlpha = fade; g.fillStyle = '#141B30'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
}

// ================= 导出 =================
function grab() {
  const d = g.getImageData(0, 0, W, H).data;
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < d.length; i += CH) s += String.fromCharCode.apply(null, d.subarray(i, i + CH));
  return btoa(s);
}
async function init() {
  const loads = [];
  for (const L of LINES) {
    loads.push(document.fonts.load(fontCN(40, L.big ? 700 : 400), L.cn + (L.sub || '')));
    loads.push(document.fonts.load(fontEN(20, !L.big, L.big ? 600 : 400), L.en));
    if (L.sub) loads.push(document.fonts.load(fontCN(20, 400), L.sub));
  }
  loads.push(document.fonts.load(fontCN(40, 700), LABELS.join('') + SEAL.join('')));
  await Promise.all(loads);
  EV = (await (await fetch('events.json')).json()).events;
  makeTexture();
  buildSprites();
  for (const k of Object.keys(HILLS)) HILLS[k].forEach((L, i) => { L.spr = makeHill(L, 500 + i); });
  S.cliffP = cliffPaths();
  planFlowers();
  planPetals();
  makeSeal();
  return { W, H };
}
window.film = { init, renderAt, grab };
window.filmReady = init().then((r) => {
  if (qs.has('T')) renderAt(+qs.get('T'));
  window.filmDone = true;
  return r;
}).catch((e) => { window.filmError = String((e && e.stack) || e); });
