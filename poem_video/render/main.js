// 《杏林春暖》—— 藏头诗“肉宝迷人又可爱”视频渲染器
// 每一帧都是时间 t 的纯函数：window.renderFrame(t) 画出第 t 秒的画面（可并行、可任意定格）。
import { Background, Post, ridgeY } from './gl.js';

const TL = await (await fetch('../timeline.json')).json();
let ENV = null;
try { ENV = await (await fetch('../build/envelope.json')).json(); } catch (e) { ENV = null; }
const W = TL.width, H = TL.height, BEAT = TL.beat;
const Q = new URLSearchParams(location.search);

// ------------------------------------------------------------------ 色彩（Loyel 渐变蓝为底，金与杏花粉为语义点缀）
const LOY = { 10: '#F4F7FB', 20: '#E8EEF6', 30: '#CCDBEB', 40: '#9FBDDA', 50: '#6C9AC4', 60: '#497DAE', 70: '#376392', 80: '#2E5076', 90: '#2B4868', 100: '#263B54' };
const GOLD = { hi: '#FFF3CF', mid: '#EBCB86', deep: '#C49A52', glow: 'rgba(240,200,120,' };
const INK = '#091019';
const VERM = '#B8433A';

// ------------------------------------------------------------------ 工具
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeOutBack = (t, s = 1.6) => { t = clamp(t); return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); };
const env = (t, a, b, c, d) => smooth(a, b, t) * (1 - smooth(c, d, t));
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function bez(p0, p1, p2, p3, t) { const u = 1 - t; return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]; }
function qbez(p0, p1, p2, t) { const u = 1 - t; return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]; }
function pulse(t) { if (!ENV) return 0.5; const i = clamp(Math.floor(t * ENV.fps), 0, ENV.rms.length - 1); return ENV.rms[i]; }
function onset(t) { if (!ENV) return 0; const i = clamp(Math.floor(t * ENV.fps), 0, ENV.onset.length - 1); return ENV.onset[i]; }

// ------------------------------------------------------------------ 字体
const FONTS = [['MaShan', '../fonts/MaShanZheng-Regular.ttf'], ['ZhiMang', '../fonts/ZhiMangXing-Regular.ttf'], ['XiaoWei', '../fonts/ZCOOLXiaoWei-Regular.ttf']];
await Promise.all(FONTS.map(async ([n, u]) => { const f = new FontFace(n, `url(${u})`); await f.load(); document.fonts.add(f); }));

// ------------------------------------------------------------------ 画布
const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
const ctx = comp.getContext('2d');
const scratch = document.createElement('canvas'); scratch.width = 900; scratch.height = 900;
const sctx = scratch.getContext('2d');
const BG = new Background(Number(Q.get('bgscale') || 0.5));
const POST = new Post(document.getElementById('post'));

