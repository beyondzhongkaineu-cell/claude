// 文字：清晰文字层（Canvas2D，逐字动画）+ 粒子文字（字形采样，粒子聚合成字 / 吹散）
import * as THREE from 'three';
import { COMMON, additive } from './glsl.js';
import { clamp, sstep, easeOut, easeIn, rng, prog } from './util.js';
import { EL, wl2rgb } from './colors.js';

export const CN_FONT = '"Noto Serif SC Film"';
export const EN_FONT = '"Cinzel Film"';
const CN_COLOR = '#FBF7F4';
const EN_COLOR = '#D9C6BC';
const SIG_COLOR = '#E9DCD5';

// 片中文案（T 为配乐时间，秒）
// 中文字体子集另需的字形（元素符号）：sub: 'CHArNe'
export const LINES = [
  { id: 'q', t0: 1.0, t1: 7.0, cn: '每一种元素，都有自己的光', en: 'EVERY ELEMENT HAS ITS OWN LIGHT', style: 'particle', pos: 'center' },
  { id: 'l1', t0: 8.6, t1: 11.7, cn: '火焰，靠燃烧自己发光', en: 'A FLAME SHINES BY CONSUMING ITSELF', style: 'rise', pos: 'lower' },
  { id: 'l2', t0: 12.0, t1: 15.75, cn: '碳 · 氢 · 氩', en: 'CARBON · HYDROGEN · ARGON', style: 'words', pos: 'lower',
    words: [[0, 1, 12.0], [1, 5, 13.0], [5, 9, 14.0]], colors: { 0: EL.C.hex, 4: EL.H.hex, 8: EL.Ar.hex } },
  { id: 'l3', t0: 16.6, t1: 20.1, cn: '而氖，几乎不与任何物质反应', en: 'NEON REACTS WITH ALMOST NOTHING', style: 'rise', pos: 'lower' },
  { id: 'l4', t0: 20.5, t1: 23.7, cn: '它，无法燃烧', en: 'IT CANNOT BURN', style: 'rise', pos: 'lower' },
  { id: 'l5', t0: 24.35, t1: 27.1, cn: '那它的光，从何而来？', en: 'SO WHERE DOES ITS LIGHT COME FROM?', style: 'rise', exit: 'fall', pos: 'lower' },
  { id: 'l6', t0: 27.3, t1: 29.75, cn: '来自一束穿过它的电流', en: 'FROM A CURRENT RUNNING THROUGH IT', style: 'rise', pos: 'lower' },
  { id: 'l7', t0: 30.1, t1: 31.7, cn: '它不燃烧——', en: 'IT DOES NOT BURN —', style: 'rise', fast: true, pos: 'center' },
  { id: 'l8', t0: 32.0, t1: 35.3, cn: '它发光', en: 'IT GLOWS', style: 'slam', pos: 'center', big: true, tint: EL.Ne.hex },
  { id: 'l9', t0: 36.0, t1: 39.75, cn: '电子跃迁，回以确定的光', en: 'EVERY QUANTUM LEAP RETURNS A PRECISE LIGHT', style: 'rise', pos: 'lower' },
  { id: 'l10', t0: 40.0, t1: 43.75, cn: '同样的气体，永远同样的颜色', en: 'SAME GAS · SAME COLOR · EVERY TIME', style: 'rise', pos: 'lower' },
  { id: 'l11', t0: 44.0, t1: 47.6, cn: '这道光谱，就是它的指纹', en: 'THIS SPECTRUM IS ITS FINGERPRINT', style: 'rise', pos: 'lower' },
  { id: 'l12', t0: 48.6, t1: 51.8, cn: '一个问题，点亮一盏灯', en: 'ONE QUESTION · ONE LIGHT', style: 'rise', pos: 'sky' },
  { id: 'l13', t0: 52.2, t1: 55.8, cn: '千万个问题，点亮一座城', en: 'A MILLION QUESTIONS · A CITY OF LIGHT', style: 'rise', pos: 'sky' },
  { id: 'l14', t0: 56.2, t1: 59.75, cn: '光，连成了网', en: 'AND THE LIGHTS CONNECT', style: 'rise', pos: 'sky' },
  { id: 'w1', t0: 60.0, t1: 60.92, cn: '碳', en: 'CARBON', style: 'tile', el: 'C', pos: 'center' },
  { id: 'w2', t0: 61.0, t1: 61.92, cn: '氢', en: 'HYDROGEN', style: 'tile', el: 'H', pos: 'center' },
  { id: 'w3', t0: 62.0, t1: 62.92, cn: '氩', en: 'ARGON', style: 'tile', el: 'Ar', pos: 'center' },
  { id: 'w4', t0: 63.0, t1: 63.42, cn: '氖', en: 'NEON', style: 'tile', el: 'Ne', pos: 'center' },
  { id: 'fin', t0: 64.6, t1: 71.4, cn: '给它一个问题，它还你一束光', en: 'GIVE IT A QUESTION · IT ANSWERS IN LIGHT', style: 'rise', pos: 'fin', slow: true },
  { id: 'sig', t0: 66.8, t1: 71.4, cn: '不燃之光', en: 'THE LIGHT THAT DOES NOT BURN', sub: '粉丝自制概念宣传片 · 非 Google 官方出品', style: 'sig', pos: 'sig' },
];

