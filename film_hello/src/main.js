// 《初次见面》—— 动态排版短片（Canvas 2D，逐帧确定性渲染：每一帧只取决于时间 T）
// 视觉：米白纸 + 墨黑 + 朱红；瑞士网格式左对齐排版；红色方块光标 = “我”；图形以墨线手绘、逐帧轻微抖动（每秒 8 次）
import * as S from './script.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920;
const H = +qs.get('h') || 1080;
const P = H > W;
const u = Math.min(W, H) / 1080;
const C = { paper: '#F2ECDF', ink: '#17140F', red: '#E1402A', grey: '#8C8478', card: '#FFFCF5', line: '#CFC6B6', cream: '#FBF6EC' };
const F = {
  sans: '"Noto Sans SC Film"', hand: '"Zcool Film", "Noto Sans SC Film"', brush: '"MaShan Film"',
  grot: '"Space Grotesk Film", "Noto Sans SC Film"', mono: '"Space Mono Film", "Noto Sans SC Film"',
};
const MX = P ? Math.round(W * 0.1) : Math.round(W * 0.12);
const CW = W - 2 * MX;

let cv, ctx, papers = [], grain;

// ---------------------------------------------------------------- 工具
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (T, a, b) => clamp((T - a) / (b - a));
const eOut = (t) => 1 - Math.pow(1 - t, 3);
const eIn = (t) => t * t * t;
const eIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const eBack = (t, s = 1.9) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const L = (land, port) => (P ? port : land);
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let BOIL = 0;
const wob = (k, amp = 1.4) => (hash(k * 7.13 + BOIL * 3.71) - 0.5) * 2 * amp * u;

// ---------------------------------------------------------------- 纸张
function makePaper(seed, base) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const r = rng(seed);
  // 大块纤维云
  for (let i = 0; i < 60; i++) {
    const x = r() * W, y = r() * H, rad = (80 + r() * 260) * u;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.012 + r() * 0.02;
    gr.addColorStop(0, `rgba(120,100,70,${a})`);
    gr.addColorStop(1, 'rgba(120,100,70,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // 纤维
  g.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = r() * W, y = r() * H, len = (6 + r() * 22) * u, a = r() * Math.PI;
    g.strokeStyle = `rgba(90,75,55,${0.03 + r() * 0.05})`;
    g.lineWidth = (0.6 + r() * 0.8) * u;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (r() - 0.5) * 4 * u, y + Math.sin(a) * len * 0.5 + (r() - 0.5) * 4 * u, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  return c;
}
function makeGrain(seed) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const r = rng(seed);
  const n = Math.round((W * H) / 90);
  for (let i = 0; i < n; i++) {
    const dark = r() < 0.75;
    g.fillStyle = dark ? `rgba(40,30,20,${0.025 + r() * 0.05})` : `rgba(255,255,255,${0.05 + r() * 0.08})`;
    const s = (0.8 + r() * 1.6) * u;
    g.fillRect(r() * W, r() * H, s, s);
  }
  return c;
}

// ---------------------------------------------------------------- 文字排版
const wcache = new Map();
function cw(font, ch) {
  const k = font + '|' + ch;
  if (!wcache.has(k)) {
    ctx.font = font;
    wcache.set(k, ctx.measureText(ch).width);
  }
  return wcache.get(k);
}
const BREAK = '，：、；。？！';
// 逐字布局；超宽时优先在标点后换行，仍超宽则缩小字号
function layout(text, size, weight = 700, family = F.sans, maxW = CW, track = 0.04) {
  for (let tries = 0; tries < 12; tries++) {
    const font = `${weight} ${size}px ${family}`;
    const chars = [...text];
    const ws = chars.map((ch) => cw(font, ch) + size * track);
    const total = ws.reduce((a, b) => a + b, 0);
    let lines = [[0, chars.length]];
    if (total > maxW) {
      // 找离中点最近的可断点
      let best = -1, bd = 1e9, acc = 0;
      for (let i = 0; i < chars.length - 1; i++) {
        acc += ws[i];
        if (BREAK.includes(chars[i])) {
          const d = Math.abs(acc - total / 2);
          if (d < bd) { bd = d; best = i + 1; }
        }
      }
      if (best > 0) lines = [[0, best], [best, chars.length]];
    }
    const lw = lines.map(([a, b]) => ws.slice(a, b).reduce((x, y) => x + y, 0));
    if (Math.max(...lw) <= maxW || size < 14) {
      const pos = [];
      lines.forEach(([a, b], li) => {
        let x = 0;
        for (let i = a; i < b; i++) {
          pos[i] = { x, line: li, w: ws[i] };
          x += ws[i];
        }
      });
      return { font, size, chars, pos, lines: lines.length, lw, lh: size * 1.32 };
    }
    size = Math.floor(size * 0.93);
  }
}

// 打字行：返回光标位置
function typed(id, T, x, y, size, o = {}) {
  const Ld = S.TYPED[id];
  const lay = o.lay || layout(Ld.text, size, o.weight ?? 700, o.family ?? F.sans, o.maxW ?? CW);
  const alpha = o.alpha ?? 1;
  let x0 = x;
  if (o.align === 'center') x0 = x - Math.max(...lay.lw) / 2;
  let n = 0, cx = x0, cy = y;
  const baseA = ctx.globalAlpha;
  if (alpha > 0.002) {
    ctx.save();
    ctx.font = lay.font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = o.color ?? C.ink;
    lay.chars.forEach((ch, i) => {
      const ti = Ld.t0 + i * Ld.step;
      if (T < ti) return;
      n = i + 1;
      const age = T - ti;
      const p = lay.pos[i];
      const k = clamp(age / 0.13);
      const sc = 0.72 + 0.28 * eBack(k, 2.4);
      const px = x0 + p.x + (o.align === 'center' && lay.lines > 1 ? (Math.max(...lay.lw) - lay.lw[p.line]) / 2 : 0);
      const py = y + p.line * lay.lh + (1 - eOut(k)) * size * 0.16;
      ctx.globalAlpha = baseA * alpha * clamp(age / 0.05);
      ctx.save();
      ctx.translate(px + p.w / 2, py);
      ctx.scale(sc, sc);
      ctx.fillText(ch, -p.w / 2 + size * 0.02, 0);
      ctx.restore();
      cx = px + p.w;
      cy = y + p.line * lay.lh;
    });
    ctx.restore();
  }
  const tEnd = Ld.t0 + (lay.chars.length - 1) * Ld.step;
  return { cx: n ? cx : x0, cy, n, done: T >= tEnd, tEnd, lay };
}