// ------------------------------------------------------------------ 字形缓存与取样
const glyphCache = new Map();
function goldGrad(c, size) {
  const g = c.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
  g.addColorStop(0, GOLD.hi); g.addColorStop(0.45, GOLD.mid); g.addColorStop(1, GOLD.deep);
  return g;
}
function glyph(ch, font, size, style) {
  const key = `${ch}|${font}|${size}|${style}`;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const S = Math.ceil(size * 1.5);
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  g.font = `${size}px ${font}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (style === 'gold') g.fillStyle = goldGrad(g, size);
  else if (style === 'ivory') g.fillStyle = LOY[10];
  else if (style === 'ink') g.fillStyle = INK;
  else if (style === 'white') g.fillStyle = '#FFFFFF';
  else g.fillStyle = style;
  g.fillText(ch, 0, size * 0.04);
  glyphCache.set(key, c);
  return c;
}
function samplePoints(ch, font, size, step, seed) {
  const c = glyph(ch, font, size, 'white');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const R = rng(seed); const pts = [];
  for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) {
    const jx = x + Math.floor(R() * step), jy = y + Math.floor(R() * step);
    if (jx < c.width && jy < c.height && d[(jy * c.width + jx) * 4 + 3] > 140) pts.push([jx - c.width / 2, jy - c.height / 2]);
  }
  return pts;
}

// 书写式出现：自上而下的软边遮罩 + 前沿金色流光 + 光晕
function drawGlyph(g, x, y, scale = 1, alpha = 1, opt = {}) {
  if (alpha <= 0.002) return;
  const w = g.width * scale, h = g.height * scale;
  const p = opt.reveal ?? 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (opt.rot) { ctx.translate(x, y); ctx.rotate(opt.rot); ctx.translate(-x, -y); }
  if (opt.glow) { ctx.shadowColor = opt.glowColor || GOLD.glow + '0.65)'; ctx.shadowBlur = opt.glow; }
  if (opt.blur) ctx.filter = `blur(${opt.blur.toFixed(1)}px)`;
  if (p >= 0.999) {
    ctx.drawImage(g, x - w / 2, y - h / 2, w, h);
  } else if (p > 0) {
    const S = g.width;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, S + 4, S + 4);
    sctx.drawImage(g, 0, 0);
    const band = 0.22;
    const f0 = lerp(-band, 1, p);
    const gr = sctx.createLinearGradient(S * 0.15, 0, S * 0.32, S);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(clamp(f0), 'rgba(0,0,0,1)');
    gr.addColorStop(clamp(f0 + band), 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.globalCompositeOperation = 'destination-in';
    sctx.fillStyle = gr; sctx.fillRect(0, 0, S, S);
    // 前沿流光
    sctx.globalCompositeOperation = 'source-atop';
    const gl2 = sctx.createLinearGradient(S * 0.15, 0, S * 0.32, S);
    const c0 = clamp(f0 - 0.08), c1 = clamp(f0 + band * 0.5), c2 = clamp(f0 + band);
    gl2.addColorStop(0, 'rgba(255,240,200,0)');
    gl2.addColorStop(c0, 'rgba(255,240,200,0)');
    gl2.addColorStop(c1, 'rgba(255,246,220,0.95)');
    gl2.addColorStop(c2, 'rgba(255,240,200,0)');
    gl2.addColorStop(1, 'rgba(255,240,200,0)');
    sctx.fillStyle = gl2; sctx.fillRect(0, 0, S, S);
    sctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(scratch, 0, 0, S, S, x - w / 2, y - h / 2, w, h);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 版式
const COL_X = 836, COL_Y0 = 470, COL_STEP = 160, COL_SIZE = 136;
const LINES = TL.lines.map((l) => ({ ...l, chars: [...l.text], times: TL.charBeats.map((b) => l.start + b * BEAT) }));
const SCROLL = { x: (i) => 540 + (3 - i) * 118, y: (j) => 566 + j * 112, size: 92 };
const ACRO = { x: 540, y: (k) => 418 + k * 178, size: 168 };
const FINAL = { bo: [540, 650], ai: [540, 1070], size: 360 };

// ------------------------------------------------------------------ 镜头与背景参数
function camAt(t) { return 60 + t * 13 + 40 * smooth(42, 50, t); }
function yOffAt(t) { return 300 * (1 - easeOut(t / 7.5)) - 40 * smooth(46, 52, t) * (1 - smooth(60, 66, t)); }
function dawnAt(t) { return smooth(42.0, 46.5, t); }

// ------------------------------------------------------------------ 杏枝（第 1–2 句）
const BRANCH = (() => {
  const R = rng(20261129);
  const segs = [], blossoms = [];
  const main = [[-70, 930], [110, 872], [280, 812], [440, 735], [585, 655], [705, 612]];
  // Catmull-Rom 取样
  const pts = [];
  for (let i = 0; i < main.length - 1; i++) {
    const p0 = main[Math.max(0, i - 1)], p1 = main[i], p2 = main[i + 1], p3 = main[Math.min(main.length - 1, i + 2)];
    for (let k = 0; k < 10; k++) {
      const t = k / 10, t2 = t * t, t3 = t2 * t;
      pts.push([0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
    }
  }
  pts.push(main[main.length - 1]);
  const N = pts.length - 1;
  for (let i = 0; i < N; i++) {
    const s0 = i / N, s1 = (i + 1) / N;
    const wob = (R() - 0.5) * 6;
    segs.push({ a: pts[i], b: [pts[i + 1][0], pts[i + 1][1] + wob * 0.3], w0: lerp(46, 5, s0), w1: lerp(46, 5, s1), s0: s0 * 0.75, s1: s1 * 0.75 });
  }
  function grow(x, y, ang, len, w, s, depth) {
    let cx = x, cy = y, a = ang;
    const n = Math.max(3, Math.round(len / 22));
    for (let k = 0; k < n; k++) {
      a += (R() - 0.5) * 0.35;
      const nx = cx + Math.cos(a) * len / n, ny = cy + Math.sin(a) * len / n;
      const sa = s + (k / n) * len / 1200, sb = s + ((k + 1) / n) * len / 1200;
      const wa = lerp(w, 1.6, k / n), wb = lerp(w, 1.6, (k + 1) / n);
      segs.push({ a: [cx, cy], b: [nx, ny], w0: wa, w1: wb, s0: sa, s1: sb });
      if (k > 0 && R() < 0.55) blossoms.push({ x: nx + (R() - 0.5) * 10, y: ny + (R() - 0.5) * 10, s: sb + 0.02, size: 19 + R() * 15, rot: R() * 6.28, late: R() < 0.35 });
      if (depth < 2 && k === Math.floor(n / 2) && R() < 0.8) grow(nx, ny, a + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.5), len * 0.5, wb * 0.8, sb, depth + 1);
      cx = nx; cy = ny;
    }
    blossoms.push({ x: cx, y: cy, s: s + len / 1200 + 0.03, size: 22 + R() * 12, rot: R() * 6.28, late: false });
  }
  const forks = [[0.22, -1.35, 210], [0.34, 0.55, 150], [0.47, -1.0, 240], [0.58, -2.2, 130], [0.66, 0.75, 170], [0.78, -0.6, 160], [0.88, -1.6, 120], [0.95, 0.2, 90]];
  for (const [u, da, len] of forks) {
    const i = Math.floor(u * N);
    const p = pts[i], q = pts[i + 1];
    const base = Math.atan2(q[1] - p[1], q[0] - p[0]);
    grow(p[0], p[1], base + da, len * 1.15, lerp(46, 5, u) * 0.5, u * 0.75, 0);
  }
  for (let i = 4; i < N; i += 3) {
    if (R() < 0.6) blossoms.push({ x: pts[i][0] + (R() - 0.5) * 24, y: pts[i][1] - 6 - R() * 14, s: i / N * 0.75 + 0.05, size: 14 + R() * 12, rot: R() * 6.28, late: R() < 0.4 });
  }
  const anchor = pts[Math.floor(0.6 * N)];
  return { segs, blossoms, anchor };
})();

function sway(x, y, t) {
  const k = clamp((x + 70) / 780);
  return [x + Math.sin(t * 0.8 + 1.3) * 2 * k, y + Math.sin(t * 0.9 + x * 0.004) * 5 * k * k];
}

function drawBlossom(x, y, size, rot, k, alpha, t) {
  if (k <= 0.01 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y); ctx.rotate(rot + Math.sin(t * 0.7 + rot) * 0.05);
  const s = size * k;
  ctx.shadowColor = 'rgba(255,205,215,0.55)'; ctx.shadowBlur = 10;
  for (let j = 0; j < 5; j++) {
    ctx.save();
    ctx.rotate(j * Math.PI * 2 / 5);
    const g = ctx.createRadialGradient(0, -s * 0.15, 0, 0, -s * 0.42, s * 0.5);
    g.addColorStop(0, '#FFF8F7'); g.addColorStop(0.6, '#F9E2E4'); g.addColorStop(1, '#EDB7BF');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, -s * 0.42, s * 0.33, s * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#C96E7C';
  ctx.beginPath(); ctx.arc(0, 0, s * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,120,0.9)'; ctx.lineWidth = 1;
  for (let j = 0; j < 7; j++) {
    const a = j * 0.9 + 0.3; const r = s * 0.32;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
    ctx.fillStyle = GOLD.mid; ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1.6, 0, 6.3); ctx.fill();
  }
  ctx.restore();
}

function drawBranch(t, alpha) {
  if (alpha <= 0.01) return;
  const G = easeInOut((t - 6.0) / 3.6) * 0.75 + 0.25 * smooth(9.0, 12.5, t);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // 枝干：墨色主体 + 月光勾边
  for (const pass of [0, 1, 2]) {
    ctx.lineCap = pass === 0 ? 'round' : 'butt';
    for (const s of BRANCH.segs) {
      if (G <= s.s0) continue;
      const fr = clamp((G - s.s0) / (s.s1 - s.s0));
      const a = sway(s.a[0], s.a[1], t), b0 = sway(s.b[0], s.b[1], t);
      const b = [lerp(a[0], b0[0], fr), lerp(a[1], b0[1], fr)];
      const w = lerp(s.w0, s.w1, fr * 0.5);
      if (pass === 0) {
        ctx.strokeStyle = 'rgba(7,11,17,0.97)'; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      } else if (pass === 1) {
        // 枯笔：略浅的墨色与飞白（等所有墨线画完再叠，避免接缝处出现横纹）
        if (w > 8) {
          ctx.strokeStyle = 'rgba(40,56,76,0.45)'; ctx.lineWidth = w * 0.26;
          ctx.beginPath(); ctx.moveTo(a[0], a[1] + w * 0.18); ctx.lineTo(b[0], b[1] + w * 0.18); ctx.stroke();
          ctx.strokeStyle = 'rgba(70,92,118,0.28)'; ctx.lineWidth = Math.max(1, w * 0.06);
          ctx.beginPath(); ctx.moveTo(a[0], a[1] - w * 0.12); ctx.lineTo(b[0], b[1] - w * 0.12); ctx.stroke();
        }
      } else {
        ctx.strokeStyle = 'rgba(170,198,228,0.30)'; ctx.lineWidth = Math.max(1, w * 0.16);
        ctx.beginPath(); ctx.moveTo(a[0], a[1] - w * 0.42); ctx.lineTo(b[0], b[1] - w * 0.42); ctx.stroke();
      }
    }
  }
  ctx.restore();
  // 花：随枝条生长逐朵开放；“杏林妍”时再开一批
  for (const bl of BRANCH.blossoms) {
    const tb = bl.late ? 13.2 + hash1(bl.x) * 2.2 : 6.0 + (bl.s / 1.0) * 3.6 * 1.1 + 0.25 + hash1(bl.y) * 0.5;
    const k = easeOutBack((t - tb) / 0.75);
    const bud = clamp((t - tb + 0.8) / 0.8) * 0.35;
    const [x, y] = sway(bl.x, bl.y, t);
    if (t < tb) { if (G > bl.s - 0.03) { ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#E6A3AE'; ctx.beginPath(); ctx.arc(x, y, bl.size * 0.18 * bud / 0.35, 0, 6.3); ctx.fill(); ctx.restore(); } }
    else drawBlossom(x, y, bl.size, bl.rot, k, alpha, t);
  }
}

// ------------------------------------------------------------------ 葫芦（第 2 句：宝壶悬处）
const GOURD_PATH = new Path2D('M0,18 C22,18 40,34 38,56 C36,76 18,84 17,96 C16,104 64,112 64,152 C64,190 34,212 0,212 C-34,212 -64,190 -64,152 C-64,112 -16,104 -17,96 C-18,84 -36,76 -38,56 C-40,34 -22,18 0,18 Z');
function gourdState(t) {
  const t0 = TL.lines[1].start;
  const drop = easeOutBack((t - t0) / 0.7, 2.2);
  const u = Math.max(0, t - t0 - 0.3);
  const th = 0.20 * Math.exp(-u * 0.30) * Math.sin(u * 2.3) + 0.035 * Math.sin(t * 1.25);
  const L = 104 * clamp(drop, 0, 1.2);
  const [ax, ay] = sway(BRANCH.anchor[0], BRANCH.anchor[1], t);
  return { ax, ay, th, L, drop };
}
function drawGourd(t, alpha) {
  if (alpha <= 0.01) return;
  const t0 = TL.lines[1].start;
  if (t < t0) return;
  const { ax, ay, th, L } = gourdState(t);
  const pr = pulse(t);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(ax, ay);
  ctx.rotate(th);
  // 系绳
  ctx.strokeStyle = 'rgba(214,180,120,0.9)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, L); ctx.stroke();
  ctx.translate(0, L);
  const sc = 0.95;
  ctx.scale(sc, sc);
  // 光晕
  const glowA = smooth(t0 + 0.6, t0 + 1.6, t) * (0.55 + 0.35 * pr);
  const rg = ctx.createRadialGradient(0, 130, 10, 0, 130, 300);
  rg.addColorStop(0, `rgba(255,214,150,${0.42 * glowA})`); rg.addColorStop(0.4, `rgba(240,180,110,${0.16 * glowA})`); rg.addColorStop(1, 'rgba(240,180,110,0)');
  ctx.fillStyle = rg; ctx.fillRect(-320, -180, 640, 640);
  // 填色（琥珀）
  const fillA = smooth(t0 + 0.5, t0 + 1.5, t);
  if (fillA > 0) {
    ctx.save(); ctx.globalAlpha = alpha * fillA;
    const g = ctx.createRadialGradient(-18, 120, 10, 0, 140, 120);
    g.addColorStop(0, '#F9DA98'); g.addColorStop(0.45, '#D9A04E'); g.addColorStop(1, '#7A4B1E');
    ctx.fillStyle = g; ctx.fill(GOURD_PATH);
    ctx.fillStyle = 'rgba(255,250,235,0.35)';
    ctx.beginPath(); ctx.ellipse(-20, 52, 9, 16, -0.3, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-32, 140, 12, 26, -0.25, 0, 6.3); ctx.fill();
    // 腰间红绳与流苏
    ctx.strokeStyle = VERM; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, 96, 19, 5, 0, 0, 6.3); ctx.stroke();
    const sw = Math.sin(t * 2.1) * 4;
    ctx.lineWidth = 2.2;
    for (let j = -2; j <= 2; j++) { ctx.beginPath(); ctx.moveTo(14, 99); ctx.quadraticCurveTo(20 + j * 2, 140, 22 + j * 3 + sw, 175 + Math.abs(j) * 3); ctx.stroke(); }
    ctx.fillStyle = GOLD.mid; ctx.beginPath(); ctx.arc(15, 101, 5, 0, 6.3); ctx.fill();
    ctx.restore();
  }
  // 金线勾勒（描画动画）
  const drawP = easeInOut((t - t0 - 0.1) / 1.1);
  ctx.setLineDash([960 * drawP, 2000]);
  ctx.strokeStyle = GOLD.hi; ctx.lineWidth = 3;
  ctx.shadowColor = GOLD.glow + '0.9)'; ctx.shadowBlur = 16;
  ctx.stroke(GOURD_PATH);
  ctx.setLineDash([]);
  // 柄
  ctx.fillStyle = '#6B5A3A';
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.lineTo(5, 20); ctx.lineTo(-5, 20); ctx.closePath(); ctx.fill();
  ctx.restore();
}
// 葫芦口升起的药香光点（世界坐标）
function drawGourdMotes(t, alpha) {
  const t0 = TL.lines[1].start + 0.9;
  if (t < t0 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 70; i++) {
    const te = t0 + i * 0.075;
    const age = t - te;
    if (age < 0 || age > 3.2) continue;
    const { ax, ay, th, L } = gourdState(te);
    const sx = ax + Math.sin(th) * -(L + 10), sy = ay + Math.cos(th) * (L + 10);
    const x = sx + Math.sin(age * 1.8 + i) * 14 * age + (hash1(i) - 0.5) * 40 * age;
    const y = sy - age * (60 + hash1(i + 9) * 50);
    const a = alpha * Math.sin(Math.PI * clamp(age / 3.2)) * 0.9;
    const r = 1.4 + hash1(i + 3) * 2.2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
    g.addColorStop(0, `rgba(255,236,190,${a})`); g.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 第 3 句：妙手金笔一扫
const STROKE = { p0: [70, 1360], p1: [330, 1180], p2: [380, 760], p3: [700, 560] };
function drawMiaoShou(t) {
  const L3 = TL.lines[2].start;
  const ta = L3 + 1.95, tb = L3 + 2.75;
  if (t < ta || t > L3 + 5.0) return;
  const prog = easeInOut((t - ta) / (tb - ta));
  const fade = 1 - smooth(L3 + 3.4, L3 + 4.8, t);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const N = 90;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u > prog) break;
    const [x, y] = bez(STROKE.p0, STROKE.p1, STROKE.p2, STROKE.p3, u);
    const w = 6 + 22 * Math.sin(Math.PI * Math.pow(u, 0.8)) * (1 - 0.3 * u);
    const head = Math.exp(-(prog - u) * 12);
    const g = ctx.createRadialGradient(x, y, 0, x, y, w * 1.8);
    g.addColorStop(0, `rgba(255,236,186,${(0.22 + 0.5 * head) * fade})`);
    g.addColorStop(0.5, `rgba(235,190,110,${(0.10 + 0.2 * head) * fade})`);
    g.addColorStop(1, 'rgba(235,190,110,0)');
    ctx.fillStyle = g; ctx.fillRect(x - w * 1.8, y - w * 1.8, w * 3.6, w * 3.6);
  }
  // 飞溅的金星
  for (let i = 0; i < 120; i++) {
    const u = hash1(i * 3.7);
    const te = ta + u * (tb - ta);
    const age = t - te;
    if (age < 0 || age > 1.6) continue;
    const [x0, y0] = bez(STROKE.p0, STROKE.p1, STROKE.p2, STROKE.p3, u);
    const ang = hash1(i + 1.3) * Math.PI * 2;
    const sp = 60 + hash1(i + 7.1) * 220;
    const x = x0 + Math.cos(ang) * sp * easeOut(age / 1.6);
    const y = y0 + Math.sin(ang) * sp * easeOut(age / 1.6) - 20 * age;
    const a = (1 - age / 1.6) * 0.95;
    ctx.fillStyle = `rgba(255,232,170,${a})`;
    ctx.beginPath(); ctx.arc(x, y, 1.2 + hash1(i) * 2, 0, 6.3); ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 第 4 句：仙鹤翩翩
function drawCrane(x, y, sc, heading, phase, alpha, dim = 1) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y); ctx.rotate(heading); ctx.scale(sc, sc);
  const flap = Math.sin(phase);
  const white = dim >= 1 ? '#F4F7FB' : `rgba(${Math.round(244 * dim)},${Math.round(247 * dim)},${Math.round(251 * dim)},1)`;
  const black = '#0D131B';
  const wing = (far) => {
    const sy = (flap >= 0 ? 1 : -1) * Math.max(0.16, Math.abs(flap)) * (far ? 0.8 : 1);
    const Lw = 200;
    ctx.save();
    ctx.translate(far ? 4 : 10, far ? -10 : -6);
    ctx.scale(1, sy);
    if (far) ctx.globalAlpha *= 0.8;
    // 黑色飞羽：沿后缘的“指”
    ctx.fillStyle = black;
    for (let k = 0; k < 10; k++) {
      const u = k / 9;
      const bx = lerp(-4, -44, u), by = lerp(-Lw * 0.97, -14, u);
      const len = lerp(78, 44, u);
      const tipDy = lerp(-18, 14, u);
      ctx.beginPath();
      ctx.moveTo(bx + 10, by - 2);
      ctx.quadraticCurveTo(bx - len * 0.55, by + tipDy * 0.3, bx - len, by + tipDy);
      ctx.quadraticCurveTo(bx - len * 0.5, by + tipDy * 0.6 + 9, bx - 2, by + 12);
      ctx.closePath(); ctx.fill();
    }
    // 白色覆羽
    ctx.fillStyle = far ? '#B6C3D3' : white;
    ctx.beginPath();
    ctx.moveTo(34, 2);
    ctx.bezierCurveTo(56, -Lw * 0.30, 40, -Lw * 0.78, 4, -Lw);
    ctx.bezierCurveTo(-6, -Lw * 0.70, -28, -Lw * 0.30, -42, -4);
    ctx.closePath(); ctx.fill();
    // 羽轴暗示
    ctx.strokeStyle = far ? 'rgba(120,140,165,0.5)' : 'rgba(170,190,215,0.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(26, -6); ctx.quadraticCurveTo(28, -Lw * 0.5, 2, -Lw * 0.92); ctx.stroke();
    ctx.restore();
  };
  wing(true);
  // 腿
  ctx.strokeStyle = black; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-40, 10); ctx.lineTo(-165, 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-40, 14); ctx.lineTo(-160, 30); ctx.stroke();
  // 尾部黑羽
  ctx.fillStyle = black;
  ctx.beginPath(); ctx.moveTo(-52, -6); ctx.quadraticCurveTo(-95, -4, -104, 12); ctx.quadraticCurveTo(-80, 16, -50, 10); ctx.closePath(); ctx.fill();
  // 身体
  ctx.fillStyle = white;
  ctx.beginPath(); ctx.ellipse(0, 0, 72, 23, -0.04, 0, Math.PI * 2); ctx.fill();
  // 颈（黑）
  ctx.strokeStyle = black; ctx.lineWidth = 12;
  ctx.beginPath(); ctx.moveTo(52, -8); ctx.quadraticCurveTo(110, -26, 160, -18); ctx.stroke();
  ctx.lineWidth = 9;
  // 头、丹顶、喙
  ctx.fillStyle = black; ctx.beginPath(); ctx.arc(166, -18, 10.5, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#C8463C'; ctx.beginPath(); ctx.arc(165, -24, 5.5, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#CDBA8E';
  ctx.beginPath(); ctx.moveTo(174, -22); ctx.lineTo(222, -14); ctx.lineTo(174, -13); ctx.closePath(); ctx.fill();
  wing(false);
  ctx.restore();
}
const CRANE_PATH = { p0: [-300, 1180], p1: [260, 760], p2: [640, 330], p3: [1320, 160] };
function cranePos(t, t0, t1, path) {
  const u = clamp((t - t0) / (t1 - t0));
  const p = bez(path.p0, path.p1, path.p2, path.p3, u);
  const q = bez(path.p0, path.p1, path.p2, path.p3, clamp(u + 0.01));
  return { p, ang: Math.atan2(q[1] - p[1], q[0] - p[0]), u };
}
function drawCranes(t) {
  const L4 = TL.lines[3].start;
  const t0 = L4 - 0.6, t1 = L4 + 6.6;
  if (t < t0 || t > t1) return;
  // 光之飘带：沿飞行轨迹的拖尾
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 0; r < 3; r++) {
    ctx.beginPath();
    let first = true;
    for (let k = 0; k <= 40; k++) {
      const tt = t - 1.6 + k * 0.04;
      if (tt < t0) continue;
      const { p, ang } = cranePos(tt, t0, t1, CRANE_PATH);
      const off = (r - 1) * 14 + Math.sin(tt * 3.0 + r * 2.0) * 10;
      const x = p[0] - Math.sin(ang) * off - Math.cos(ang) * 120, y = p[1] + Math.cos(ang) * off - Math.sin(ang) * 120 + 20;
      if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
    }
    const { p } = cranePos(t, t0, t1, CRANE_PATH);
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], 600);
    g.addColorStop(0, `rgba(255,236,196,${0.55 - r * 0.12})`); g.addColorStop(1, 'rgba(255,236,196,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 3 - r * 0.6; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,220,160,0.8)'; ctx.shadowBlur = 12;
    ctx.stroke();
  }
  ctx.restore();
  const a = smooth(t0, t0 + 0.4, t) * (1 - smooth(t1 - 0.6, t1, t));
  // 远处小鹤
  const far = cranePos(t, t0 + 0.9, t1 + 1.5, { p0: [-120, 760], p1: [200, 560], p2: [500, 420], p3: [1200, 260] });
  drawCrane(far.p[0], far.p[1], 0.42, far.ang, t * 5.2 + 1.0, a * 0.85, 0.75);
  const c = cranePos(t, t0, t1, CRANE_PATH);
  const glide = 0.55 + 0.45 * Math.sin(t * 0.9);
  drawCrane(c.p[0], c.p[1], 1.05, c.ang * 0.85, t * 4.4 * glide + 2.0, a, 1);
}

// ------------------------------------------------------------------ 第 5 句：美名远播（以“永胜”为圆心的光环 + 群山灯火）
function nameCenter() { return [COL_X, COL_Y0 + 2.5 * COL_STEP]; }
const RING_TIMES = (() => { const L5 = LINES[4]; return [L5.times[2], L5.times[3], L5.times[4], L5.times[5], L5.times[6], L5.times[6] + 0.75, L5.times[6] + 1.5]; })();
const LIGHTS = (() => { const R = rng(55); const a = []; for (let i = 0; i < 70; i++) a.push({ layer: R() < 0.45 ? 0 : (R() < 0.6 ? 1 : 2), x: R() * 1180 - 50, dy: 6 + R() * 60, f: R() * 6.28 }); return a; })();
function drawRings(t) {
  const [cx, cy] = nameCenter();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  RING_TIMES.forEach((tr, k) => {
    const age = t - tr;
    if (age < 0 || age > 3.2) return;
    const R = 40 + easeOut(age / 3.2) * (1500 - k * 90);
    const a = (1 - age / 3.2) * (k < 5 ? 0.85 : 0.45);
    ctx.strokeStyle = `rgba(245,212,150,${a * 0.75})`;
    ctx.lineWidth = 2.2 + 3 * (1 - age / 3.2);
    ctx.shadowColor = 'rgba(255,214,150,0.9)'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 0.92, 0, 0, Math.PI * 2); ctx.stroke();
  });
  ctx.restore();
}
function drawLights(t) {
  const L5 = TL.lines[4].start;
  const vis = smooth(L5, L5 + 0.5, t) * (1 - smooth(TL.lines[6].start + 1.0, TL.lines[6].start + 3.5, t));
  if (vis <= 0.01) return;
  const cam = camAt(t), yo = yOffAt(t);
  const [cx, cy] = nameCenter();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const L of LIGHTS) {
    const y = ridgeY(L.layer, L.x, cam, yo) + L.dy;
    const d = Math.hypot(L.x - cx, (y - cy) / 0.92);
    // 被光环扫过时点亮
    let on = 0;
    for (const tr of RING_TIMES.slice(0, 5)) { const age = t - tr; if (age > 0) { const R = 40 + easeOut(age / 3.2) * 1500; if (R > d) on = Math.max(on, 1); } }
    if (on <= 0) continue;
    const fl = 0.75 + 0.25 * Math.sin(t * 7 + L.f);
    const s = (L.layer === 0 ? 2.2 : L.layer === 1 ? 3 : 3.8);
    const a = vis * fl;
    const g = ctx.createRadialGradient(L.x, y, 0, L.x, y, s * 7);
    g.addColorStop(0, `rgba(255,226,160,${a})`); g.addColorStop(0.25, `rgba(255,190,110,${a * 0.5})`); g.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = g; ctx.fillRect(L.x - s * 7, y - s * 7, s * 14, s * 14);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 第 6 句：玉堂仙阁 + 祥云
function pavilionPath(c) {
  // 局部坐标，宽约 420，底在 y=0
  const p = new Path2D();
  // 台基
  p.rect(-190, -20, 380, 20); p.rect(-160, -34, 320, 14);
  // 柱
  for (const x of [-130, -60, 60, 130]) { p.moveTo(x, -34); p.lineTo(x, -150); }
  p.moveTo(-145, -150); p.lineTo(145, -150);
  // 下檐（翘角）
  p.moveTo(-230, -166); p.quadraticCurveTo(-200, -170, -170, -180); p.lineTo(-110, -215); p.lineTo(110, -215); p.lineTo(170, -180); p.quadraticCurveTo(200, -170, 230, -166);
  p.moveTo(-230, -166); p.quadraticCurveTo(-245, -178, -238, -192);
  p.moveTo(230, -166); p.quadraticCurveTo(245, -178, 238, -192);
  p.moveTo(-170, -180); p.lineTo(170, -180);
  // 上层
  p.rect(-80, -270, 160, 55);
  for (const x of [-50, 0, 50]) { p.moveTo(x, -215); p.lineTo(x, -270); }
  p.moveTo(-160, -282); p.quadraticCurveTo(-130, -286, -100, -298); p.lineTo(-40, -330); p.lineTo(40, -330); p.lineTo(100, -298); p.quadraticCurveTo(130, -286, 160, -282);
  p.moveTo(-160, -282); p.quadraticCurveTo(-172, -292, -166, -304);
  p.moveTo(160, -282); p.quadraticCurveTo(172, -292, 166, -304);
  p.moveTo(-40, -330); p.lineTo(-48, -342); p.moveTo(40, -330); p.lineTo(48, -342);
  p.moveTo(0, -330); p.lineTo(0, -360);
  p.moveTo(-8, -352); p.arc(0, -352, 8, 0, Math.PI * 2);
  return p;
}
const PAV = pavilionPath();
const PAV_FILL = (() => { const p = new Path2D(); p.moveTo(-230, -166); p.lineTo(-110, -215); p.lineTo(110, -215); p.lineTo(230, -166); p.closePath(); p.moveTo(-160, -282); p.lineTo(-40, -330); p.lineTo(40, -330); p.lineTo(160, -282); p.closePath(); p.rect(-145, -150, 290, 116); p.rect(-80, -270, 160, 55); return p; })();
function cloudCurl(x, y, s, flip = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s * flip, s);
  ctx.beginPath();
  ctx.moveTo(-120, 0);
  ctx.bezierCurveTo(-120, -40, -70, -60, -40, -40);
  ctx.bezierCurveTo(-30, -80, 30, -90, 50, -50);
  ctx.bezierCurveTo(80, -70, 130, -50, 120, -10);
  ctx.bezierCurveTo(140, 10, 120, 30, 90, 26);
  ctx.lineTo(-100, 26);
  ctx.bezierCurveTo(-130, 26, -135, 8, -120, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(16,28,44,0.55)'; ctx.fill();
  ctx.strokeStyle = 'rgba(204,219,235,0.85)'; ctx.lineWidth = 2.2 / s; ctx.stroke();
  // 卷涡
  ctx.beginPath();
  for (let k = 0; k < 60; k++) { const a = k * 0.18, r = 26 - k * 0.38; const px = -40 + Math.cos(a) * r, py = -40 + Math.sin(a) * r * 0.9 + 8; if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.stroke();
  ctx.beginPath();
  for (let k = 0; k < 60; k++) { const a = -k * 0.18 + 3.1, r = 22 - k * 0.32; const px = 50 + Math.cos(a) * r, py = -40 + Math.sin(a) * r * 0.9 + 6; if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.stroke();
  ctx.restore();
}
function drawPavilion(t) {
  const L6 = TL.lines[5].start;
  const a = smooth(L6 - 0.3, L6 + 0.8, t) * (1 - smooth(L6 + 5.6, L6 + 6.8, t));
  if (a <= 0.01) return;
  const rise = 60 * (1 - easeOut((t - L6 + 0.3) / 2.5));
  const x = 390, y = 1060 + rise + Math.sin(t * 0.8) * 6;
  // 祥云（后层）
  ctx.save(); ctx.globalAlpha = a * 0.9;
  cloudCurl(x - 210 + Math.sin(t * 0.3) * 20, y + 30, 0.9, 1);
  cloudCurl(x + 230 - Math.sin(t * 0.35) * 18, y + 10, 0.75, -1);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(x, y);
  ctx.scale(1.3, 1.3);
  // 背光
  const g = ctx.createRadialGradient(0, -180, 20, 0, -180, 420);
  g.addColorStop(0, `rgba(204,219,235,${0.30 + 0.12 * pulse(t)})`); g.addColorStop(1, 'rgba(204,219,235,0)');
  ctx.fillStyle = g; ctx.fillRect(-460, -620, 920, 880);
  const fillA = smooth(L6 + 0.9, L6 + 2.0, t);
  ctx.fillStyle = `rgba(232,238,246,${0.10 * fillA})`; ctx.fill(PAV_FILL);
  // 窗内暖光
  ctx.fillStyle = `rgba(255,214,150,${0.45 * fillA * (0.8 + 0.2 * Math.sin(t * 3))})`;
  for (const wx of [-95, -25, 25, 95]) ctx.fillRect(wx - 18, -130, 36, 70);
  ctx.fillRect(-60, -258, 40, 34); ctx.fillRect(20, -258, 40, 34);
  const drawP = easeInOut((t - L6 + 0.2) / 1.8);
  ctx.setLineDash([2600 * drawP, 4000]);
  ctx.strokeStyle = '#E8EEF6'; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(159,189,218,0.95)'; ctx.shadowBlur = 16;
  ctx.stroke(PAV);
  ctx.setLineDash([]);
  ctx.restore();
  // 祥云（前层）
  ctx.save(); ctx.globalAlpha = a;
  cloudCurl(x - 40 + Math.sin(t * 0.4) * 24, y + 70, 1.15, 1);
  cloudCurl(x + 300, y + 90, 0.6, 1);
  ctx.restore();
  // 潇洒：风的流线
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 5; k++) {
    const ph = (t - L6) * 0.32 + k * 0.21;
    const u = ph % 1;
    const yy = 560 + k * 170 + Math.sin(k * 2.1) * 40;
    const len = 520;
    const x0 = -300 + u * 1700;
    const gr = ctx.createLinearGradient(x0 - len, 0, x0, 0);
    gr.addColorStop(0, 'rgba(232,238,246,0)'); gr.addColorStop(1, `rgba(232,238,246,${0.35 * a * Math.sin(Math.PI * u)})`);
    ctx.strokeStyle = gr; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x0 - len, yy + 30); ctx.quadraticCurveTo(x0 - len * 0.4, yy - 40, x0, yy); ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 第 7 句与结尾：升起的暖光（济世间）
function drawRisingLights(t) {
  const t0 = TL.lines[6].start + 0.4;
  if (t < t0) return;
  const fadeAll = 1 - smooth(TL.finale.flyStart, TL.finale.flyStart + 3, t) * 0.6 - smooth(TL.transition.start, TL.transition.start + 2, t) * 0.4;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 260; i++) {
    const te = t0 + hash1(i * 1.7) * 9.0 + Math.floor(i / 260) * 0;
    const life = 4.5 + hash1(i + 2.2) * 3;
    const age = t - te;
    if (age < 0 || age > life) continue;
    const x0 = hash1(i + 0.3) * 1080;
    const y0 = 1350 + hash1(i + 5.1) * 520;
    const x = x0 + Math.sin(age * 0.9 + i) * 26;
    const y = y0 - age * (70 + hash1(i + 8.8) * 110);
    const a = Math.sin(Math.PI * clamp(age / life)) * 0.85 * fadeAll;
    const r = 1.2 + hash1(i + 4.4) * 2.4;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 6);
    g.addColorStop(0, `rgba(255,232,190,${a})`); g.addColorStop(0.3, `rgba(255,196,140,${a * 0.45})`); g.addColorStop(1, 'rgba(255,180,120,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r * 6, y - r * 6, r * 12, r * 12);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 环境粒子：金尘、杏花瓣
function drawDust(t, amount) {
  if (amount <= 0.01) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 140; i++) {
    const sp = 8 + hash1(i) * 22;
    const x = (hash1(i + 0.5) * 1180 + Math.sin(t * 0.3 + i) * 30 + t * (hash1(i + 9) - 0.5) * 10) % 1180 - 50;
    const y = ((hash1(i + 1.5) * 2100 - t * sp) % 2100 + 2100) % 2100 - 90;
    const tw = 0.5 + 0.5 * Math.sin(t * (1 + hash1(i + 3) * 2) + i);
    const a = amount * tw * 0.7;
    const r = 0.8 + hash1(i + 2.5) * 1.8;
    ctx.fillStyle = `rgba(255,228,170,${a})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill();
  }
  ctx.restore();
}
function drawPetals(t, amount, front) {
  if (amount <= 0.01) return;
  ctx.save();
  const N = front ? 26 : 46;
  for (let i = 0; i < N; i++) {
    const id = i + (front ? 500 : 0);
    const per = 9 + hash1(id) * 6;
    const ph = ((t + hash1(id + 1) * per) % per) / per;
    const x0 = hash1(id + 2) * 1300 - 50;
    const x = x0 - ph * (260 + hash1(id + 3) * 200) + Math.sin(ph * 12 + id) * 40;
    const y = -60 + ph * 2050;
    const sc = (front ? 1.6 : 0.9) * (0.7 + hash1(id + 4) * 0.6);
    const spin = t * (1.5 + hash1(id + 5) * 2) + id;
    const a = amount * (front ? 0.85 : 0.65) * smooth(0, 0.05, ph) * (1 - smooth(0.92, 1, ph));
    if (a <= 0.01) continue;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y); ctx.rotate(spin * 0.6); ctx.scale(Math.cos(spin) * sc, sc);
    const g = ctx.createLinearGradient(0, -8, 0, 8);
    g.addColorStop(0, '#FFF6F6'); g.addColorStop(1, '#EDB2BC');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.bezierCurveTo(7, -7, 8, 5, 0, 9); ctx.bezierCurveTo(-8, 5, -7, -7, 0, -9); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 诗句竖排
function softBacking(cx, cy, rx, ry, a) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(rx / 100, ry / 100);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 100);
  g.addColorStop(0, `rgba(5,9,15,${0.55 * a})`); g.addColorStop(0.55, `rgba(5,9,15,${0.38 * a})`); g.addColorStop(1, 'rgba(5,9,15,0)');
  ctx.fillStyle = g; ctx.fillRect(-100, -100, 200, 200);
  ctx.restore();
}
function drawColumnBacking(a) { softBacking(COL_X, COL_Y0 + COL_STEP * 3, 210, COL_STEP * 4.6, a); }
function drawLine(t, i) {
  const L = LINES[i];
  const tEnd = L.start + TL.lineDur;
  const out = smooth(tEnd - 0.75, tEnd - 0.05, t);
  if (t < L.start - 0.1 || out >= 0.999) return;
  const isLast = i === 6;
  const outK = isLast ? smooth(tEnd - 0.4, tEnd + 0.4, t) : out;
  drawColumnBacking(smooth(L.start - 0.4, L.start + 0.2, t) * (1 - outK));
  // 竖向金线
  const lineA = smooth(L.start, L.start + 0.8, t) * (1 - outK);
  if (lineA > 0) {
    const len = COL_STEP * 6.6 * easeOut((t - L.start) / 2.8);
    const gx = COL_X + COL_SIZE * 0.68;
    const gr = ctx.createLinearGradient(0, COL_Y0 - 70, 0, COL_Y0 - 70 + len);
    gr.addColorStop(0, `rgba(235,203,134,${0.0})`); gr.addColorStop(0.15, `rgba(235,203,134,${0.55 * lineA})`); gr.addColorStop(1, 'rgba(235,203,134,0)');
    ctx.fillStyle = gr; ctx.fillRect(gx, COL_Y0 - 70, 1.6, len);
  }
  L.chars.forEach((ch, k) => {
    const tc = L.times[k];
    if (t < tc - 0.05) return;
    const p = easeOut((t - tc) / 0.55);
    const head = k === 0;
    const size = head ? Math.round(COL_SIZE * 1.1) : COL_SIZE;
    const g = glyph(ch, 'MaShan', size, head ? 'gold' : 'ivory');
    const x = COL_X, y = COL_Y0 + k * COL_STEP - outK * 40;
    const birth = Math.exp(-Math.max(0, t - tc) * 3.0);
    const glow = (head ? 26 : 14) + 30 * birth;
    const alpha = 1 - outK;
    drawGlyph(g, x, y, 1 + 0.06 * birth, alpha, { reveal: p, glow, blur: outK * 8, glowColor: head ? GOLD.glow + '0.8)' : 'rgba(200,220,245,0.55)' });
  });
}