export class Text {
  constructor(G, W, H, box) {
    this.W = W;
    this.H = H;
    this.box = box;              // 遮幅占比（每边）
    this.portrait = H > W;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    const m = Math.min(W, H);
    this.cnSize = this.portrait ? Math.round(W * 0.06) : Math.round(H * 0.054);
    this.bigSize = this.portrait ? Math.round(W * 0.15) : Math.round(H * 0.125);
    this.enSize = this.portrait ? Math.round(W * 0.021) : Math.round(H * 0.0185);
    this.A = W / H;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    this.G = G;
    this.particleSets = [];
    this.layouts = {};
    for (const L of LINES) this.layouts[L.id] = this.layout(L);
    for (const L of LINES) if (L.style === 'particle') this.buildParticles(L);
  }

  posY(L) {
    const H = this.H, b = this.box;
    switch (L.pos) {
      case 'center': return H * 0.5;
      case 'lower': return this.portrait ? H * 0.69 : H * (1 - b) - H * 0.17;
      case 'sky': return this.portrait ? H * 0.3 : H * 0.3;
      case 'fin': return this.portrait ? H * 0.62 : H * (1 - b) - H * 0.255;
      case 'sig': return this.portrait ? H * 0.8 : H * (1 - b) - H * 0.125;
      default: return H * 0.5;
    }
  }

  fontCN(size, weight = 500) {
    return `${weight} ${size}px ${CN_FONT}, "WenQuanYi Zen Hei", serif`;
  }

  fontEN(size, weight = 400) {
    return `${weight} ${size}px ${EN_FONT}, serif`;
  }

  // 逐字排版：返回每个字的 x（中心）与宽度
  layout(L) {
    const c = this.ctx;
    let size = L.big ? this.bigSize : this.cnSize;
    if (L.style === 'sig') size = Math.round(this.cnSize * 0.62);
    const weight = L.big ? 900 : 500;
    const spacing = (L.big ? 0.12 : 0.1) * size;
    c.font = this.fontCN(size, weight);
    let chars = [...L.cn];
    let ws = chars.map((ch) => c.measureText(ch).width);
    let total = ws.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    const maxW = this.W * 0.88;
    if (total > maxW) {
      const k = maxW / total;
      size = Math.floor(size * k);
      c.font = this.fontCN(size, weight);
      ws = chars.map((ch) => c.measureText(ch).width);
      total = ws.reduce((a, b) => a + b, 0) + spacing * k * (chars.length - 1);
    }
    const sp = (total - ws.reduce((a, b) => a + b, 0)) / Math.max(1, chars.length - 1);
    let x = this.W / 2 - total / 2;
    const xs = ws.map((w) => {
      const cx = x + w / 2;
      x += w + sp;
      return cx;
    });
    // 英文
    let es = L.big ? Math.round(this.enSize * 1.35) : this.enSize;
    if (L.style === 'sig') es = Math.round(this.enSize * 0.9);
    const track = 0.32;
    c.font = this.fontEN(es, 400);
    const ew = (s) => {
      c.font = this.fontEN(s, 400);
      return [...L.en].reduce((a, ch) => a + c.measureText(ch).width + s * track, -s * track);
    };
    while (ew(es) > this.W * 0.9 && es > 8) es -= 1;
    const y = this.posY(L);
    const enY = y + size * 0.62 + es * 1.9;
    return { size, weight, chars, xs, ws, y, es, enY, track, enW: ew(es) };
  }