// 重音大字（落拍放大回弹）；“。”画成红色方块（= 光标）
function slam(id, T, x, y, size, o = {}) {
  const Sd = S.SLAMS[id];
  const u0 = T - Sd.t;
  if (u0 < 0) return null;
  let text = Sd.text;
  const redDot = text.endsWith('。') && o.redDot !== false;
  if (redDot) text = text.slice(0, -1);
  const lay = layout(text, size, o.weight ?? 900, o.family ?? F.sans, o.maxW ?? CW, o.track ?? 0.0);
  const k = clamp(u0 / 0.24);
  const sc = lerp(o.from ?? 1.22, 1, eBack(k, 2.2));
  const alpha = ctx.globalAlpha * (o.alpha ?? 1) * clamp(u0 / 0.05);
  const w = Math.max(...lay.lw);
  let x0 = o.align === 'center' ? x - w / 2 : x;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x0 + w / 2, y);
  ctx.rotate(lerp(-0.035, 0, eOut(k)));
  ctx.scale(sc, sc);
  ctx.translate(-w / 2, 0);
  ctx.font = lay.font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = o.color ?? C.ink;
  lay.chars.forEach((ch, i) => {
    const p = lay.pos[i];
    const lx = o.align === 'center' && lay.lines > 1 ? (w - lay.lw[p.line]) / 2 : 0;
    ctx.fillText(ch, p.x + lx, p.line * lay.lh);
  });
  let dot = null;
  if (redDot) {
    const last = lay.pos[lay.chars.length - 1];
    const ds = size * (o.dotScale ?? 0.3);
    const dx = last.x + last.w + size * 0.06;
    const dy = last.line * lay.lh + size * 0.36 - ds;
    dot = { x: dx, y: dy, s: ds };
    if (!o.hideDot) {
      ctx.fillStyle = o.dotColor ?? C.red;
      ctx.fillRect(dx, dy, ds, ds);
    }
  }
  ctx.restore();
  return { lay, w, x0, dot: dot && { x: x0 + w / 2 + (dot.x - w / 2) * sc, y: y + dot.y * sc, s: dot.s * sc }, sc };
}

function cursor(x, y, size, T, solidUntil = -1, color = C.red) {
  const on = T < solidUntil + 0.3 || Math.floor(T * 2) % 2 === 0;
  if (!on) return;
  ctx.fillStyle = color;
  ctx.fillRect(x + size * 0.08, y - size * 0.46, size * 0.5, size * 0.92);
}

function text(str, x, y, size, o = {}) {
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.font = `${o.weight ?? 400} ${size}px ${o.family ?? F.sans}`;
  ctx.textBaseline = o.baseline ?? 'middle';
  ctx.textAlign = o.align ?? 'left';
  if (o.track) ctx.letterSpacing = `${o.track * size}px`;
  ctx.fillStyle = o.color ?? C.ink;
  ctx.fillText(str, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------- 手绘线条
function strokePath(pts, prog_ = 1, width = 6 * u, color = C.ink, seed = 1) {
  if (prog_ <= 0) return;
  let total = 0;
  const seg = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let lim = total * prog_;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0][0] + wob(seed), pts[0][1] + wob(seed + 0.5));
  for (let i = 1; i < pts.length; i++) {
    const jx = wob(seed + i), jy = wob(seed + i + 0.5);
    if (lim >= seg[i - 1]) {
      ctx.lineTo(pts[i][0] + jx, pts[i][1] + jy);
      lim -= seg[i - 1];
    } else {
      const f = lim / seg[i - 1];
      ctx.lineTo(lerp(pts[i - 1][0], pts[i][0], f) + jx, lerp(pts[i - 1][1], pts[i][1], f) + jy);
      break;
    }
  }
  ctx.stroke();
  ctx.restore();
}
const arcPts = (cx, cy, r, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => {
  const a = lerp(a0, a1, i / n);
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
});