// ------------------------------------------------------------------ 片头
function drawTitle(t) {
  const I = TL.intro;
  if (t > I.titleOut + 1.4) return;
  const out = smooth(I.titleOut, I.titleOut + 1.2, t);
  const title = [...TL.title];
  title.forEach((ch, k) => {
    const tc = I.titleIn + k * 0.2;
    if (t < tc) return;
    const g = glyph(ch, 'ZhiMang', 176, 'gold');
    const x = 540 + (k - 1.5) * 196, y = 800 - out * 50;
    drawGlyph(g, x, y, 1, 1 - out, { reveal: easeOut((t - tc) / 0.7), glow: 30, blur: out * 10 });
  });
  // 副题
  const sa = smooth(I.subIn, I.subIn + 0.8, t) * (1 - out);
  if (sa > 0) {
    ctx.save();
    ctx.globalAlpha = sa;
    ctx.font = '44px XiaoWei';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = LOY[20];
    ctx.shadowColor = 'rgba(159,189,218,0.8)'; ctx.shadowBlur = 12;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
    ctx.fillText(TL.subtitle, 540, 968 - out * 30);
    const w = 300 * easeOut((t - I.subIn) / 1.2);
    ctx.fillStyle = 'rgba(235,203,134,0.8)';
    ctx.fillRect(540 - 330 - w * 0.0, 1032, 0, 0);
    ctx.fillRect(540 - w, 1036 - out * 30, w * 2, 1.4);
    ctx.restore();
  }
}