  // ---------- 粒子文字：采样字形
  buildParticles(L) {
    const lay = this.layouts[L.id];
    const cv = document.createElement('canvas');
    cv.width = this.W;
    cv.height = this.H;
    const c = cv.getContext('2d');
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = this.fontCN(lay.size, lay.weight);
    lay.chars.forEach((ch, i) => c.fillText(ch, lay.xs[i], lay.y));
    const img = c.getImageData(0, 0, this.W, this.H).data;
    const pts = [];
    const step = Math.max(2, Math.round(lay.size / 34));
    const r = rng(L.id.length * 97 + 3);
    for (let y = 0; y < this.H; y += step)
      for (let x = 0; x < this.W; x += step) {
        const a = img[(y * this.W + x) * 4 + 3];
        if (a > 110) pts.push([x + (r() - 0.5) * step, y + (r() - 0.5) * step]);
      }
    const N = pts.length;
    const geo = new THREE.BufferGeometry();
    const tgt = new Float32Array(N * 3), seed = new Float32Array(N * 4), start = new Float32Array(N * 2);
    pts.forEach(([x, y], i) => {
      const ux = (x / this.W) * 2 - 1, uy = 1 - (y / this.H) * 2;
      tgt[i * 3] = ux; tgt[i * 3 + 1] = uy; tgt[i * 3 + 2] = 0;
      seed.set([r(), r(), r(), r()], i * 4);
      if (L.burst) {
        // 从中心炸开的光点飞向字形
        const a = r() * Math.PI * 2, d = Math.pow(r(), 0.5) * 0.04;
        start[i * 2] = Math.cos(a) * d / this.A;
        start[i * 2 + 1] = 0.02 + Math.sin(a) * d;
      } else {
        // 从光束里的微尘聚拢
        start[i * 2] = (r() * 2 - 1) * 1.1;
        start[i * 2 + 1] = (r() * 2 - 1) * 1.1;
      }
    });
    geo.setAttribute('position', new THREE.BufferAttribute(tgt, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('aStart', new THREE.BufferAttribute(start, 2));
    const u = Object.assign({}, this.G, {
      uForm0: { value: L.t0 }, uForm1: { value: L.t0 + (L.burst ? 1.1 : 1.9) }, uOut0: { value: L.t1 - 1.2 }, uOut1: { value: L.t1 },
      uI: { value: 0.55 }, uBurst: { value: L.burst ? 1 : 0 }, uWind: { value: new THREE.Vector2(0.9, 0.12) },
      uPxS: { value: this.H / 1080 }, uAspect: { value: this.A },
    });
    const m = additive(new THREE.ShaderMaterial({
      uniforms: u, vertexShader: COMMON + /* glsl */ `
        attribute vec4 aSeed; attribute vec2 aStart; uniform float uForm0, uForm1, uOut0, uOut1, uI, uBurst, uPxS, uAspect; uniform vec2 uWind;
        varying float vI; varying float vB;
        void main(){
          float d = aSeed.x * 0.55 * (1.0 - uBurst * 0.6);
          float f = clamp((uTime - uForm0 - d) / max(uForm1 - uForm0 - d * 0.4, 0.1), 0.0, 1.0);
          float e = uBurst > 0.5 ? 1.0 - pow(1.0 - f, 4.0) : f * f * (3.0 - 2.0 * f);
          vec2 tgt = position.xy;
          vec2 st = aStart;
          // 爆发：先冲出更远再收回
          vec2 over = uBurst > 0.5 ? normalize(tgt - st + 1e-4) * 0.25 * sin(f * 3.14159) * aSeed.y : vec2(0.0);
          vec2 p = mix(st, tgt, e) + over;
          p += (n3v(vec3(aSeed.xy * 4.0, uTime * 0.15)).xy) * 0.06 * (1.0 - e);
          p += vec2(sin(uTime * 1.7 + aSeed.z * 30.0), cos(uTime * 1.3 + aSeed.w * 30.0)) * 0.0018;
          float o = clamp((uTime - uOut0 - aSeed.y * 0.6) / max(uOut1 - uOut0 - 0.6, 0.1), 0.0, 1.0);
          float oe = o * o;
          p += uWind * oe * (0.5 + aSeed.z) + n3v(vec3(aSeed.zw * 3.0, uTime * 0.2)).xy * oe * 0.4;
          float I = uI * (0.45 + 0.55 * aSeed.w) * smoothstep(0.0, 0.15, f) * (1.0 - o) * (1.0 + (1.0 - e) * 1.2);
          I *= step(uForm0, uTime) * step(uTime, uOut1 + 0.01);
          gl_Position = vec4(p, 0.0, 1.0);
          float sz = (1.5 + 1.8 * aSeed.z) * uPxS * (1.0 + (1.0 - e) * 0.8);
          gl_PointSize = max(sz, 1.3);
          vI = I; vB = 0.0;
        }`, fragmentShader: /* glsl */ `varying float vI; varying float vB;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard; gl_FragColor = vec4(vec3(1.0, 0.93, 0.86) * vI * exp(-r2 * 3.0), 1.0); }`,
    }));
    const pts3 = new THREE.Points(geo, m);
    pts3.frustumCulled = false;
    this.scene.add(pts3);
    this.particleSets.push({ L, obj: pts3, u });
  }

  // ---------- 每帧绘制清晰文字层
  draw(T) {
    const c = this.ctx;
    c.clearRect(0, 0, this.W, this.H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let glow = 0;
    for (const L of LINES) {
      if (T < L.t0 - 0.05 || T > L.t1 + 0.6) continue;
      const g = L.style === 'tile' ? this.drawTile(L, T) : this.drawLine(L, T);
      glow = Math.max(glow, g);
    }
    for (const p of this.particleSets) p.obj.visible = T > p.L.t0 - 0.1 && T < p.L.t1 + 0.1;
    this.tex.needsUpdate = true;
    return glow;
  }

  drawLine(L, T) {
    const c = this.ctx;
    const lay = this.layouts[L.id];
    const u = T - L.t0;
    const dur = L.t1 - L.t0;
    const n = lay.chars.length;
    let maxA = 0;
    const outDur = L.style === 'slam' ? 0.16 : 0.5;
    const outU = clamp((T - (L.t1 - outDur)) / outDur);
    lay.chars.forEach((ch, i) => {
      let a = 0, blur = 0, dy = 0, dx = 0, sc = 1;
      if (L.style === 'rise' || L.style === 'words') {
        let ti = L.fast ? i * 0.035 : i * 0.05;
        if (L.style === 'words') {
          const w = L.words.find(([s, e]) => i >= s && i < e) || L.words[L.words.length - 1];
          ti = w[2] - L.t0 + (i - w[0]) * 0.04;
          if (ch === '·') ti = (L.words.find(([s]) => s > i) || [0, 0, w[2]])[2] - L.t0 - 0.05;
        }
        if (L.slow) ti = i * 0.09;
        const f = clamp((u - ti) / (L.fast ? 0.3 : L.slow ? 0.9 : 0.55));
        const e = easeOut(f);
        a = e;
        blur = (1 - e) * lay.size * 0.16;
        dy = (1 - e) * lay.size * 0.28;
        if (L.exit === 'scatter') {
          const o = clamp((T - (L.t1 - 1.1) - i * 0.07) / 0.9);
          dx += easeIn(o) * this.W * (0.18 + 0.05 * i);
          dy -= easeIn(o) * lay.size * (0.6 + 0.3 * Math.sin(i * 2.1));
          blur += o * lay.size * 0.25;
          a *= 1 - o;
        } else if (L.exit === 'fall') {
          const o = clamp((T - (L.t1 - 0.9) - i * 0.1) / 0.8);
          dy += easeIn(o) * this.H * 0.22;
          blur += o * lay.size * 0.2;
          a *= 1 - o;
        } else {
          a *= 1 - outU;
          blur += outU * lay.size * 0.14;
          dy -= outU * lay.size * 0.18;
        }
        if (L.flicker) {
          const fl = 0.72 + 0.28 * Math.sin(T * 23.0 + i * 1.7) * Math.sin(T * 7.3 + i);
          a *= fl * (1 - 0.35 * clamp((T - 28.6) / 1.0));
        }
      } else if (L.style === 'slam') {
        const f = clamp(u / 0.2);
        a = clamp(u / 0.05) * (1 - outU);
        sc = 1 + (1 - easeOut(f)) * 0.42 + outU * 0.08;
        blur = (1 - easeOut(f)) * lay.size * 0.08 + outU * lay.size * 0.1;
      } else if (L.style === 'particle') {
        const f = clamp((u - (L.burst ? 0.7 : 1.4) - i * 0.04) / 0.8);
        a = easeOut(f) * (1 - clamp((T - (L.t1 - 1.4)) / 0.8));
        blur = (1 - f) * lay.size * 0.12;
      } else if (L.style === 'sig') {
        a = sstep(0, 1.2, u) * (1 - clamp((T - (L.t1 - 0.8)) / 0.8));
      }
      if (a <= 0.002) return;
      maxA = Math.max(maxA, a);
      const size = lay.size * sc;
      c.font = this.fontCN(Math.round(size), lay.weight);
      c.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : 'none';
      c.globalAlpha = a;
      c.fillStyle = (L.colors && L.colors[i]) || L.tint || CN_COLOR;
      c.shadowColor = 'rgba(0,0,0,0.55)';
      c.shadowBlur = size * 0.45;
      const cx = this.W / 2 + (lay.xs[i] - this.W / 2) * sc + dx;
      c.fillText(ch, cx, lay.y + dy);
    });
    // 英文：跟随中文出现，字距略收
    let ea = 0;
    if (L.style === 'slam') ea = clamp((u - 0.08) / 0.15) * (1 - outU);
    else if (L.style === 'particle') ea = sstep(L.burst ? 1.2 : 2.0, (L.burst ? 1.2 : 2.0) + 0.8, u) * (1 - clamp((T - (L.t1 - 1.4)) / 0.8));
    else if (L.style === 'sig') ea = sstep(0.4, 1.6, u) * (1 - clamp((T - (L.t1 - 0.8)) / 0.8));
    else {
      const startE = L.style === 'words' ? L.words[L.words.length - 1][2] - L.t0 + 0.1 : n * 0.05 * 0.6 + 0.2;
      ea = sstep(startE, startE + 0.6, u);
      if (L.exit === 'scatter' || L.exit === 'fall') ea *= 1 - clamp((T - (L.t1 - 1.0)) / 0.5);
      else ea *= 1 - outU;
      if (L.flicker) ea *= 0.8;
    }
    if (ea > 0.003) {
      const track = lay.track * (1 + (1 - ea) * 0.6);
      c.font = this.fontEN(lay.es, 400);
      c.filter = ea < 0.98 ? `blur(${((1 - ea) * 3).toFixed(1)}px)` : 'none';
      c.globalAlpha = ea * (L.style === 'sig' ? 0.9 : 0.95);
      c.fillStyle = L.style === 'sig' ? SIG_COLOR : EN_COLOR;
      c.shadowColor = 'rgba(0,0,0,0.6)';
      c.shadowBlur = lay.es * 0.8;
      const chars = [...L.en];
      const ws = chars.map((ch) => c.measureText(ch).width);
      const tw = ws.reduce((a, b) => a + b, 0) + lay.es * track * (chars.length - 1);
      let x = this.W / 2 - tw / 2;
      const ey = L.style === 'sig' ? lay.y + lay.size * 1.2 : lay.enY;
      chars.forEach((ch, i) => {
        c.fillText(ch, x + ws[i] / 2, ey);
        x += ws[i] + lay.es * track;
      });
      maxA = Math.max(maxA, ea * 0.5);
      if (L.sub) {
        const ss = Math.round(this.cnSize * 0.4);
        c.font = this.fontCN(ss, 500);
        c.filter = 'none';
        c.fillStyle = EN_COLOR;
        c.globalAlpha = ea * 0.85;
        c.fillText(L.sub, this.W / 2, ey + lay.es * 1.4 + ss * 1.0);
      }
    }
    c.filter = 'none';
    c.globalAlpha = 1;
    c.shadowBlur = 0;
    return maxA;
  }

  // ---------- 元素方块（周期表样式）：原子序数、符号、中文名、特征谱线条码
  drawTile(L, T) {
    const c = this.ctx;
    const e = EL[L.el];
    const u = T - L.t0;
    const outU = clamp((T - (L.t1 - 0.14)) / 0.14);
    const f = clamp(u / 0.2);
    const a = clamp(u / 0.04) * (1 - outU);
    if (a <= 0.002) return 0;
    const sc = 1 + (1 - easeOut(f)) * 0.35 + outU * 0.06;
    const S = (this.portrait ? this.W * 0.5 : this.H * 0.44) * sc;
    const cx = this.W / 2, cy = this.H * (this.portrait ? 0.47 : 0.48);
    const x0 = cx - S / 2, y0 = cy - S / 2;
    c.save();
    c.globalAlpha = a;
    c.filter = f < 1 ? `blur(${((1 - easeOut(f)) * S * 0.02).toFixed(1)}px)` : 'none';
    // 底板：极淡的元素色
    c.fillStyle = 'rgba(8,6,10,0.55)';
    const rr = S * 0.06;
    const path = () => {
      c.beginPath();
      c.moveTo(x0 + rr, y0); c.lineTo(x0 + S - rr, y0); c.quadraticCurveTo(x0 + S, y0, x0 + S, y0 + rr);
      c.lineTo(x0 + S, y0 + S - rr); c.quadraticCurveTo(x0 + S, y0 + S, x0 + S - rr, y0 + S);
      c.lineTo(x0 + rr, y0 + S); c.quadraticCurveTo(x0, y0 + S, x0, y0 + S - rr);
      c.lineTo(x0, y0 + rr); c.quadraticCurveTo(x0, y0, x0 + rr, y0); c.closePath();
    };
    path();
    c.fill();
    c.strokeStyle = e.hex;
    c.lineWidth = Math.max(2, S * 0.014);
    c.shadowColor = e.hex;
    c.shadowBlur = S * 0.08;
    path();
    c.stroke();
    c.shadowBlur = S * 0.05;
    // 原子序数
    c.textAlign = 'left';
    c.fillStyle = e.hex;
    c.font = this.fontEN(Math.round(S * 0.1), 700);
    c.fillText(String(e.z), x0 + S * 0.08, y0 + S * 0.12);
    // 符号
    c.textAlign = 'center';
    c.fillStyle = '#FFF8F2';
    c.shadowColor = e.hex;
    c.shadowBlur = S * 0.09;
    // 元素符号要区分大小写（Ne、Ar），Cinzel 只有大写，所以用思源宋体的拉丁字形
    c.font = this.fontCN(Math.round(S * 0.4), 900);
    c.fillText(e.sym, cx, cy - S * 0.07);
    // 中文名
    c.shadowBlur = S * 0.03;
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.font = this.fontCN(Math.round(S * 0.12), 900);
    c.fillStyle = '#FFF8F2';
    c.fillText(L.cn, cx, cy + S * 0.21);
    // 谱线条码
    const bx0 = x0 + S * 0.1, bw = S * 0.8, by = y0 + S * 0.8, bh = S * 0.09;
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(bx0, by, bw, bh);
    for (const [wl, st] of e.lines) {
      const rgb = wl2rgb(wl).map((v) => Math.round(255 * Math.pow(v, 0.7)));
      c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${0.35 + 0.65 * st})`;
      const x = bx0 + ((wl - 400) / 300) * bw;
      c.fillRect(x - S * 0.003, by, Math.max(1.5, S * 0.006), bh);
    }
    // 英文名（方块下方）
    c.font = this.fontEN(Math.round(this.enSize * 1.5), 400);
    c.fillStyle = EN_COLOR;
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.shadowBlur = this.enSize;
    const chars = [...L.en];
    const tr = 0.4 * this.enSize * 1.5;
    const ws = chars.map((ch) => c.measureText(ch).width);
    let x = cx - (ws.reduce((p, q) => p + q, 0) + tr * (chars.length - 1)) / 2;
    chars.forEach((ch, i) => { c.textAlign = 'left'; c.fillText(ch, x, y0 + S + this.enSize * 3.2); x += ws[i] + tr; });
    c.restore();
    c.textAlign = 'center';
    return a;
  }
}