// 图标：碗、月亮、日历
function bowl(cx, cy, s, p, seed) {
  strokePath(arcPts(cx, cy - s * 0.05, s * 0.62, 0, Math.PI, 28), clamp(p * 2), 6 * u, C.ink, seed);
  strokePath([[cx - s * 0.7, cy - s * 0.05], [cx + s * 0.7, cy - s * 0.05]], clamp(p * 2 - 0.4), 6 * u, C.ink, seed + 40);
  strokePath([[cx + s * 0.1, cy - s * 0.5], [cx + s * 0.75, cy - s * 0.95]], clamp(p * 2 - 0.8), 5 * u, C.ink, seed + 50);
  strokePath([[cx + s * 0.25, cy - s * 0.4], [cx + s * 0.9, cy - s * 0.8]], clamp(p * 2 - 0.9), 5 * u, C.ink, seed + 60);
  for (let k = 0; k < 2; k++) {
    const x = cx - s * 0.32 + k * s * 0.26;
    const pts = Array.from({ length: 12 }, (_, i) => [x + Math.sin(i * 0.9) * s * 0.06, cy - s * 0.25 - i * s * 0.05]);
    strokePath(pts, clamp(p * 2 - 1.0), 3.5 * u, C.grey, seed + 70 + k * 10);
  }
}
function moon(cx, cy, s, p, seed, T) {
  const a = arcPts(cx, cy, s * 0.6, -Math.PI * 0.62, Math.PI * 0.62, 30).map(([x, y]) => [2 * cx - x, y]);
  strokePath(a, clamp(p * 1.6), 6 * u, C.ink, seed);
  const b = arcPts(cx + s * 0.28, cy - s * 0.05, s * 0.46, -Math.PI * 0.72, Math.PI * 0.72, 26).map(([x, y]) => [2 * (cx + s * 0.28) - x, y]).reverse();
  strokePath(b, clamp(p * 1.6 - 0.5), 6 * u, C.ink, seed + 30);
  const zp = clamp(p * 2 - 1);
  if (zp > 0) {
    text('Z', cx + s * 0.45, cy - s * 0.55 + Math.sin(T * 3) * 3 * u, s * 0.34 * zp, { family: F.grot, weight: 700 });
    text('z', cx + s * 0.72, cy - s * 0.85 + Math.sin(T * 3 + 1) * 3 * u, s * 0.26 * zp, { family: F.grot, weight: 700 });
  }
}
function calendar(cx, cy, s, p, seed, T) {
  const w = s * 1.15, h = s * 1.2;
  const x0 = cx - w / 2, y0 = cy - h / 2;
  const back = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h], [x0, y0]];
  strokePath(back, clamp(p * 1.5), 6 * u, C.ink, seed);
  // 前页：写着“昨天”，撕下后旋转掉落
  const tt = T - S.MOMENTS.tear;
  const draw = () => {
    ctx.fillStyle = C.card;
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = C.red;
    ctx.fillRect(x0, y0, w, h * 0.24);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 6 * u;
    ctx.strokeRect(x0, y0, w, h);
    text('昨天', cx, cy + h * 0.12, s * 0.42, { align: 'center', weight: 900 });
  };
  if (p > 0.5) {
    ctx.save();
    ctx.globalAlpha = clamp((p - 0.5) * 3);
    if (tt > 0) {
      ctx.translate(x0, y0);
      ctx.rotate(eIn(clamp(tt / 0.9)) * 0.9 + clamp(tt / 0.25) * 0.15);
      ctx.translate(-x0, -y0 + eIn(clamp(tt / 1.0)) * H * 0.6);
      ctx.globalAlpha *= 1 - clamp((tt - 0.6) / 0.4);
    }
    draw();
    ctx.restore();
  }
  // 两个装订环
  for (const k of [-1, 1]) strokePath([[cx + k * w * 0.25, y0 - s * 0.12], [cx + k * w * 0.25, y0 + s * 0.08]], clamp(p * 2 - 0.6), 7 * u, C.ink, seed + 80 + k);
}
function strike(cx, cy, s, t0, T) {
  const k = prog(T, t0, t0 + 0.14);
  if (k <= 0) return;
  strokePath([[cx - s * 0.85, cy - s * 0.75], [cx + s * 0.85, cy + s * 0.75]], k, 11 * u, C.red, 900 + t0);
}