// ------------------------------------------------------------------ 结尾：全诗成卷 → 藏头点亮 → 飞成一列
const F = TL.finale, T = TL.transition, O = TL.outro;
function drawScroll(t) {
  if (t < F.scrollIn - 0.2 || t > F.flyEnd + 0.6) return;
  const open = easeInOut((t - F.scrollIn) / 1.1);
  const fade = 1 - smooth(F.flyStart, F.flyStart + 1.0, t);
  const top = 470, bot = 1330;
  const mid = (top + bot) / 2;
  const y0 = lerp(mid, top, open), y1 = lerp(mid, bot, open);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(12,19,30,0.88)';
  ctx.fillRect(122, y0, 836, y1 - y0);
  ctx.strokeStyle = 'rgba(235,203,134,0.75)'; ctx.lineWidth = 1.5;
  ctx.strokeRect(138, y0 + 14, 804, Math.max(0, y1 - y0 - 28));
  // 卷轴（上下轴杆）
  for (const yy of [y0, y1]) {
    const g = ctx.createLinearGradient(0, yy - 9, 0, yy + 9);
    g.addColorStop(0, '#5A3E22'); g.addColorStop(0.5, '#C49A52'); g.addColorStop(1, '#4A321C');
    ctx.fillStyle = g; ctx.fillRect(100, yy - 9, 880, 18);
    ctx.fillStyle = GOLD.mid; ctx.beginPath(); ctx.arc(96, yy, 11, 0, 6.3); ctx.arc(984, yy, 11, 0, 6.3); ctx.fill();
  }
  ctx.restore();
  // 字
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < 7; j++) {
      const ch = LINES[i].chars[j];
      const x = SCROLL.x(i), y = SCROLL.y(j);
      const tc = F.scrollIn + 0.5 + i * 0.13 + j * 0.03;
      const vis = smooth(tc, tc + 0.5, t) * (y > y0 + 30 && y < y1 - 30 ? 1 : 0);
      if (j === 0) continue; // 藏头字另画
      drawGlyph(glyph(ch, 'MaShan', SCROLL.size, 'ivory'), x, y, 1, vis * fade * 0.92, { glow: 8, glowColor: 'rgba(180,200,230,0.4)' });
    }
  }
}
function headState(k, t) {
  // 返回第 k 个藏头字的位置、大小、金色程度
  const th = F.heads[k];
  const sx = SCROLL.x(k), sy = SCROLL.y(0);
  const tx = ACRO.x, ty = ACRO.y(k);
  const fs = F.flyStart + k * 0.07, fe = F.flyEnd - 0.25 + k * 0.05;
  const u = easeInOut((t - fs) / (fe - fs));
  const ctrl = [lerp(sx, tx, 0.5) + (k - 3) * 70, Math.min(sy, ty) - 120 + k * 30];
  const p = qbez([sx, sy], ctrl, [tx, ty], u);
  const size = lerp(SCROLL.size, ACRO.size, u);
  const gold = smooth(th - 0.05, th + 0.25, t);
  return { x: p[0], y: p[1], size, gold, u };
}
function bounceAt(t, tm, amp) { const u = t - tm; if (u < 0 || u > 0.9) return 0; return amp * Math.sin(Math.PI * clamp(u / 0.32)) * Math.exp(-u * 2.2) + (u > 0.32 ? -amp * 0.25 * Math.sin(Math.PI * clamp((u - 0.32) / 0.4)) : 0); }
function drawSparkle(x, y, r, a, rot = 0) {
  if (a <= 0.01) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = `rgba(255,244,214,${a})`;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0); ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
  ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0); ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r); ctx.fill();
  ctx.restore();
}
function drawHeart(x, y, s, a) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = a;
  ctx.fillStyle = '#F3B9C3';
  ctx.shadowColor = 'rgba(255,190,205,0.9)'; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(0, 6); ctx.bezierCurveTo(-14, -4, -8, -16, 0, -8); ctx.bezierCurveTo(8, -16, 14, -4, 0, 6); ctx.fill();
  ctx.restore();
}
function drawAcrostic(t) {
  if (t < F.scrollIn + 0.3 || t > T.dissolveEnd + 1.2) return;
  const ACRO_TEXT = LINES.map((l) => l.chars[0]);
  // 列背后的暗底与金色光柱
  const colA = smooth(F.flyEnd - 0.6, F.flyEnd + 0.3, t) * (1 - smooth(T.start, T.start + 1.2, t));
  if (colA > 0) {
    softBacking(ACRO.x, (ACRO.y(0) + ACRO.y(6)) / 2, 260, (ACRO.y(6) - ACRO.y(0)) * 0.72, colA);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const sweep = ((t - F.flyEnd) / 1.6) % 1;
    const sy = lerp(ACRO.y(0) - 150, ACRO.y(6) + 150, sweep);
    ctx.translate(ACRO.x, sy); ctx.scale(1.3, 0.9);
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, 120);
    sg.addColorStop(0, `rgba(255,220,150,${0.14 * colA})`); sg.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = sg; ctx.fillRect(-120, -120, 240, 240);
    ctx.restore();
  }
  for (let k = 0; k < 7; k++) {
    const ch = ACRO_TEXT[k];
    const s = headState(k, t);
    const appear = smooth(F.scrollIn + 0.5 + k * 0.13, F.scrollIn + 1.0 + k * 0.13, t);
    // 过渡：前六字化为光点（另行绘制粒子），“爱”字移向终点
    let alpha = appear;
    if (k < 6) alpha *= 1 - smooth(T.start + k * 0.12, T.start + k * 0.12 + 0.35, t);
    else alpha *= 1 - smooth(T.start + 0.8, T.start + 1.5, t);
    if (alpha <= 0.01) continue;
    let x = s.x, y = s.y, size = s.size;
    // 俏皮的弹跳（动机音符）
    const amp = k === 6 ? 0.3 : 0.16;
    const b = bounceAt(t, F.motif[k], amp) + 0.5 * bounceAt(t, F.heads[k], 0.25);
    const rot = Math.sin((t - F.motif[k]) * 9) * 0.07 * Math.max(0, bounceAt(t, F.motif[k], 1));
    let scale = (size / ACRO.size) * (1 + b);
    y -= b * 60;
    if (k === 6 && t > T.start) {
      const m = easeInOut((t - T.start - 0.3) / 1.5);
      x = lerp(x, FINAL.ai[0], m); y = lerp(y, FINAL.ai[1], m);
      scale = lerp(scale, FINAL.size / ACRO.size, m);
    }
    const gIvory = glyph(ch, 'MaShan', ACRO.size, 'ivory');
    const gGold = glyph(ch, 'MaShan', ACRO.size, 'gold');
    const flash = Math.exp(-Math.max(0, t - F.heads[k]) * 4) * (t >= F.heads[k] ? 1 : 0);
    const glow = 10 + 30 * s.gold + 40 * flash + (t > F.flyEnd ? 14 * pulse(t) : 0);
    drawGlyph(gIvory, x, y, scale, alpha * (1 - s.gold) * 0.92, { glow: 8 });
    drawGlyph(gGold, x, y, scale, alpha * s.gold, { glow, rot, glowColor: k >= 5 && t > F.flyEnd ? 'rgba(255,180,200,0.85)' : GOLD.glow + '0.85)' });
    // 点亮时的光环
    const age = t - F.heads[k];
    if (age > 0 && age < 1.2) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,224,160,${(1 - age / 1.2) * 0.9})`;
      ctx.lineWidth = 2.5; ctx.shadowColor = 'rgba(255,214,150,0.9)'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(s.x, s.y, 30 + easeOut(age / 1.2) * 110, 0, 6.3); ctx.stroke();
      for (let j = 0; j < 6; j++) { const a2 = j * 1.047 + k; const rr = 50 + easeOut(age / 1.2) * 70; drawSparkle(s.x + Math.cos(a2) * rr, s.y + Math.sin(a2) * rr, 9 * (1 - age / 1.2), 1 - age / 1.2, a2); }
      ctx.restore();
    }
    // 动机音符时的星光（可爱感）
    const ma = t - F.motif[k];
    if (ma > 0 && ma < 1.0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const n = k === 6 ? 12 : 5;
      for (let j = 0; j < n; j++) {
        const a2 = hash1(k * 13 + j) * 6.28;
        const rr = 70 + easeOut(ma) * (k === 6 ? 170 : 90) * (0.6 + hash1(j + k) * 0.6);
        drawSparkle(x + Math.cos(a2) * rr, y + Math.sin(a2) * rr * 0.8, (k === 6 ? 14 : 9) * (1 - ma), 1 - ma, a2);
      }
      ctx.restore();
    }
  }
  // “可爱”的小心形
  const ha = t - F.motif[6];
  if (ha > 0 && ha < 2.4) {
    for (let j = 0; j < 9; j++) {
      const u = clamp((ha - j * 0.06) / 2.2);
      if (u <= 0) continue;
      const xx = ACRO.x + (hash1(j + 40) - 0.5) * 360 + Math.sin(u * 6 + j) * 20;
      const yy = ACRO.y(6) + 20 - u * (260 + hash1(j + 41) * 200);
      drawHeart(xx, yy, 0.9 + hash1(j + 42) * 0.9, Math.sin(Math.PI * u) * 0.9);
    }
  }
}

// ------------------------------------------------------------------ 过渡：六字化光汇入“爱”，爱之光环漫开，光点凝成“博”
const ACRO_PTS = [];
const BO_PTS = [];
let BO_SRC = null;
function prepParticles() {
  for (let k = 0; k < 6; k++) ACRO_PTS.push(samplePoints(LINES[k].chars[0], 'MaShan', ACRO.size, 5, 100 + k));
  const pts = samplePoints('博', 'ZhiMang', FINAL.size, 5, 777);
  const R = rng(4242);
  for (const p of pts) BO_PTS.push({ tx: FINAL.bo[0] + p[0], ty: FINAL.bo[1] + p[1], ripple: Math.floor(R() * 3), ang: R() * 6.283, dist: 300 + R() * 900, delay: R() * 0.9, swirl: (R() - 0.5) * 2, size: 1.2 + R() * 1.6 });
}
function aiCenter(t) {
  const s = headState(6, t);
  const m = easeInOut((t - T.start - 0.3) / 1.5);
  return [lerp(s.x, FINAL.ai[0], m), lerp(s.y, FINAL.ai[1], m)];
}
function drawTransition(t) {
  if (t < T.start || t > O.hit + 1.0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 1) 六字化光，旋入“爱”
  for (let k = 0; k < 6; k++) {
    const ts = T.start + k * 0.12;
    const pts = ACRO_PTS[k];
    const sx = ACRO.x, sy = ACRO.y(k);
    for (let i = 0; i < pts.length; i += 1) {
      const d = hash1(i * 0.37 + k) * 0.5;
      const u = clamp((t - ts - d) / 1.15);
      if (u <= 0 || u >= 1) continue;
      const [ax, ay] = aiCenter(ts + d + u * 1.15);
      const x0 = sx + pts[i][0], y0 = sy + pts[i][1];
      const e = easeInOut(u);
      const sw = Math.sin(Math.PI * u) * (80 + hash1(i + k * 7) * 140) * (hash1(i * 3.1) > 0.5 ? 1 : -1);
      const dx = ax - x0, dy = ay - y0, dl = Math.hypot(dx, dy) + 1e-3;
      const x = lerp(x0, ax, e) + (-dy / dl) * sw, y = lerp(y0, ay, e) + (dx / dl) * sw;
      const a = Math.sin(Math.PI * u) * 0.9;
      ctx.fillStyle = `rgba(255,226,170,${a})`;
      ctx.fillRect(x - 1.3, y - 1.3, 2.6, 2.6);
    }
  }
  // 2) 爱之光环
  const [cx, cy] = FINAL.ai;
  T.ripples.forEach((tr, k) => {
    const age = t - tr;
    if (age < 0 || age > 2.6) return;
    const R = 60 + easeOut(age / 2.6) * 1700;
    const a = (1 - age / 2.6);
    ctx.strokeStyle = `rgba(255,214,160,${a * 0.85})`;
    ctx.lineWidth = 3 + 6 * a; ctx.shadowColor = 'rgba(255,200,150,0.9)'; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.3); ctx.stroke();
    ctx.shadowBlur = 0;
  });
  // 3) 光点漫向四方，再凝成“博”
  const conv0 = T.boStart, conv1 = T.boEnd;
  for (const p of BO_PTS) {
    const tb = T.ripples[p.ripple];
    if (t < tb) continue;
    const out = easeOut((t - tb) / 1.8);
    const ox = cx + Math.cos(p.ang) * p.dist * out + Math.sin(t * 1.3 + p.ang * 5) * 20 * out;
    const oy = cy + Math.sin(p.ang) * p.dist * out * 1.25 + Math.cos(t * 1.1 + p.ang * 3) * 20 * out;
    const cs = conv0 + p.delay * 0.8;
    const u = easeInOut((t - cs) / (conv1 - cs - 0.05));
    let x = ox, y = oy;
    if (u > 0) {
      const sw = Math.sin(Math.PI * u) * 120 * p.swirl;
      const dx = p.tx - ox, dy = p.ty - oy, dl = Math.hypot(dx, dy) + 1e-3;
      x = lerp(ox, p.tx, u) + (-dy / dl) * sw; y = lerp(oy, p.ty, u) + (dx / dl) * sw;
    }
    const born = smooth(tb, tb + 0.25, t);
    const settle = smooth(conv1 - 0.1, conv1 + 0.6, t);
    const a = born * (0.85 - 0.3 * (1 - u) * (u > 0 ? 0 : 1)) * (1 - settle);
    if (a <= 0.01) continue;
    const r = p.size * (1 + 0.6 * (1 - u));
    ctx.fillStyle = `rgba(255,230,180,${a})`;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 终章：博爱
function drawBoAi(t) {
  if (t < T.start + 0.8) return;
  const fadeOut = 1 - smooth(O.fadeStart + 0.6, O.end, t);
  const aiIn = smooth(T.start + 0.8, T.start + 1.5, t);
  const boIn = smooth(T.boEnd - 0.45, T.boEnd + 0.15, t);
  const flash = t >= O.hit ? Math.exp(-(t - O.hit) * 2.5) : 0;
  const pr = pulse(t);
  // 背后的光芒
  const rayA = smooth(O.hit - 0.4, O.hit + 0.6, t) * fadeOut;
  if (rayA > 0) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const cx = 540, cy = 860;
    const g = ctx.createRadialGradient(cx, cy, 30, cx, cy, 760);
    g.addColorStop(0, `rgba(255,214,150,${(0.20 + 0.18 * flash + 0.06 * pr) * rayA})`); g.addColorStop(0.5, `rgba(240,190,130,${0.06 * rayA})`); g.addColorStop(1, 'rgba(240,190,130,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.translate(cx, cy); ctx.rotate(t * 0.04);
    for (let k = 0; k < 16; k++) {
      ctx.rotate(Math.PI * 2 / 16);
      const len = 820 + 240 * hash1(k);
      const w = 0.06 + 0.05 * hash1(k + 1);
      const gg = ctx.createLinearGradient(0, 0, len, 0);
      gg.addColorStop(0, `rgba(255,206,140,${0.055 * rayA})`); gg.addColorStop(1, 'rgba(255,226,170,0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, -len * w); ctx.lineTo(len, len * w); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // 冲击光环
    const age = t - O.hit;
    if (age > 0 && age < 2.2) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,236,200,${(1 - age / 2.2) * 0.9})`; ctx.lineWidth = 4 + 10 * (1 - age / 2.2);
      ctx.shadowColor = 'rgba(255,214,150,1)'; ctx.shadowBlur = 30;
      ctx.beginPath(); ctx.arc(540, 860, 80 + easeOut(age / 2.2) * 1300, 0, 6.3); ctx.stroke();
      ctx.restore();
    }
  }
  softBacking(540, 860, 360, 560, smooth(T.start + 0.5, T.start + 2.0, t) * fadeOut * 0.9);
  const glow = 26 + 40 * flash + 12 * pr;
  const breathe = 1 + 0.012 * Math.sin(t * 1.6);
  // 爱（行书）
  const gAi = glyph('爱', 'ZhiMang', FINAL.size, 'gold');
  drawGlyph(gAi, FINAL.ai[0], FINAL.ai[1], breathe, aiIn * fadeOut, { glow });
  // 博
  if (boIn > 0) {
    const gBo = glyph('博', 'ZhiMang', FINAL.size, 'gold');
    drawGlyph(gBo, FINAL.bo[0], FINAL.bo[1], breathe * (1 + 0.04 * (1 - boIn)), boIn * fadeOut, { glow, blur: (1 - boIn) * 6 });
  }
  // 印章「仁心」
  const sa = t - O.seal;
  if (sa > 0) {
    const k = easeOutBack(sa / 0.45, 1.4);
    const sc = lerp(1.6, 1, clamp(k, 0, 1.2));
    const a = smooth(0, 0.18, sa) * fadeOut;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(788, 1318); ctx.rotate(-0.05); ctx.scale(sc, sc);
    ctx.fillStyle = VERM;
    ctx.shadowColor = 'rgba(184,67,58,0.6)'; ctx.shadowBlur = 10;
    const s = 56;
    ctx.beginPath(); ctx.moveTo(-s, -s * 1.18); ctx.lineTo(s, -s * 1.2); ctx.lineTo(s * 1.02, s * 1.18); ctx.lineTo(-s * 0.98, s * 1.2); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#F6EBDD';
    ctx.font = '50px MaShan'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('仁', 0, -s * 0.52); ctx.fillText('心', 0, s * 0.55);
    // 斑驳
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 40; i++) { ctx.beginPath(); ctx.arc((hash1(i) - 0.5) * s * 2, (hash1(i + 7) - 0.5) * s * 2.4, 0.8 + hash1(i + 3) * 2.2, 0, 6.3); ctx.fill(); }
    ctx.restore();
  }
  // 题字
  const c1 = smooth(O.caption, O.caption + 1.0, t) * fadeOut;
  const c2 = smooth(O.caption2, O.caption2 + 1.0, t) * fadeOut;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (c1 > 0) {
    ctx.globalAlpha = c1;
    ctx.font = '46px XiaoWei';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.fillStyle = LOY[10]; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 10;
    ctx.fillText(TL.captionText, 540, 1452 - 16 * (1 - c1));
  }
  if (c2 > 0) {
    ctx.globalAlpha = c2;
    ctx.font = '36px XiaoWei';
    ctx.fillStyle = LOY[30];
    ctx.fillText(TL.caption2Text, 540, 1516 - 16 * (1 - c2));
  }
  ctx.restore();
}

