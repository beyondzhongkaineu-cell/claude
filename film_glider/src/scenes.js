// 《滑翔机 GLIDER》分镜与模拟时间表（浏览器渲染与配乐导出共用，保证声画一致）
// 120 BPM：1 拍 0.5 s；每秒 4 代 = 8 分音符一代，每秒 8 代 = 16 分音符一代
import { Grid, place, PATTERNS, rng } from './life.js';

export const DUR = 80;
export const BPM = 120;

// ---------------- 字幕（T 为秒）
export const CAPTIONS = [
  { t0: 0.6, t1: 3.7, text: '1970 年，数学家约翰·康威写下了四条规则。' },
  { t0: 4.3, t1: 6.9, text: '邻居少于两个——孤独，消失。' },
  { t0: 7.3, t1: 9.9, text: '多于三个——拥挤，也消失。' },
  { t0: 10.3, t1: 12.9, text: '两个或三个——刚刚好，活下去。' },
  { t0: 13.3, t1: 15.9, text: '空格恰好挨着三个——新的生命出现。' },
  { t0: 16.2, t1: 19.0, text: '然后，按下开始。' },
  { t0: 25.8, t1: 28.0, text: '大多数，停了下来，变成了石头；' },
  { t0: 28.1, t1: 30.0, text: '有的，在原地打转。' },
  { t0: 30.6, t1: 33.6, text: '只有一种图案，一直在走。' },
  { t0: 34.0, t1: 36.3, text: '它叫滑翔机。' },
  { t0: 36.7, t1: 42.2, text: '它的秘密是：每一步，都不是原来的样子。' },
  { t0: 42.7, t1: 45.8, text: '它也会撞上别的东西，然后消失。' },
  { t0: 48.4, t1: 51.6, text: '同一年，比尔·高斯珀找到了这个图案——' },
  { t0: 52.4, t1: 55.6, text: '它会不停地，送出新的滑翔机。' },
  { t0: 56.2, t1: 59.0, text: '一架，又一架。' },
  { t0: 64.4, t1: 67.2, text: '规则很简单，也不由你选。', big: true },
  { t0: 67.5, t1: 69.9, text: '留两三个真正的邻居，', big: true },
  { t0: 70.0, t1: 72.4, text: '一直在变，一直向前，', big: true },
  { t0: 72.5, t1: 75.6, text: '然后，把生命送出去。', big: true },
];
export const TITLE = { cn: '滑翔机', en: 'GLIDER', credit: '关于“人该以怎样的态度面对生活”，Claude 的第三个回答' };
export const LABELS = {
  block: '方块 BLOCK · 静止',
  blinker: '闪烁器 BLINKER · 周期 2',
  glider: '滑翔机 GLIDER · 周期 4',
  gun: '高斯珀滑翔机枪 · 周期 30',
};

// ---------------- 规则示意（不是模拟：只演示焦点格的命运）
export const RULES = [
  { t: 4.0, step: 5.5, focus: [0, 0], alive: true, nbs: [[1, 0]], fate: 'die', n: 1 },
  { t: 7.0, step: 8.5, focus: [0, 0], alive: true, nbs: [[1, 0], [-1, 0], [0, 1], [0, -1]], fate: 'die', n: 4 },
  { t: 10.0, step: 11.5, focus: [0, 0], alive: true, nbs: [[-1, -1], [1, 1]], fate: 'live', n: 2 },
  { t: 13.0, step: 14.5, focus: [0, 0], alive: false, nbs: [[-1, -1], [1, -1], [0, 1]], fate: 'born', n: 3 },
];

// ---------------- 模拟场景
export const SOUP = { W: 84, H: 84, S: 44, seed: 93, density: 0.37, settle: 305 };
export const GL = { ox: 23, oy: 39 }; // 滑翔机与蜂巢的放置偏移（已验证不扰动其他图案）
export const T_SOUP0 = 17.0, T_FF0 = 24.0, T_FF1 = 25.5, T_GL0 = 30.0, T_GUN0 = 48.5, T_FIN0 = 64.0, T_TITLE0 = 76.0;
export const RATE = { soup: 8, settled: 4, glider: 4, gun: 8, fin: 8, title: 4 };
export const FIN_PREROLL = 120;

export function makeSoup() {
  const { W, H, S, seed, density } = SOUP;
  const r = rng(seed);
  const g = new Grid(W, H);
  const x0 = (W - S) >> 1, y0 = (H - S) >> 1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - S / 2, dy = y - S / 2;
    if (dx * dx + dy * dy < (S / 2) ** 2 && r() < density) g.set(x0 + x, y0 + y);
  }
  return g;
}

