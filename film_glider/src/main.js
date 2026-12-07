// 《滑翔机 GLIDER》—— 三维“桌面模型”式的生命游戏短片（three.js，逐帧确定性渲染）
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import * as S from './scenes.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920;
const H = +qs.get('h') || 1080;
const P = H > W;
const u = Math.min(W, H) / 1080;
const FONT = { kai: '"WenKai Film"', mono: '"Plex Mono Film"' };
const COL = {
  skyTop: '#D9D3EA', skyBot: '#F1ECF2', ground: '#E7E2EE', table: '#F6F4F8', grid: '#D6CFE2',
  clay: new THREE.Color('#F7F4EE'), coral: new THREE.Color('#FF8A73'), peach: new THREE.Color('#FFC4A3'),
  stone: new THREE.Color('#A9A4BC'), mint: new THREE.Color('#79D6B8'), sun: new THREE.Color('#FFC21A'),
  orange: new THREE.Color('#FF7A45'), lilac: new THREE.Color('#C9C1E2'), ink: '#2E2A38',
};

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (T, a, b) => clamp((T - a) / (b - a));
const sm = (t) => t * t * (3 - 2 * t);
const eOut = (t) => 1 - Math.pow(1 - t, 3);
const eIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const eBack = (t, s = 2.2) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);

let R, scene, camera, cells, table, gridTex, sunL, glCanvas, out, octx, DATA, AGES, OSC, MAX = 16000;
let tableDims = [0, 0];

// ---------------------------------------------------------------- 数据
function ageSeq(seq) {
  const n = seq[0].c.length;
  const ages = [];
  let prev = new Int16Array(n).fill(-1);
  for (const g of seq) {
    const a = new Int16Array(n);
    for (let i = 0; i < n; i++) a[i] = g.c[i] ? (prev[i] >= 0 ? Math.min(prev[i] + 1, 999) : 0) : -1;
    ages.push(a);
    prev = a;
  }
  return ages;
}

function findPatterns(g) {
  // 在稳定后的汤里找方块与闪烁器（用于标注）
  const blocks = [], blinkers = [];
  const g1 = g.step();
  for (let y = 1; y < g.h - 2; y++) for (let x = 1; x < g.w - 2; x++) {
    if (g.get(x, y) && g.get(x + 1, y) && g.get(x, y + 1) && g.get(x + 1, y + 1)) {
      let ring = 0;
      for (let yy = y - 1; yy <= y + 2; yy++) for (let xx = x - 1; xx <= x + 2; xx++) if ((xx < x || xx > x + 1 || yy < y || yy > y + 1) && g.get(xx, yy)) ring++;
      if (!ring) blocks.push([x + 0.5, y + 0.5]);
    }
    if (g.get(x, y) && g.get(x + 1, y) && g.get(x - 1, y) && !g1.get(x - 1, y) && g1.get(x, y - 1) && g1.get(x, y + 1)) blinkers.push([x, y]);
    if (g.get(x, y) && g.get(x, y + 1) && g.get(x, y - 1) && !g1.get(x, y - 1) && g1.get(x - 1, y) && g1.get(x + 1, y)) blinkers.push([x, y]);
  }
  const osc = new Uint8Array(g.c.length);
  for (let i = 0; i < g.c.length; i++) if (g.c[i] !== g1.c[i]) {
    const x = i % g.w, y = (i / g.w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < g.w && yy < g.h) osc[yy * g.w + xx] = 1;
    }
  }
  return { blocks, blinkers, osc };
}