// ------------------------------------------------------------------ 主渲染
function renderFrame(t) {
  const dawn = dawnAt(t);
  const L = TL.lines.map((l) => l.start);
  const smoke = smooth(L[2] - 0.6, L[2] + 0.9, t) * (1 - smooth(L[2] + 3.0, L[2] + 5.6, t));
  const cleanse = smooth(L[2] + 2.0, L[2] + 3.6, t);
  const bloomHill = smooth(L[1] + 1.2, L[1] + 4.0, t);
  const ripplesGlow = T.ripples.reduce((s, tr) => s + (t > tr ? Math.exp(-(t - tr) * 1.6) * 0.35 : 0), 0) + (t > O.hit ? Math.exp(-(t - O.hit) * 1.5) * 0.45 : 0);
  // 结尾段整体压暗，让金字站出来
  const bright = smooth(0, 2.4, t) * (1 - 0.42 * smooth(F.scrollIn - 0.5, F.scrollIn + 1.0, t));
  const moonA = 1 - smooth(L[6], L[6] + 3.0, t);
  const sunY = lerp(1380, 900, easeOut((t - L[6]) / 6.5)) + 420 * easeInOut((t - F.scrollIn) / 3.0);
  const sunA = smooth(L[6], L[6] + 2.0, t) * (1 - 0.9 * smooth(F.scrollIn - 0.4, F.scrollIn + 1.2, t));
  const U = {
    uT: t, uCam: camAt(t), uYOff: yOffAt(t), uDawn: dawn, uSmoke: smoke, uCleanse: cleanse, uBloomHill: bloomHill,
    uBright: bright, uGlow: ripplesGlow, uMist: 1.0,
    uMoon: [300, 420 + 30 * smooth(40, 46, t), moonA], uSun: [430, sunY, sunA],
  };
  const bgc = BG.draw(U);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.drawImage(bgc, 0, 0, W, H);

  // 背景层元素
  drawDust(t, 0.6 + 0.4 * smooth(L[6], L[6] + 3, t));
  drawLights(t);
  drawPetals(t, smooth(7.5, 10, t) * (1 - 0.7 * env(t, L[2] - 0.5, L[2] + 0.5, L[2] + 4, L[2] + 5.5)), false);
  const branchA = smooth(5.6, 6.2, t) * (1 - smooth(L[2] + 0.1, L[2] + 1.4, t));
  drawBranch(t, branchA);
  drawGourd(t, branchA);
  drawGourdMotes(t, branchA);
  drawMiaoShou(t);
  drawPavilion(t);
  drawCranes(t);
  drawRings(t);
  drawRisingLights(t);
  // 文字
  drawTitle(t);
  for (let i = 0; i < 7; i++) drawLine(t, i);
  drawScroll(t);
  drawAcrostic(t);
  drawTransition(t);
  drawBoAi(t);
  drawPetals(t, smooth(8, 10, t) * (0.7 + 0.6 * env(t, F.flyEnd, F.flyEnd + 1, T.start, T.start + 1)) * (1 - smooth(O.fadeStart, O.end, t)), true);

  const fadeBlack = smooth(O.fadeStart + 0.3, O.end - 0.05, t);
  POST.run(comp, { t, thr: 0.70, bloom: 0.72 + 0.2 * ripplesGlow, grain: Number(Q.get('grain') || 0.028), fadeBlack });
}

prepParticles();
window.renderFrame = (t) => { renderFrame(t); return true; };
window.TIMELINE = TL;
window.READY = true;
document.getElementById('status').textContent = '';
if (Q.has('t')) renderFrame(Number(Q.get('t')));
if (Q.has('play')) {
  const t0 = performance.now() - Number(Q.get('play')) * 1000;
  const loop = () => { renderFrame(((performance.now() - t0) / 1000) % TL.duration); requestAnimationFrame(loop); };
  loop();
}