function run(g, n) {
  const out = [g];
  for (let i = 0; i < n; i++) out.push(out[out.length - 1].step());
  return out;
}

export function buildAll() {
  // 混沌汤：0 → settle + 一段振荡
  const soup = run(makeSoup(), SOUP.settle + 80);
  // 滑翔机场景：从 T_GL0 时刻对应的汤代数（保持闪烁器相位）开始
  const gSoupAtGL = SOUP.settle + Math.round((T_GL0 - T_FF1) * RATE.settled);
  const base = soup[gSoupAtGL].clone();
  const glCells = place(base, PATTERNS.glider, 10 + GL.ox, 10 + GL.oy);
  place(base, PATTERNS.beehive, 20 + GL.ox, 27 + GL.oy);
  const glider = run(base, 90);
  // 只看滑翔机与蜂巢（与背景不同的格子）
  const bg = run(soup[gSoupAtGL].clone(), 90);
  // 高斯珀枪（单枪）
  const gunG = new Grid(110, 90);
  place(gunG, PATTERNS.gosper, 8, 10);
  const gun = run(gunG, Math.ceil((T_FIN0 - T_GUN0) * RATE.gun) + 4);
  // 终章：四把枪向外发射
  const fg = new Grid(170, 170);
  const C = 85;
  place(fg, PATTERNS.gosper, C + 4, C + 4);                                  // 右下
  place(fg, PATTERNS.gosper, C - 40, C + 4, { flipX: true });                // 左下
  place(fg, PATTERNS.gosper, C + 4, C - 13, { flipY: true });                // 右上
  place(fg, PATTERNS.gosper, C - 40, C - 13, { flipX: true, flipY: true });  // 左上
  const fin = run(fg, FIN_PREROLL + Math.ceil((T_TITLE0 - T_FIN0) * RATE.fin) + 4);
  // 片尾：单只滑翔机
  const tg = new Grid(40, 40);
  place(tg, PATTERNS.glider, 12, 12);
  const title = run(tg, 30);
  return { soup, glider, bg, gun, fin, title, gSoupAtGL, glCells };
}

// 时间 → 场景与（小数）代数
export function sceneAt(T) {
  if (T < 16.0) return { name: 'rules' };
  if (T < T_SOUP0) return { name: 'soup', gen: 0, spawn: (T - 16.0) / 1.0 };
  if (T < T_FF0) return { name: 'soup', gen: (T - T_SOUP0) * RATE.soup };
  if (T < T_FF1) {
    const g0 = (T_FF0 - T_SOUP0) * RATE.soup;
    const u = (T - T_FF0) / (T_FF1 - T_FF0);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    return { name: 'soup', gen: g0 + (SOUP.settle - g0) * e, ff: true };
  }
  if (T < T_GL0) return { name: 'soup', gen: SOUP.settle + (T - T_FF1) * RATE.settled };
  if (T < 48.0) return { name: 'glider', gen: (T - T_GL0) * RATE.glider };
  if (T < T_FIN0) return { name: 'gun', gen: Math.max(0, (T - T_GUN0) * RATE.gun) };
  if (T < T_TITLE0) return { name: 'fin', gen: FIN_PREROLL + (T - T_FIN0) * RATE.fin };
  return { name: 'title', gen: (T - T_TITLE0) * RATE.title };
}

// 每一代“跳变”发生的时刻（配乐卡点）：[{t, scene, gen}]
export function ticks() {
  const out = [];
  for (let k = 1; k <= 56; k++) out.push({ t: T_SOUP0 + k / RATE.soup, scene: 'soup', gen: k });
  for (let k = 1; k <= Math.floor((T_GL0 - T_FF1) * RATE.settled); k++) out.push({ t: T_FF1 + k / RATE.settled, scene: 'soup', gen: SOUP.settle + k });
  for (let k = 1; k <= Math.floor((48 - T_GL0) * RATE.glider) - 1; k++) out.push({ t: T_GL0 + k / RATE.glider, scene: 'glider', gen: k });
  for (let k = 1; k <= Math.floor((T_FIN0 - T_GUN0) * RATE.gun); k++) out.push({ t: T_GUN0 + k / RATE.gun, scene: 'gun', gen: k });
  for (let k = 1; k <= Math.floor((T_TITLE0 - T_FIN0) * RATE.fin) - 1; k++) out.push({ t: T_FIN0 + k / RATE.fin, scene: 'fin', gen: FIN_PREROLL + k });
  for (let k = 1; k <= Math.floor((DUR - T_TITLE0) * RATE.title) - 1; k++) out.push({ t: T_TITLE0 + k / RATE.title, scene: 'title', gen: k });
  return out.map((o) => ({ ...o, t: +o.t.toFixed(4) }));
}