// ---------------------------------------------------------------- 场景搭建
function gradientTex() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, COL.skyTop);
  gr.addColorStop(1, COL.skyBot);
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = COL.table;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = COL.grid;
  g.fillRect(0, 0, 64, 2);
  g.fillRect(0, 0, 2, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function setTable(w, h) {
  if (tableDims[0] === w && tableDims[1] === h) return;
  tableDims = [w, h];
  table.scale.set(w + 1.2, 1, h + 1.2);
  gridTex.repeat.set(w + 1.2, h + 1.2);
  gridTex.offset.set(0.4, 0.4);
}

// ---------------------------------------------------------------- 实例写入
let NI = 0;
const IA = { m: null, c: null };
function addCell(x, y, w, h, sx, sy, sz, color, lift = 0) {
  if (NI >= MAX || sx <= 0.001 || sy <= 0.001) return;
  const m = IA.m, k = NI * 16;
  const wx = x - w / 2 + 0.5, wz = y - h / 2 + 0.5;
  const hy = 0.6 * sy;
  m[k] = sx; m[k + 1] = 0; m[k + 2] = 0; m[k + 3] = 0;
  m[k + 4] = 0; m[k + 5] = sy; m[k + 6] = 0; m[k + 7] = 0;
  m[k + 8] = 0; m[k + 9] = 0; m[k + 10] = sz; m[k + 11] = 0;
  m[k + 12] = wx; m[k + 13] = hy / 2 + 0.15 + lift; m[k + 14] = wz; m[k + 15] = 1;
  IA.c[NI * 3] = color.r; IA.c[NI * 3 + 1] = color.g; IA.c[NI * 3 + 2] = color.b;
  NI++;
}
const tmpC = new THREE.Color();
function mix(a, b, t) {
  return tmpC.copy(a).lerp(b, clamp(t)).clone();
}

// 两代之间的过渡：新生长出（回弹），死亡缩回；p 为本代过渡进度
function drawTransition(prev, cur, ages, w, h, p, colorFn, lift = 0, scale = 1, mask = null) {
  const kb = eBack(clamp(p / 0.55), 2.0);
  const kd = 1 - eOut(clamp(p / 0.45));
  const n = cur.c.length;
  for (let i = 0; i < n; i++) {
    const a = prev ? prev.c[i] : 0, b = cur.c[i];
    if (!a && !b) continue;
    if (mask && !mask(i)) continue;
    const x = i % w, y = (i / w) | 0;
    let s = 1, sy = 1;
    if (b && !a) { s = Math.max(0.001, kb); sy = s; }
    else if (a && !b) { s = kd; sy = kd; }
    const col = colorFn(i, b ? (ages ? ages[i] : 9) : -1, b && !a, a && !b);
    addCell(x, y, w, h, 0.86 * s * scale, sy * scale, 0.86 * s * scale, col, lift);
  }
}

// ---------------------------------------------------------------- 镜头
const look = new THREE.Vector3();
function setCam(target, radius, elev, azim, fov) {
  camera.fov = fov;
  camera.aspect = W / H;
  const e = (elev * Math.PI) / 180, a = (azim * Math.PI) / 180;
  camera.position.set(target.x + radius * Math.cos(e) * Math.sin(a), target.y + radius * Math.sin(e), target.z + radius * Math.cos(e) * Math.cos(a));
  look.copy(target);
  camera.lookAt(look);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // 阴影相机跟随
  const span = clamp(radius * 0.9, 12, 140);
  const sc = sunL.shadow.camera;
  sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
  sc.near = 1; sc.far = span * 6;
  sc.updateProjectionMatrix();
  sunL.position.set(target.x - span * 0.9, span * 2.2, target.z - span * 0.4);
  sunL.target.position.copy(target);
  sunL.target.updateMatrixWorld();
}
const FOV = P ? 50 : 30;
const RF = P ? 1.25 : 1; // 竖屏把镜头拉远一点
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const cellW = (x, y, w, h) => v3(x - w / 2 + 0.5, 0.45, y - h / 2 + 0.5);

// ---------------------------------------------------------------- 各场景
function rulesScene(T) {
  setTable(7, 7);
  const idx = Math.min(3, Math.floor(clamp((T - 4) / 3, 0, 3.999)));
  const r = S.RULES[idx];
  const w = 7, h = 7, cx = 3, cy = 3;
  const inA = clamp((T - (T < 4 ? 1.2 : r.t)) / 0.35);
  const outA = idx < 3 ? 1 - clamp((T - (r.t + 2.75)) / 0.25) : 1 - clamp((T - 15.75) / 0.25);
  const k = T < 4 ? 0 : 1;
  if (T < 4) {
    // 开场：一个方块落在桌面上
    const d = eBack(clamp((T - 1.2) / 0.5), 1.6);
    if (T > 1.2) addCell(cx, cy, w, h, 0.86 * d, d, 0.86 * d, COL.clay, (1 - eOut(clamp((T - 1.2) / 0.4))) * 3);
    return { label: null };
  }
  const pop = eBack(inA, 1.8) * outA;
  const stepP = clamp((T - r.step) / 0.4);
  for (const [dx, dy] of r.nbs) addCell(cx + dx, cy + dy, w, h, 0.86 * pop, pop, 0.86 * pop, mix(COL.clay, COL.lilac, clamp((T - r.t - 0.6) / 0.3)));
  let fs = 1, fc = COL.clay, lift = 0;
  if (r.fate === 'die') { fs = 1 - eOut(stepP); fc = mix(COL.clay, COL.coral, stepP * 3); }
  if (r.fate === 'live') { fs = 1 + 0.12 * Math.sin(Math.PI * clamp(stepP * 1.4)); fc = mix(COL.clay, COL.mint, stepP * 2); lift = 0.25 * Math.sin(Math.PI * clamp(stepP * 1.4)); }
  if (r.fate === 'born') { fs = eBack(stepP, 2.4); fc = COL.sun; }
  if (r.alive || stepP > 0) addCell(cx, cy, w, h, 0.86 * fs * pop, fs * pop, 0.86 * fs * pop, fc, lift);
  // 空格提示框（规则 4）
  return { focus: cellW(cx, cy, w, h), n: r.n, show: clamp((T - r.t - 0.6) / 0.3) * outA, idx };
}

function soupScene(T, sc) {
  setTable(S.SOUP.W, S.SOUP.H);
  const w = S.SOUP.W, h = S.SOUP.H;
  const g = sc.gen;
  const k = Math.min(DATA.soup.length - 1, Math.floor(g));
  const p = g - k;
  const cur = DATA.soup[k], prev = k > 0 ? DATA.soup[k - 1] : null;
  const settled = g >= S.SOUP.settle - 0.01;
  const colorFn = (i, age, born, dying) => {
    if (settled && OSC.osc[i]) return COL.mint;
    if (dying) return COL.coral;
    if (age < 0) return COL.clay;
    if (age === 0) return COL.coral;
    if (age < 4) return mix(COL.peach, COL.clay, age / 4);
    return mix(COL.clay, COL.stone, (age - 4) / 40);
  };
  if (sc.spawn !== undefined) {
    // 汤从中心向外弹出
    const n = cur.c.length;
    for (let i = 0; i < n; i++) {
      if (!cur.c[i]) continue;
      const x = i % w, y = (i / w) | 0;
      const d = Math.hypot(x - w / 2, y - h / 2) / 22;
      const s = eBack(clamp((sc.spawn - d * 0.55) / 0.35), 1.8);
      addCell(x, y, w, h, 0.86 * s, s, 0.86 * s, COL.coral);
    }
  } else {
    drawTransition(sc.ff ? null : prev, cur, AGES.soup[k], w, h, sc.ff ? 1 : p, colorFn);
  }
  return { gen: Math.floor(g), pop: cur.pop() };
}

function gliderScene(T, sc) {
  setTable(S.SOUP.W, S.SOUP.H);
  const w = S.SOUP.W, h = S.SOUP.H;
  const k = Math.min(DATA.glider.length - 1, Math.floor(sc.gen));
  const p = sc.gen - k;
  const cur = DATA.glider[k], prev = k > 0 ? DATA.glider[k - 1] : null;
  const bg = DATA.bg[k];
  const { contact } = DATA.glEvents;
  const hive = DATA.hive;
  const inject = eBack(clamp((T - S.T_GL0) / 0.4), 1.8);
  const colorFn = (i, age, born, dying) => {
    const diff = cur.c[i] !== bg.c[i] || (prev && prev.c[i] !== DATA.bg[k - 1].c[i]);
    if (!diff) return OSC.osc[i] ? COL.mint : mix(COL.clay, COL.stone, 0.75);
    if (k >= contact) return dying ? COL.coral : mix(COL.coral, COL.peach, (k - contact) / 12);
    if (hive.has(i)) return mix(COL.clay, COL.stone, 0.75);
    return COL.sun;
  };
  drawTransition(k === 0 ? null : prev, cur, null, w, h, k === 0 ? inject : p, colorFn);
  // 时空轨迹：过去的滑翔机一层层升起
  const J = Math.floor(clamp((T - 36.2) / 4.5) * 30 * (1 - eIO(prog(T, 42.45, 43.2))));
  for (let j = 1; j <= J && k - j >= 0; j++) {
    const g2 = DATA.glider[k - j], b2 = DATA.bg[k - j];
    const fade = j / 34;
    for (let i = 0; i < g2.c.length; i++) {
      if (g2.c[i] && !b2.c[i] && !hive.has(i) && (k - j) < contact) {
        const x = i % w, y = (i / w) | 0;
        const s = 0.8 - 0.25 * fade;
        addCell(x, y, w, h, s, 0.55, s, mix(COL.sun, COL.lilac, fade * 1.2), j * 0.62 + (p * 0.62));
      }
    }
  }
  // 滑翔机中心（镜头与标注用，预先算好，任意时刻可独立渲染）
  DATA.glPos = DATA.glPosByGen[Math.min(k, contact - 1)];
  return { gen: S.SOUP.settle + Math.round((S.T_GL0 - S.T_FF1) * 4) + k, pop: cur.pop() };
}

function gunLike(T, seq, k, p, w, h, gunBoxes, J, Jgun = J) {
  const cur = seq[k], prev = k > 0 ? seq[k - 1] : null;
  const inGun = (i) => {
    const x = i % w, y = (i / w) | 0;
    return gunBoxes.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  };
  const colorFn = (i, age, born, dying) => (inGun(i) ? (dying ? mix(COL.orange, COL.peach, 0.5) : COL.orange) : COL.sun);
  drawTransition(prev, cur, null, w, h, p, colorFn);
  for (let j = 1; j <= J && k - j >= 0; j++) {
    const g2 = seq[k - j];
    const fade = j / (J + 6);
    for (let i = 0; i < g2.c.length; i++) {
      if (!g2.c[i]) continue;
      const ig = inGun(i);
      if (ig && j > Jgun) continue;
      const x = i % w, y = (i / w) | 0;
      const s = 0.78 - 0.25 * fade;
      const base = ig ? COL.orange : COL.sun;
      addCell(x, y, w, h, s, 0.5, s, mix(base, COL.lilac, fade * 1.15), j * 0.6 + p * 0.6);
    }
  }
}
const GUNBOX = [[7, 9, 8 + 37, 10 + 9]];
function gunScene(T, sc) {
  setTable(110, 90);
  const k = Math.min(DATA.gun.length - 1, Math.floor(sc.gen));
  const pop = eBack(clamp((T - 48.0) / 0.45), 1.6);
  if (T < S.T_GUN0) {
    // 枪弹出
    for (const [x, y] of DATA.gun[0].cells()) addCell(x, y, 110, 90, 0.86 * pop, pop, 0.86 * pop, COL.orange);
    return { gen: 0, pop: DATA.gun[0].pop() };
  }
  const J = Math.floor(clamp((T - 57.5) / 5) * 22);
  gunLike(T, DATA.gun, k, sc.gen - k, 110, 90, GUNBOX, J, Math.min(J, 8));
  return { gen: k, pop: DATA.gun[k].pop() };
}
const C = 85;
const FINBOX = [[C + 3, C + 3, C + 4 + 37, C + 4 + 9], [C - 41, C + 3, C - 40 + 37, C + 4 + 9], [C + 3, C - 14, C + 4 + 37, C - 13 + 9], [C - 41, C - 14, C - 40 + 37, C - 13 + 9]];
function finScene(T, sc) {
  setTable(170, 170);
  const k = Math.min(DATA.fin.length - 1, Math.floor(sc.gen));
  const J = 26;
  gunLike(T, DATA.fin, k, sc.gen - k, 170, 170, FINBOX, J, 6);
  return { gen: k, pop: DATA.fin[k].pop() };
}
function titleScene(T, sc) {
  setTable(40, 40);
  const k = Math.min(DATA.title.length - 1, Math.floor(sc.gen));
  const cur = DATA.title[k], prev = k > 0 ? DATA.title[k - 1] : null;
  const pop = eBack(clamp((T - 76.0) / 0.4), 1.8);
  drawTransition(k === 0 ? null : prev, cur, null, 40, 40, k === 0 ? pop : sc.gen - k, () => COL.sun);
  const J = Math.floor(clamp((T - 76.6) / 2.5) * 9);
  for (let j = 1; j <= J && k - j >= 0; j++) {
    for (const [x, y] of DATA.title[k - j].cells()) {
      const fade = j / 18;
      addCell(x, y, 40, 40, 0.8 - 0.25 * fade, 0.5, 0.8 - 0.25 * fade, mix(COL.sun, COL.lilac, fade * 1.2), j * 0.6 + (sc.gen - k) * 0.6);
    }
  }
  let gx = 0, gy = 0, n = 0;
  for (const [x, y] of cur.cells()) { gx += x; gy += y; n++; }
  return { gpos: [gx / n, gy / n] };
}

// ---------------------------------------------------------------- 文字叠加
function pill(cx, cy, text, size, o = {}) {
  octx.save();
  octx.globalAlpha = o.alpha ?? 1;
  octx.font = `${o.weight ?? 400} ${size}px ${o.family ?? FONT.kai}`;
  octx.textAlign = 'center';
  octx.textBaseline = 'middle';
  const tw = octx.measureText(text).width;
  const padX = size * 0.7, padY = size * 0.42;
  if (o.bg !== false) {
    octx.fillStyle = o.bgColor ?? 'rgba(255,255,255,0.78)';
    octx.beginPath();
    octx.roundRect(cx - tw / 2 - padX, cy - size / 2 - padY, tw + padX * 2, size + padY * 2, (size + padY * 2) / 2);
    octx.fill();
  }
  octx.fillStyle = o.color ?? COL.ink;
  octx.fillText(text, cx, cy + size * 0.04);
  octx.restore();
  return tw;
}
function project(v) {
  const p = v.clone().project(camera);
  return [(p.x * 0.5 + 0.5) * W, (0.5 - p.y * 0.5) * H, p.z < 1];
}
function label(anchor, text, alpha, dx = 1, dy = -1) {
  if (alpha <= 0.01) return;
  const [x, y, vis] = project(anchor);
  if (!vis) return;
  const lx = x + dx * 110 * u, ly = y + dy * 90 * u;
  octx.save();
  octx.globalAlpha = alpha;
  octx.strokeStyle = COL.ink;
  octx.lineWidth = 2 * u;
  octx.beginPath();
  octx.moveTo(x, y);
  octx.lineTo(lx, ly);
  octx.lineTo(lx + dx * 24 * u, ly);
  octx.stroke();
  octx.fillStyle = COL.ink;
  octx.beginPath();
  octx.arc(x, y, 5 * u, 0, Math.PI * 2);
  octx.fill();
  octx.font = `600 ${22 * u}px ${FONT.mono}, ${FONT.kai}`;
  octx.textBaseline = 'middle';
  octx.textAlign = dx > 0 ? 'left' : 'right';
  const tx = lx + dx * 34 * u;
  const tw = octx.measureText(text).width;
  octx.fillStyle = 'rgba(255,255,255,0.85)';
  octx.beginPath();
  octx.roundRect(dx > 0 ? tx - 10 * u : tx - tw - 10 * u, ly - 18 * u, tw + 20 * u, 36 * u, 8 * u);
  octx.fill();
  octx.fillStyle = COL.ink;
  octx.fillText(text, tx, ly + 1 * u);
  octx.restore();
}
function hud(info, alpha) {
  if (!info || info.gen === undefined || alpha <= 0) return;
  octx.save();
  octx.globalAlpha = alpha * 0.9;
  octx.font = `600 ${21 * u}px ${FONT.mono}`;
  octx.fillStyle = COL.ink;
  octx.textBaseline = 'top';
  const x = P ? 60 * u : 70 * u, y = P ? 70 * u : 56 * u;
  octx.fillText(`GEN ${String(info.gen).padStart(4, '0')}`, x, y);
  octx.fillText(`POP ${String(info.pop).padStart(4, '0')}`, x, y + 30 * u);
  octx.globalAlpha = alpha * 0.55;
  octx.fillText('B3/S23', x, y + 60 * u);
  octx.restore();
}
function captions(T) {
  for (const c of S.CAPTIONS) {
    if (T < c.t0 - 0.05 || T > c.t1 + 0.05) continue;
    const a = clamp((T - c.t0) / 0.25) * (1 - clamp((T - (c.t1 - 0.25)) / 0.25));
    const size = (c.big ? (P ? 62 : 64) : P ? 46 : 44) * u;
    const y = c.big ? (P ? H * 0.2 : H * 0.17) : P ? H * 0.82 : H * 0.86;
    // 竖屏时太长的句子在标点处折行
    let lines = [c.text];
    octx.font = `${c.big ? 700 : 400} ${size}px ${FONT.kai}`;
    if (octx.measureText(c.text).width > W * 0.84) {
      const cut = [...c.text].findIndex((ch, i) => i > c.text.length / 3 && '，：；——'.includes(ch));
      if (cut > 0) lines = [c.text.slice(0, cut + 1), c.text.slice(cut + 1)];
    }
    lines.forEach((ln, i) => pill(W / 2, y + (i - (lines.length - 1) / 2) * size * 1.75, ln, size, { alpha: a, weight: c.big ? 700 : 400 }));
  }
}

// ---------------------------------------------------------------- 主渲染
export function renderAt(T) {
  NI = 0;
  const sc = S.sceneAt(T);
  let info = null, tgt, rad, elev, azim;
  if (sc.name === 'rules') {
    info = rulesScene(T);
    tgt = v3(0, 0.3, 0);
    rad = lerp(11, 9.5, prog(T, 0, 16)) * RF;
    elev = lerp(52, 46, prog(T, 0, 16));
    azim = lerp(20, 48, prog(T, 0, 16));
  } else if (sc.name === 'soup') {
    info = soupScene(T, sc);
    const pull = eIO(prog(T, 16.0, 18.5));
    const push = eIO(prog(T, 25.5, 29.5));
    const fT = OSC.focus;
    tgt = v3(lerp(0, fT.x, push), 0, lerp(0, fT.z, push));
    rad = lerp(lerp(9.5 * RF, 100 * RF, pull), 46 * RF, push);
    elev = lerp(lerp(46, 58, pull), 44, push);
    azim = lerp(48, 30, pull) + (T - 16) * 0.8;
  } else if (sc.name === 'glider') {
    info = gliderScene(T, sc);
    const gp = DATA.glPos || [33, 50];
    const gw = cellW(gp[0], gp[1], S.SOUP.W, S.SOUP.H);
    const rise = eIO(prog(T, 36.0, 39.0)) * (1 - eIO(prog(T, 41.6, 43.0)));
    const crash = eIO(prog(T, 42.0, 43.4));
    tgt = v3(lerp(gw.x, gw.x + 2, crash), lerp(0.3, 6, rise), lerp(gw.z, gw.z + 3, crash));
    rad = lerp(lerp(lerp(46, 15, eIO(prog(T, 30.0, 32.2))), 26, rise), 24, crash) * RF;
    elev = lerp(lerp(lerp(44, 38, eIO(prog(T, 30, 32.2))), 16, rise), 52, crash);
    azim = 30 + (T - 30) * 2.2;
  } else if (sc.name === 'gun') {
    info = gunScene(T, sc);
    const follow = eIO(prog(T, 56.0, 63.5));
    const gc = cellW(26, 15, 110, 90);
    tgt = v3(lerp(gc.x, gc.x + 14, follow), lerp(0.5, 4, follow), lerp(gc.z, gc.z + 12, follow));
    rad = lerp(32, 62, follow) * RF;
    elev = lerp(50, 34, follow);
    azim = 15 + (T - 48) * 2.0;
  } else if (sc.name === 'fin') {
    info = finScene(T, sc);
    tgt = v3(0, 4, 0);
    rad = lerp(100, 125, prog(T, 64, 76)) * RF;
    elev = lerp(52, 66, eIO(prog(T, 64, 76)));
    azim = 20 + (T - 64) * 4.5;
  } else {
    info = titleScene(T, sc);
    const gw = cellW(info.gpos[0], info.gpos[1], 40, 40);
    tgt = v3(gw.x, 4.2, gw.z);
    rad = 21 * RF;
    elev = 26;
    azim = 210 + (T - 76) * 3;
  }
  setCam(tgt, rad, elev, azim, FOV);
  cells.count = NI;
  cells.instanceMatrix.needsUpdate = true;
  cells.instanceColor.needsUpdate = true;
  R.render(scene, camera);

  // 叠加文字
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.globalAlpha = 1;
  octx.drawImage(glCanvas, 0, 0);
  if (sc.name === 'rules' && info.focus && info.show > 0) {
    const [x, y] = project(info.focus.clone().add(v3(0, 1.0, 0)));
    octx.save();
    octx.globalAlpha = info.show;
    octx.fillStyle = COL.ink;
    octx.beginPath();
    octx.arc(x, y - 34 * u, 30 * u, 0, Math.PI * 2);
    octx.fill();
    octx.fillStyle = '#FFFFFF';
    octx.font = `600 ${32 * u}px ${FONT.mono}`;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillText(String(info.n), x, y - 32 * u);
    octx.restore();
    octx.save();
    octx.globalAlpha = info.show * 0.8;
    octx.font = `600 ${22 * u}px ${FONT.mono}`;
    octx.fillStyle = COL.ink;
    octx.fillText(`RULE ${info.idx + 1}/4`, P ? 60 * u : 70 * u, P ? 80 * u : 66 * u);
    octx.restore();
  }
  const hudA = sc.name === 'rules' || sc.name === 'title' ? 0 : 1;
  hud(info, hudA);
  if (sc.name === 'soup' && T > 25.6) {
    label(OSC.blockW, S.LABELS.block, prog(T, 26.0, 26.4) * (1 - prog(T, 29.6, 29.95)), -1, -1);
    label(OSC.blinkW, S.LABELS.blinker, prog(T, 28.1, 28.5) * (1 - prog(T, 29.6, 29.95)), 1, -1);
  }
  if (sc.name === 'glider' && DATA.glPos && T > 33.9 && T < 42.6) {
    const gw = cellW(DATA.glPos[0], DATA.glPos[1], S.SOUP.W, S.SOUP.H);
    label(gw, S.LABELS.glider, prog(T, 34.0, 34.4) * (1 - prog(T, 42.0, 42.5)), 1, -1);
  }
  if (sc.name === 'gun' && T > 48.6 && T < 56) label(cellW(P ? 24 : 18, 13, 110, 90), S.LABELS.gun, prog(T, 49.0, 49.4) * (1 - prog(T, 55.4, 55.9)), P ? 1 : -1, -1);
  if (sc.name === 'title') {
    const a = prog(T, 76.4, 77.2);
    octx.save();
    octx.globalAlpha = a;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillStyle = COL.ink;
    const ty = P ? H * 0.2 : H * 0.2;
    octx.font = `700 ${(P ? 150 : 140) * u}px ${FONT.kai}`;
    octx.fillText(S.TITLE.cn, W / 2, ty);
    octx.font = `600 ${(P ? 40 : 38) * u}px ${FONT.mono}`;
    octx.letterSpacing = `${12 * u}px`;
    octx.fillText(S.TITLE.en, W / 2, ty + (P ? 120 : 112) * u);
    octx.letterSpacing = '0px';
    octx.restore();
    const b = prog(T, 77.0, 77.8);
    if (b > 0) pill(W / 2, ty + (P ? 200 : 180) * u, S.TITLE.credit, (P ? 26 : 26) * u, { alpha: b });
  }
  captions(T);
  // 片头片尾淡入淡出（纸色）
  const fade = (1 - prog(T, 0, 0.5)) + prog(T, 79.4, 80);
  if (fade > 0) {
    octx.globalAlpha = clamp(fade);
    octx.fillStyle = COL.skyBot;
    octx.fillRect(0, 0, W, H);
    octx.globalAlpha = 1;
  }
}

async function init() {
  await Promise.all([`400 40px ${FONT.kai}`, `700 40px ${FONT.kai}`, `400 20px ${FONT.mono}`, `600 20px ${FONT.mono}`].map((f) => document.fonts.load(f, '生命GEN')));
  glCanvas = document.createElement('canvas');
  glCanvas.width = W;
  glCanvas.height = H;
  R = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  R.setPixelRatio(1);
  R.setSize(W, H, false);
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.toneMapping = THREE.NeutralToneMapping;
  R.toneMappingExposure = 1.0;
  scene = new THREE.Scene();
  scene.background = gradientTex();
  scene.fog = new THREE.Fog(new THREE.Color(COL.skyBot), 160, 420);
  camera = new THREE.PerspectiveCamera(FOV, W / H, 0.5, 1200);
  const hemi = new THREE.HemisphereLight(new THREE.Color('#F3EFFF'), new THREE.Color('#D8CFC4'), 1.55);
  scene.add(hemi);
  sunL = new THREE.DirectionalLight(new THREE.Color('#FFF1DD'), 2.1);
  sunL.castShadow = true;
  sunL.shadow.mapSize.set(2048, 2048);
  sunL.shadow.bias = -0.0006;
  sunL.shadow.normalBias = 0.02;
  sunL.shadow.radius = 4;
  scene.add(sunL, sunL.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: new THREE.Color(COL.ground), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  gridTex = gridTexture();
  table = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 1), [
    new THREE.MeshStandardMaterial({ color: '#E9E4F0', roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#E9E4F0', roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.95 }), new THREE.MeshStandardMaterial({ color: '#E9E4F0' }),
    new THREE.MeshStandardMaterial({ color: '#E1DBEA', roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#E1DBEA', roughness: 0.9 }),
  ]);
  table.position.y = 0.0;
  table.receiveShadow = true;
  scene.add(table);
  const geo = new RoundedBoxGeometry(1, 0.6, 1, 2, 0.14);
  cells = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.0 }), MAX);
  cells.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cells.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  cells.instanceColor.setUsage(THREE.DynamicDrawUsage);
  cells.castShadow = true;
  cells.receiveShadow = true;
  cells.frustumCulled = false;
  IA.m = cells.instanceMatrix.array;
  IA.c = cells.instanceColor.array;
  scene.add(cells);

  DATA = S.buildAll();
  AGES = { soup: ageSeq(DATA.soup) };
  const settled = DATA.soup[S.SOUP.settle];
  OSC = findPatterns(settled);
  // 标注用：离镜头推近目标最近的方块与闪烁器
  const near = (arr, cx, cy) => arr.slice().sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy))[0];
  const bl = near(OSC.blinkers, 42, 42) || [42, 42];
  const bk = near(OSC.blocks, bl[0], bl[1]) || [40, 40];
  OSC.focus = cellW((bl[0] + bk[0]) / 2, (bl[1] + bk[1]) / 2, S.SOUP.W, S.SOUP.H);
  OSC.blinkW = cellW(bl[0], bl[1], S.SOUP.W, S.SOUP.H).add(v3(0, 0.3, 0));
  OSC.blockW = cellW(bk[0], bk[1], S.SOUP.W, S.SOUP.H).add(v3(0, 0.3, 0));
  // 蜂巢的格子
  DATA.hive = new Set();
  { const g = DATA.glider[0], b = DATA.bg[0]; const glSet = new Set(DATA.glCells.map(([x, y]) => y * g.w + x)); for (let i = 0; i < g.c.length; i++) if (g.c[i] && !b.c[i] && !glSet.has(i)) DATA.hive.add(i); }
  DATA.glPosByGen = DATA.glider.map((g, k) => {
    let gx = 0, gy = 0, gn = 0;
    for (let i = 0; i < g.c.length; i++) if (g.c[i] && !DATA.bg[k].c[i] && !DATA.hive.has(i)) { gx += i % g.w; gy += (i / g.w) | 0; gn++; }
    return gn ? [gx / gn, gy / gn] : null;
  });
  for (let k = 1; k < DATA.glPosByGen.length; k++) if (!DATA.glPosByGen[k]) DATA.glPosByGen[k] = DATA.glPosByGen[k - 1];
  DATA.glEvents = (() => { const d = DATA.glider.map((g, k) => { let n = 0; for (let i = 0; i < g.c.length; i++) if (g.c[i] !== DATA.bg[k].c[i]) n++; return n; }); return { contact: d.findIndex((x, k) => k > 0 && x !== 11) }; })();

  out = document.getElementById('c');
  out.width = W;
  out.height = H;
  octx = out.getContext('2d', { willReadFrequently: true });
  renderAt(0.6);
  return { W, H };
}

function grab() {
  const d = octx.getImageData(0, 0, W, H).data;
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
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