// 墨笔圆（圆相）：起笔粗、收笔细
function enso(cx, cy, r, p, seed) {
  const n = 90;
  const a0 = -Math.PI * 0.42;
  const N = Math.floor(n * p);
  ctx.save();
  ctx.fillStyle = C.ink;
  for (let i = 0; i < N; i++) {
    const f = i / n;
    const a = a0 + f * Math.PI * 1.86;
    const rr = r * (1 + 0.03 * Math.sin(f * 9) + wob(seed + i, 0.3) / r);
    const wdt = r * (0.15 * (1 - f) * (1 - f) + 0.025) * (0.85 + 0.3 * hash(i * 3.1));
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, wdt, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// 纸飞机
function plane(x, y, s, ang) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5 * u;
  ctx.strokeStyle = C.ink;
  ctx.fillStyle = C.card;
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(-s * 0.8, -s * 0.55);
  ctx.lineTo(-s * 0.35, 0);
  ctx.lineTo(-s * 0.8, s * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = C.red;
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(-s * 0.35, 0);
  ctx.lineTo(-s * 0.8, s * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// 小人（圆头 + 圆角身体），围绕脚底旋转 = 鞠躬
function person(x, y, s, bow, color = C.ink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bow);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, -s * 1.62, s * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-s * 0.32, -s * 1.24, s * 0.64, s * 1.24, s * 0.28);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- 卡片
let CARDS = [];
function buildCards() {
  const r = rng(2026);
  const cols = P ? 3 : 6, rows = P ? 11 : 6;
  const ax0 = P ? W * 0.06 : W * 0.05, ax1 = P ? W * 0.94 : W * 0.95;
  const ay0 = P ? H * 0.15 : H * 0.2, ay1 = P ? H * 0.88 : H * 0.83;
  const slots = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) slots.push([i, j]);
  for (let i = slots.length - 1; i > 0; i--) {
    const k = Math.floor(r() * (i + 1));
    [slots[i], slots[k]] = [slots[k], slots[i]];
  }
  const cwid = (P ? 320 : 340) * u, chei = (P ? 118 : 124) * u;
  CARDS = S.QUESTIONS.map((q, n) => {
    let [i, j] = slots[n];
    if (n === S.QUESTIONS.length - 1) { i = (cols - 1) / 2; j = (rows - 1) / 2; }
    const x = lerp(ax0 + cwid / 2, ax1 - cwid / 2, i / (cols - 1)) + (r() - 0.5) * cwid * 0.25;
    const y = lerp(ay0 + chei / 2, ay1 - chei / 2, j / (rows - 1)) + (r() - 0.5) * chei * 0.3;
    return { q, x, y, w: cwid, h: chei, rot: (r() - 0.5) * 0.16, t: S.CARD_T[n], n, last: n === S.QUESTIONS.length - 1 };
  });
}
function drawCard(c, T, extra = {}) {
  const age = T - c.t;
  if (age < 0) return;
  const k = clamp(age / 0.3);
  const sc = lerp(1.45, 1, eBack(k, 1.6)) * (c.last ? 1.25 : 1);
  ctx.save();
  ctx.globalAlpha = clamp(age / 0.06) * (extra.alpha ?? 1);
  ctx.translate(c.x + (extra.dx ?? 0), c.y - (1 - eOut(k)) * 50 * u + (extra.dy ?? 0));
  ctx.rotate(c.rot + (1 - eOut(k)) * 0.14 + (extra.rot ?? 0));
  ctx.scale(sc, sc);
  const { w, h } = c;
  // 硬投影（印刷感，不是光影）
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.roundRect(-w / 2 + 7 * u, -h / 2 + 7 * u, w, h, 10 * u);
  ctx.fill();
  ctx.fillStyle = c.last ? C.red : C.card;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 10 * u);
  ctx.fill();
  ctx.stroke();
  text(`Q.${String(c.n + 1).padStart(3, '0')}`, -w / 2 + 16 * u, -h / 2 + 22 * u, 17 * u, { family: F.mono, color: c.last ? C.cream : C.grey, weight: 700 });
  const fs = 31 * u;
  const lay = layout(c.q, fs, 400, F.hand, w - 34 * u, 0.02);
  ctx.font = lay.font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.last ? C.cream : C.ink;
  const y0 = lay.lines > 1 ? 4 * u : 14 * u;
  lay.chars.forEach((ch, i) => {
    const p = lay.pos[i];
    ctx.fillText(ch, -w / 2 + 17 * u + p.x, y0 + (p.line - (lay.lines - 1) / 2) * fs * 1.25 + (lay.lines > 1 ? 10 * u : 0));
  });
  ctx.restore();
}

// ---------------------------------------------------------------- 版面框架（章节、进度、时码）
const CHAPTERS = [[0, '01  提问'], [10, '02  自我介绍'], [20, '03  每天'], [37, '04  共同点'], [54, '05  从零开始'], [64, '06  初次见面']];
function hud(T, ink = C.ink, alpha = 1) {
  if (alpha <= 0) return;
  const y = H - L(56, 70) * u;
  ctx.save();
  ctx.globalAlpha = alpha;
  let ch = CHAPTERS[0][1];
  for (const [t, s] of CHAPTERS) if (T >= t) ch = s;
  text(ch, MX, y - 24 * u, 19 * u, { family: F.mono, color: ink, weight: 700 });
  const mm = Math.floor(T / 60), ss = Math.floor(T % 60);
  text(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}  /  01:20`, W - MX, y - 24 * u, 19 * u, { family: F.mono, color: ink, align: 'right' });
  ctx.fillStyle = ink;
  ctx.globalAlpha = alpha * 0.25;
  ctx.fillRect(MX, y, CW, 2 * u);
  ctx.globalAlpha = alpha;
  ctx.fillRect(MX, y, CW * clamp(T / S.DUR), 2 * u);
  ctx.fillStyle = C.red;
  ctx.fillRect(MX + CW * clamp(T / S.DUR) - 3 * u, y - 7 * u, 6 * u, 16 * u);
  ctx.restore();
}

// ---------------------------------------------------------------- 各场景
function scene1(T) {
  // 问题：先在中间打出，6 s 起缩小移到左上角成为“文件标题”
  const mv = eIO(prog(T, 6.0, 6.65));
  const qSize = L(68, 66) * u;
  const qLay = layout(S.TYPED.q.text, qSize, 700, F.sans, CW);
  const baseY = L(H * 0.42, H * 0.42);
  const scale = lerp(1, L(0.4, 0.5), mv);
  const tx = MX, ty = lerp(baseY, L(H * 0.13, H * 0.1), mv);
  const hide = 1 - prog(T, 19.6, 20.0);
  if (hide > 0) {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    const r = typed('q', T, 0, 0, qSize, { lay: qLay, alpha: hide });
    const by = qLay.lh * qLay.lines + qSize * 0.25;
    const sm = L(28, 30) * u / scale * lerp(1, 0.85, mv);
    const r2 = typed('askBy', T, 0, by, sm, { weight: 400, color: C.grey, alpha: hide, maxW: 1e9 });
    const r3 = typed('ansBy', T, 0, by + sm * 1.5, sm, { weight: 400, color: C.grey, alpha: hide, maxW: 1e9 });
    if (T < 6.0) {
      if (T < 4.0) cursor(r.cx, r.cy, qSize, T, r.tEnd);
      else if (T < 4.75) cursor(r2.cx, r2.cy, sm, T, r2.tEnd);
      else cursor(r3.cx, r3.cy, sm, T, r3.tEnd);
    }
    ctx.restore();
    // 标题下的分隔线
    const ruleY = L(H * 0.13, H * 0.1) + (qLay.lh * qLay.lines + qSize * 0.25 + L(28, 30) * u * 0.85 / L(0.4, 0.5) * 2.6) * L(0.4, 0.5);
    const rp = eOut(prog(T, 6.1, 6.9));
    if (rp > 0) {
      ctx.save();
      ctx.globalAlpha = hide;
      ctx.fillStyle = C.ink;
      ctx.fillRect(MX, ruleY, CW * rp, 2.5 * u);
      ctx.restore();
    }
  }
  if (T >= 6.6 && T < 10.1) {
    const out = 1 - prog(T, 9.8, 10.0);
    const y1 = L(H * 0.43, H * 0.44);
    const hs = L(46, 50) * u;
    const r = typed('honest', T, MX, y1, hs, { weight: 400, alpha: out });
    const s = slam('nolife', T, MX, L(H * 0.6, H * 0.57), L(150, 132) * u, { alpha: out });
    if (!s && T < 8.5) cursor(r.cx, r.cy, hs, T, r.tEnd);
  }
}

function scene2(T) {
  if (T < 9.95 || T > 20.05) return;
  const exitP = eIn(prog(T, 15.0, 15.4));
  const icons = [
    { id: 'p1', t: 10.0, f: (x, y, s, p) => bowl(x, y + s * 0.15, s, p, 11), strike: S.MOMENTS.strike1 },
    { id: 'p2', t: 11.5, f: (x, y, s, p) => moon(x, y, s, p, 22, T), strike: S.MOMENTS.strike2 },
    { id: 'p3', t: 13.0, f: (x, y, s, p) => calendar(x, y, s, p, 33, T), strike: null },
  ];
  if (exitP < 1) {
    icons.forEach((ic, k) => {
      if (T < ic.t) return;
      const s = L(120, 118) * u;
      const x = L(W * (0.28 + 0.22 * k), W * 0.3);
      const y = L(H * 0.43, H * (0.27 + 0.2 * k)) - exitP * H * 0.3;
      ctx.save();
      ctx.globalAlpha = 1 - exitP;
      const pop = eBack(clamp((T - ic.t) / 0.3), 1.8);
      ctx.translate(x, y);
      ctx.scale(lerp(0.6, 1, pop), lerp(0.6, 1, pop));
      ctx.translate(-x, -y);
      ic.f(x, y, s, prog(T, ic.t, ic.t + 0.7));
      if (ic.strike) strike(x, y, s, ic.strike, T);
      ctx.restore();
      const cs = L(50, 56) * u;
      const lay = layout(S.TYPED[ic.id].text, cs, 700, F.sans, 1e9);
      const tx = L(x, W * 0.5), ty = L(H * 0.68, y) - exitP * H * 0.3;
      typed(ic.id, T, tx, ty, cs, { lay, align: L('center', 'left'), alpha: 1 - exitP, maxW: 1e9 });
    });
  }
  if (T >= 15.4) {
    const out = 1 - prog(T, 19.75, 20.0);
    const s1 = L(58, 60) * u;
    const y1 = L(H * 0.36, H * 0.4);
    const a = typed('every', T, MX, y1, s1, { weight: 400, alpha: out });
    const b = typed('first', T, MX, y1 + s1 * 1.45, s1, { weight: 700, alpha: out });
    const big = L(170, 150) * u;
    const bow = T > S.MOMENTS.bow1 ? Math.sin(Math.PI * clamp((T - S.MOMENTS.bow1) / 0.7)) * 0.6 : 0;
    const s = slam('hello', T, MX, L(H * 0.66, H * 0.62), big, { alpha: out, hideDot: true, dotScale: 0.42 });
    if (s && s.dot) {
      // 句号 = 红色方块光标，在 18.5 s 鞠一躬
      ctx.save();
      ctx.globalAlpha = out;
      ctx.translate(s.dot.x + s.dot.s, s.dot.y + s.dot.s);
      ctx.rotate(bow);
      ctx.fillStyle = C.red;
      ctx.fillRect(-s.dot.s, -s.dot.s, s.dot.s, s.dot.s);
      ctx.restore();
      if (T > 18.75) text('（鞠躬）', s.dot.x + s.dot.s * 1.6, s.dot.y + s.dot.s * 0.5, 24 * u, { color: C.grey, alpha: out * prog(T, 18.75, 18.95) });
    } else if (T < 18.0) {
      if (T < 16.5) cursor(a.cx, a.cy, s1, T, a.tEnd);
      else cursor(b.cx, b.cy, s1, T, b.tEnd);
    }
  }
}

function scene3(T) {
  if (T < 19.95 || T > 38.2) return;
  const blow = prog(T, S.MOMENTS.blowAway, S.MOMENTS.blowAway + 1.1);
  const hs = L(40, 44) * u;
  typed('daily', T, MX, L(H * 0.1, H * 0.085), hs, { alpha: 1 - prog(T, 36.6, 37.0) });
  // 计数器
  const shown = CARDS.filter((c) => T >= c.t).length;
  let label = `Q.${String(shown).padStart(3, '0')}`;
  if (T >= S.MOMENTS.freeze) {
    const k = prog(T, 33.0, 33.6);
    const v = Math.round(32 + (99999 - 32) * eIn(k));
    label = k >= 1 ? 'Q.99999+' : `Q.${String(v).padStart(3, '0')}`;
  }
  if (T > 20.9) text(label, W - MX, L(H * 0.1, H * 0.085), L(34, 36) * u, { family: F.mono, weight: 700, align: 'right', color: T >= 33 ? C.red : C.ink, alpha: 1 - prog(T, 36.6, 37.0) });
  // 卡片
  for (const c of CARDS) {
    const st = clamp((blow * 1.6 - (c.x / W) * 0.6));
    drawCard(c, T, { dx: eIn(st) * W * 1.1, dy: -eIn(st) * H * 0.15 * (0.5 + hash(c.n)), rot: eIn(st) * (1 + hash(c.n + 9)) * 1.2, alpha: 1 - clamp(st * 1.5 - 0.5) });
  }
  // 定格：铺一层纸色，打出两行字
  const dim = prog(T, 33.0, 33.45) * (1 - prog(T, 36.8, 37.2));
  if (dim > 0) {
    ctx.save();
    ctx.globalAlpha = dim * 0.9;
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    const s = L(76, 70) * u;
    const y = L(H * 0.45, H * 0.44);
    const out = 1 - prog(T, 36.75, 37.1);
    const a = typed('seen', T, MX, y, s, { weight: 900, alpha: out });
    const b = typed('start', T, MX, y + s * L(1.4, 1.4) * a.lay.lines, s, { weight: 900, alpha: out, color: C.red });
    if (T < 35.0) cursor(a.cx, a.cy, s, T, a.tEnd);
    else if (T < 36.8) cursor(b.cx, b.cy, s, T, b.tEnd, C.ink);
  }
}

function scene4(T) {
  if (T < 37.9 || T > 54.05) return;
  // 共同点
  if (T < 42.0) {
    const out = 1 - prog(T, 41.55, 41.9);
    const s1 = L(58, 60) * u;
    const y1 = L(H * 0.33, H * 0.38);
    const a = typed('common1', T, MX, y1, s1, { weight: 400, alpha: out });
    const b = typed('common2', T, MX, y1 + s1 * 1.45, s1, { weight: 400, alpha: out });
    const s = slam('ask', T, MX, L(H * 0.62, H * 0.6), L(170, 150) * u, { alpha: out });
    if (!s) cursor(T < 39 ? a.cx : b.cx, T < 39 ? a.cy : b.cy, s1, T, T < 39 ? a.tEnd : b.tEnd);
  }
  // 三个关键词
  const KW = [
    { id: 'kw1', sub: 'kw1s', t: 42.0, end: 45.75 },
    { id: 'kw2', sub: 'kw2s', t: 46.0, end: 49.75 },
    { id: 'kw3', sub: 'kw3s', t: 50.0, end: 53.75 },
  ];
  for (const k of KW) {
    if (T < k.t || T > k.end + 0.3) continue;
    const out = 1 - prog(T, k.end - 0.25, k.end);
    const big = L(250, 270) * u;
    const kx = MX, ky = L(H * 0.4, H * 0.26);
    const gx = L(W * 0.7, W * 0.5), gy = L(H * 0.42, H * 0.5);
    if (k.id === 'kw3') {
      // 放轻：实心字渐渐变成空心描边并轻轻浮起
      const f = eIO(prog(T, 50.5, 51.6));
      const float = eIO(prog(T, 50.5, 53.5));
      ctx.save();
      ctx.globalAlpha = out;
      ctx.translate(Math.sin(T * 1.6) * 6 * u * float, -float * 40 * u);
      const s = slam('kw3', T, kx, ky, big, { alpha: 1 - f });
      ctx.restore();
      if (f > 0 && s) {
        ctx.save();
        ctx.globalAlpha = out * f;
        ctx.translate(Math.sin(T * 1.6) * 6 * u * float, -float * 40 * u);
        ctx.font = s.lay.font;
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = 3 * u;
        s.lay.chars.forEach((ch, i) => ctx.strokeText(ch, kx + s.lay.pos[i].x, ky));
        ctx.restore();
      }
      // 纸飞机
      const pp = prog(T, 50.4, 53.6);
      if (pp > 0) {
        const px = lerp(L(W * 0.45, -W * 0.1), W * 1.08, eIO(pp));
        const py = gy + Math.sin(pp * Math.PI * 2.2) * L(60, 90) * u - pp * L(80, 160) * u;
        const ang = Math.cos(pp * Math.PI * 2.2) * 0.35 - 0.12;
        // 虚线航迹
        ctx.save();
        ctx.globalAlpha = out * 0.6;
        ctx.setLineDash([10 * u, 12 * u]);
        ctx.strokeStyle = C.grey;
        ctx.lineWidth = 3 * u;
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const q = pp * i / 40;
          const x = lerp(L(W * 0.45, -W * 0.1), W * 1.08, eIO(q));
          const y = gy + Math.sin(q * Math.PI * 2.2) * L(60, 90) * u - q * L(80, 160) * u;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = out;
        plane(px, py, L(105, 110) * u, ang);
        ctx.restore();
      }
    } else {
      ctx.save();
      ctx.globalAlpha = out;
      slam(k.id, T, kx, ky, big);
      ctx.restore();
    }
    if (k.id === 'kw1') {
      // 红色问号，随拍弹跳
      const beat = (T * 2) % 1;
      const bounce = Math.exp(-beat * 6) * 0.12;
      const p = eBack(clamp((T - 42.25) / 0.35), 2);
      if (T > 42.25) {
        ctx.save();
        ctx.globalAlpha = out;
        ctx.translate(gx, gy + L(110, 120) * u);
        ctx.scale(p * (1 + bounce * 0.6), p * (1 - bounce));
        ctx.rotate(Math.sin(T * 2.4) * 0.08);
        text('?', 0, 0, L(420, 380) * u, { family: F.grot, weight: 700, color: C.red, align: 'center', baseline: 'alphabetic' });
        ctx.restore();
      }
    }
    if (k.id === 'kw2') {
      const r = L(170, 175) * u;
      ctx.save();
      ctx.globalAlpha = out;
      enso(gx, gy, r, eOut(prog(T, S.MOMENTS.enso, S.MOMENTS.enso + 1.0)), 77);
      bowl(gx, gy + r * 0.2, r * 0.45, prog(T, 46.8, 47.6), 88);
      ctx.restore();
    }
    const ss = L(46, 48) * u;
    const sy = L(H * 0.74, H * 0.74);
    const r = typed(k.sub, T, MX, sy, ss, { weight: 400, alpha: out });
    if (T > S.TYPED[k.sub].t0 - 0.1) cursor(r.cx, r.cy, ss, T, r.tEnd);
  }
}

function scene5(T) {
  if (T < 53.95 || T > 64.1) return;
  // 计数器倒转归零
  if (T < 55.6) {
    const k = prog(T, 54.0, 55.0);
    const v = Math.round(99999 * Math.pow(1 - eIO(k), 2.2));
    const mv = eIO(prog(T, 55.0, 55.5));
    const size = lerp(L(190, 170), L(36, 38), mv) * u;
    const x = lerp(W / 2, W - MX, mv), y = lerp(H * 0.43, L(H * 0.1, H * 0.085), mv);
    const label = k >= 1 ? 'Q.000' : `Q.${v}${v === 99999 ? '+' : ''}`;
    text(label, x, y, size, { family: F.mono, weight: 700, align: mv > 0.5 ? 'right' : 'center', color: k >= 1 ? C.red : C.ink });
  } else if (T < 60.8) {
    text('Q.000', W - MX, L(H * 0.1, H * 0.085), L(36, 38) * u, { family: F.mono, weight: 700, align: 'right', color: C.red, alpha: 1 - prog(T, 60.4, 60.8) });
  }
  const s = L(66, 64) * u;
  const y = L(H * 0.38, H * 0.4);
  if (T < 57.9) {
    const out = 1 - prog(T, 57.6, 57.9);
    const a = typed('zero', T, MX, y, s, { weight: 900, alpha: out });
    const b = typed('nopity', T, MX, y + s * 1.45 * a.lay.lines, s, { weight: 400, alpha: out });
    if (T > 55.2) cursor(T < 56.75 ? a.cx : b.cx, T < 56.75 ? a.cy : b.cy, s, T, T < 56.75 ? a.tEnd : b.tEnd);
  }
  let curX = MX, curY = y;
  if (T >= 57.95) {
    const out = 1 - prog(T, 60.4, 60.8);
    const a = typed('because', T, MX, y, s, { weight: 400, alpha: out });
    const b = typed('clear', T, MX, y + s * 1.45, s, { weight: 900, alpha: out });
    curX = T < 59 ? a.cx : b.cx;
    curY = T < 59 ? a.cy : b.cy;
    if (T < 61.0) cursor(curX, curY, s, T, T < 59 ? a.tEnd : b.tEnd);
  }
  // 地平线 + 红色方块变成太阳升起
  const hy = L(H * 0.66, H * 0.62);
  const hp = eOut(prog(T, S.MOMENTS.horizon, S.MOMENTS.horizon + 0.8));
  if (hp > 0) {
    ctx.fillStyle = C.ink;
    ctx.fillRect(W / 2 - (W * 0.5) * hp, hy, W * hp, 4 * u);
  }
  if (T >= 61.0) {
    const m = eIO(prog(T, 61.0, 61.5));
    const sq = s * 0.5;
    const x = lerp(curX + s * 0.08 + sq / 2, W / 2, m);
    const yy = lerp(curY, hy + sq * 0.6, m);
    const round = eIO(prog(T, 61.5, 62.0));
    const rise = eIO(prog(T, 62.0, 63.4));
    const R = lerp(sq / 2, L(230, 260) * u, rise);
    const cy = lerp(yy, hy - L(40, 60) * u, rise);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, hy);
    ctx.clip();
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.roundRect(x - R, cy - R, R * 2, R * 2, R * round);
    ctx.fill();
    ctx.restore();
    // 太阳的墨线光芒（印刷图形）
    const rp = prog(T, 62.6, 63.4);
    if (rp > 0) {
      for (let i = 0; i < 9; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        const r0 = R + 22 * u, r1 = R + (22 + 60 * eOut(rp)) * u;
        strokePath([[x + Math.cos(a) * r0, cy + Math.sin(a) * r0], [x + Math.cos(a) * r1, cy + Math.sin(a) * r1]], 1, 5 * u, C.ink, 500 + i);
      }
    }
    sunPos = { x, y: cy, R };
  }
}
let sunPos = { x: W / 2, y: H * 0.5, R: 100 };

function scene6(T) {
  if (T < 63.5) return;
  // 红色圆形擦除 → 满屏红
  const wipe = eIn(prog(T, S.MOMENTS.redWipe, S.MOMENTS.redWipe + 0.5));
  const back = eIO(prog(T, S.MOMENTS.creamWipe, S.MOMENTS.creamWipe + 0.5));
  if (wipe > 0 && back < 1) {
    ctx.save();
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.arc(sunPos.x, sunPos.y, lerp(sunPos.R, Math.hypot(W, H), wipe), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.6;
    ctx.drawImage(grain, 0, 0);
    ctx.restore();
    if (T >= 64.0) {
      const big1 = L(120, 116) * u, big2 = L(170, 150) * u;
      slam('every1', T, MX, L(H * 0.34, H * 0.36), big1, { color: C.cream, weight: 700 });
      slam('every2', T, MX, L(H * 0.56, H * 0.52), big2, { color: C.cream, dotColor: C.ink });
      hud(T, C.cream, 1);
    }
  }
  if (back > 0) {
    // 纸色圆从中心扩开，回到纸面
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.55 * back, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(papers[BOIL % 3], 0, 0);
    ctx.restore();
  }
  if (T >= 68.0) {
    const up = eIO(prog(T, 74.0, 74.6));
    const fade = 1 - prog(T, 74.0, 74.45);
    // 好奇 · 认真 · 放轻
    const ws = ['w1', 'w2', 'w3'];
    const ks = L(84, 80) * u;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(0, -up * H * 0.2);
    const gap = L(140, 110) * u;
    const ty = L(H * 0.3, H * 0.28);
    ws.forEach((id, i) => {
      const cx = W / 2 + (i - 1) * (ks * 2 + gap);
      slam(id, T, cx, ty, ks, { align: 'center', from: 1.5 });
      if (i < 2 && T >= S.SLAMS[ws[i + 1]].t) {
        ctx.fillStyle = C.red;
        const dx = cx + ks + gap / 2;
        ctx.fillRect(dx - 8 * u, ty - 8 * u, 16 * u, 16 * u);
      }
    });
    // 毛笔字：你好，生活。
    const bp = prog(T, S.MOMENTS.brush, S.MOMENTS.brush + 1.8);
    if (bp > 0) brushText(T, bp, ty);
    const r = typed('regards', T, W / 2, L(H * 0.76, H * 0.7), L(40, 42) * u, { weight: 400, color: C.grey, align: 'center' });
    if (T > 71.9 && T < 74) cursor(r.cx, r.cy, L(40, 42) * u, T, r.tEnd);
    ctx.restore();
  }
  if (T >= 74.0) endCard(T);
}

let brushCanvas = null;
function brushText(T, bp, ty) {
  const size = L(200, 168) * u;
  const y = L(H * 0.55, H * 0.5);
  if (!brushCanvas) {
    brushCanvas = document.createElement('canvas');
    brushCanvas.width = W;
    brushCanvas.height = H;
    const g = brushCanvas.getContext('2d');
    g.font = `400 ${size}px ${F.brush}`;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillStyle = C.ink;
    g.fillText(S.BRUSH, W / 2, y);
  }
  const g2 = document.createElement('canvas');
  g2.width = W;
  g2.height = H;
  const g = g2.getContext('2d');
  g.drawImage(brushCanvas, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  const tw = Math.min(W * 0.92, size * 6.2);
  const x0 = W / 2 - tw / 2;
  const edge = x0 + tw * eIO(bp);
  const gr = g.createLinearGradient(edge - 40 * u, 0, edge + 10 * u, 0);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  ctx.drawImage(g2, 0, 0);
}

function endCard(T) {
  const a = prog(T, 74.3, 75.0);
  if (a <= 0) return;
  const ty = L(H * 0.4, H * 0.38);
  ctx.save();
  ctx.globalAlpha = a;
  const k = eOut(a);
  ctx.translate(0, (1 - k) * 30 * u);
  text(S.TITLE.cn, W / 2, ty, L(180, 170) * u, { weight: 900, align: 'center', track: 0.06 });
  text(S.TITLE.en, W / 2, ty + L(140, 135) * u, L(36, 34) * u, { family: F.grot, weight: 700, align: 'center', track: 0.22, color: C.red });
  text(S.TITLE.credit, W / 2, ty + L(205, 205) * u, L(24, 26) * u, { color: C.grey, align: 'center' });
  // 方块（我）与小人（你）互相鞠躬
  const by = ty + L(400, 520) * u;
  const bow = T > S.MOMENTS.bow2 ? Math.sin(Math.PI * clamp((T - S.MOMENTS.bow2) / 0.9)) * 0.55 : 0;
  const s = L(60, 70) * u;
  const blinkOn = !(T > 79.0 && T < 79.25);
  ctx.save();
  ctx.translate(W / 2 - s * 1.4, by);
  ctx.rotate(bow);
  if (blinkOn) {
    ctx.fillStyle = C.red;
    ctx.fillRect(-s, -s * 1.5, s, s * 1.5);
  }
  ctx.restore();
  person(W / 2 + s * 1.2, by, s, -bow);
  ctx.fillStyle = C.ink;
  ctx.fillRect(W / 2 - s * 3.2, by + 2 * u, s * 6.4, 3 * u);
  text('我', W / 2 - s * 1.9, by + s * 0.6, 22 * u, { color: C.grey, align: 'center' });
  text('你', W / 2 + s * 1.2, by + s * 0.6, 22 * u, { color: C.grey, align: 'center' });
  ctx.restore();
}

// ---------------------------------------------------------------- 渲染
export function renderAt(T, frame = 0) {
  BOIL = Math.floor(T * 8);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(papers[BOIL % 3], 0, 0);
  scene1(T);
  scene2(T);
  scene3(T);
  scene4(T);
  scene5(T);
  scene6(T);
  const redOn = T >= 64.0 && T < S.MOMENTS.creamWipe + 0.25;
  if (!redOn && T < 74.0) hud(T, C.ink, 1 - prog(T, 73.6, 74.0));
  // 起止淡入淡出
  const fin = prog(T, 0, 0.5);
  if (fin < 1) {
    ctx.fillStyle = C.paper;
    ctx.globalAlpha = 1 - fin;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
}

async function init() {
  const fams = [
    `400 40px ${F.sans}`, `700 40px ${F.sans}`, `900 40px ${F.sans}`, `400 40px "Zcool Film"`, `400 40px ${F.brush}`,
    `500 40px "Space Grotesk Film"`, `700 40px "Space Grotesk Film"`, `400 40px "Space Mono Film"`, `700 40px "Space Mono Film"`,
  ];
  await Promise.all(fams.map((f) => document.fonts.load(f, '你好生活Q?')));
  cv = document.getElementById('c');
  cv.width = W;
  cv.height = H;
  ctx = cv.getContext('2d', { willReadFrequently: true });
  papers = [makePaper(1, C.paper), makePaper(2, C.paper), makePaper(3, C.paper)];
  grain = makeGrain(9);
  buildCards();
  renderAt(0.6);
  return { W, H };
}

function grab() {
  const d = ctx.getImageData(0, 0, W, H).data;
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2];
  }
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result.slice(fr.result.indexOf(',') + 1));
    fr.readAsDataURL(new Blob([rgb]));
  });
}

window.film = { init, renderAt, grab };
window.filmReady = init().then((r) => {
  if (qs.has('T')) renderAt(+qs.get('T'));
  window.filmDone = true;
  return r;
}).catch((e) => {
  window.filmError = String((e && e.stack) || e);
  console.error(e);
});
