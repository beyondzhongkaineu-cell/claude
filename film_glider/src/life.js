// 康威生命游戏（B3/S23）——有界棋盘（边界外视为死格），纯函数、可复现
export class Grid {
  constructor(w, h, cells) {
    this.w = w;
    this.h = h;
    this.c = cells || new Uint8Array(w * h);
  }
  get(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.c[y * this.w + x] : 0;
  }
  set(x, y, v = 1) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = v;
  }
  clone() {
    return new Grid(this.w, this.h, new Uint8Array(this.c));
  }
  pop() {
    let s = 0;
    for (let i = 0; i < this.c.length; i++) s += this.c[i];
    return s;
  }
  step() {
    const { w, h, c } = this;
    const o = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let nb = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            nb += c[yy * w + xx];
          }
        }
        const alive = c[y * w + x];
        o[y * w + x] = nb === 3 || (alive && nb === 2) ? 1 : 0;
      }
    }
    return new Grid(w, h, o);
  }
  cells() {
    const out = [];
    for (let i = 0; i < this.c.length; i++) if (this.c[i]) out.push([i % this.w, (i / this.w) | 0]);
    return out;
  }
  key() {
    return this.c.join('');
  }
}

// 以字符画放置图案：'O' 或 '*' 为活格；rot 为 0–3 次 90° 旋转，flip 为左右翻转
export function place(g, art, ox, oy, { rot = 0, flipX = false, flipY = false } = {}) {
  const rows = art.trim().split('\n').map((r) => r.trim());
  const pts = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'O' || ch === '*') pts.push([x, y]); }));
  const W = Math.max(...rows.map((r) => r.length)), H = rows.length;
  const out = [];
  for (let [x, y] of pts) {
    if (flipX) x = W - 1 - x;
    if (flipY) y = H - 1 - y;
    for (let k = 0; k < rot; k++) [x, y] = [H - 1 - y, x];
    out.push([ox + x, oy + y]);
  }
  for (const [x, y] of out) g.set(x, y);
  return out;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PATTERNS = {
  // 滑翔机：向右下（+x,+y）移动
  glider: `
.O.
..O
OOO`,
  block: `
OO
OO`,
  blinker: `OOO`,
  beehive: `
.OO.
O..O
.OO.`,
  // 高斯珀滑翔机枪（周期 30）
  gosper: `
........................O...........
......................O.O...........
............OO......OO............OO
...........O...O....OO............OO
OO........O.....O...OO..............
OO........O...O.OO....O.O...........
..........O.....O.......O...........
...........O...O....................
............OO......................`,
};
