// 屏幕平面层：光谱（指纹）、霓虹城市（天光、剪影、窗灯、招牌、光网）、片尾霓虹灯牌
// 坐标：y ∈ [-1, 1]（下→上），x ∈ [-A, A]，A = 宽 / 高
import * as THREE from 'three';
import { COMMON, POINTFRAG, SPECTRUM, additive, darken } from './glsl.js';
import { rng, clamp, sstep } from './util.js';
import { EL, ORDER, wl2rgb } from './colors.js';
import { EN_FONT } from './text2d.js';

const VS_QUAD = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function quadGeo() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geo;
}

function pts(arrs) {
  const g = new THREE.BufferGeometry();
  for (const [name, a, size] of arrs) g.setAttribute(name, new THREE.BufferAttribute(a, size));
  return g;
}

// ================================================================== 光谱：氖的特征谱线逐根亮起（44–48 s）
export class Spectrum {
  constructor(G, W, H) {
    this.A = W / H;
    this.portrait = H > W;
    const A = this.A;
    this.cam = new THREE.OrthographicCamera(-A, A, 1, -1, -1, 1);
    this.scene = new THREE.Scene();
    const lines = EL.Ne.lines;
    this.u = Object.assign({}, G, {
      uOn: { value: lines.map(() => -99) }, uI: { value: 0 }, uRain: { value: 0 }, uUp: { value: 0 }, uPxS: { value: H / 1080 },
      uX0: { value: -A * (this.portrait ? 0.86 : 0.78) }, uX1: { value: A * (this.portrait ? 0.86 : 0.78) },
      uY: { value: this.portrait ? 0.12 : 0.1 }, uHh: { value: this.portrait ? 0.3 : 0.34 },
    });
    const r = rng(5);
    const NL = lines.length, PER = 520, NR = 9000;
    const N = NL * PER + NR;
    const a = new Float32Array(N * 4);
    let i = 0;
    lines.forEach(([wl, s], k) => {
      for (let j = 0; j < PER; j++, i++) a.set([wl, s, k, r()], i * 4);
    });
    for (let j = 0; j < NR; j++, i++) a.set([400 + 300 * r(), 0, -1, r()], i * 4);
    const g = pts([['aL', a, 4], ['position', new Float32Array(N * 3), 3]]);
    const n = NL;
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + SPECTRUM + /* glsl */ `
        attribute vec4 aL; uniform float uOn[${n}]; uniform float uI, uRain, uUp, uPxS, uX0, uX1, uY, uHh;
        varying vec3 vC; varying float vB;
        void main(){
          float wl = aL.x;
          float x = mix(uX0, uX1, (wl - 400.0) / 300.0);
          float h = hash11(aL.w * 913.0 + aL.z * 7.0);
          float v = (h * 2.0 - 1.0);
          vec3 col = wl2rgb(wl);
          float I;
          float y = uY + v * uHh;
          if (aL.z < -0.5){
            // 连续光谱底（极淡）：显示可见光的范围
            // 连续光谱参考带：画在谱线下方的一条细带，标出可见光的范围
            y = uY - uHh - 0.06 + v * 0.012;
            I = uRain * 0.32 * (1.0 - abs(v) * 0.5);
            x += (aL.w - 0.5) * 0.004;
          } else {
            int k = int(aL.z + 0.5);
            float t0 = uOn[k];
            float on = step(t0, uTime);
            float fl = exp(-max(uTime - t0, 0.0) * 4.0) * 2.5 * on;
            float stretch = 1.0 + uUp * (2.0 + 6.0 * aL.w);
            y = uY + v * uHh * mix(1.0, stretch, step(0.0, v));
            y += uUp * (0.6 + 1.2 * aL.w);
            x += (aL.w - 0.5) * 0.0035 * (1.0 + aL.y);
            I = uI * on * (0.35 + 0.9 * aL.y) * (1.0 + fl) * (1.0 - smoothstep(0.55, 1.0, abs(v)) * 0.85);
            I *= 0.85 + 0.15 * sin(uTime * 23.0 + aL.z * 3.0);
          }
          I *= 1.0 - uUp * 0.6;
          gl_Position = vec4(x / ${A.toFixed(5)}, y, 0.0, 1.0);
          gl_PointSize = (aL.z < -0.5 ? 2.2 : 2.0 + 1.4 * aL.w) * uPxS;
          vC = col * I; vB = 0.0;
        }`,
    }));
    this.obj = new THREE.Points(g, m);
    this.obj.frustumCulled = false;
    this.scene.add(this.obj);
  }
}

// ================================================================== 霓虹城市（48–72 s）
export class City {
  constructor(G, W, H, music) {
    this.W = W;
    this.H = H;
    this.A = W / H;
    this.portrait = H > W;
    this.music = music;
    const A = this.A;
    const r = rng(1234);
    this.cam = new THREE.OrthographicCamera(-A, A, 1, -1, -1, 1);
    this.back = new THREE.Scene();
    this.sil = new THREE.Scene();
    this.front = new THREE.Scene();
    this.groundY = this.portrait ? -0.5 : -0.62;
    this.u = Object.assign({}, G, {
      uShift: { value: 0 }, uHz: { value: 0 }, uHzC: { value: new THREE.Vector3(1, 0.3, 0.12) }, uPxS: { value: H / 1080 },
      uWin: { value: 0 }, uSignG: { value: 1 }, uTint: { value: new THREE.Vector3() }, uTintI: { value: 0 }, uPulse: { value: 0 },
      uNet: { value: 0 }, uOff: { value: 0 }, uOffC: { value: new THREE.Vector2(0, 0.1) }, uSkyStar: { value: 0 },
    });
    const U = this.u;

    // ---------- 天光（地平线辉光 + 天顶微光），剪影因此显形
    {
      const m = additive(new THREE.ShaderMaterial({
        uniforms: U, vertexShader: VS_QUAD,
        fragmentShader: `uniform float uHz, uShift, uTintI; uniform vec3 uHzC, uTint; varying vec2 vUv;
          void main(){
            vec2 q = vec2((vUv.x * 2.0 - 1.0) * ${A.toFixed(5)}, vUv.y * 2.0 - 1.0 + uShift);
            float up = max(q.y - (${this.groundY.toFixed(3)} + 0.05), 0.0);
            float g = exp(-up / 0.28) * 0.8 + exp(-up / 1.0) * 0.22;
            g *= 0.6 + 0.4 * exp(-q.x * q.x / ${(A * A * 0.8).toFixed(4)});
            vec3 c = mix(uHzC, vec3(0.45, 0.2, 0.75), smoothstep(0.0, 1.2, up)) * uHz * g;
            c += uTint * uTintI * g * 0.9;
            gl_FragColor = vec4(c, 1.0);
          }`,
      }));
      const q = new THREE.Mesh(quadGeo(), m);
      q.frustumCulled = false;
      this.back.add(q);
    }

    // ---------- 楼群
    this.buildings = this.makeBuildings(r);
    this.buildSilhouette();
    this.buildWindows(r);
    this.buildSigns(r);
    this.buildNetwork(r);
    this.buildDrop(r);
  }

  // 等离子冲上天空后，一粒光从天而降，落进正中的招牌（48.15 → 48.78 s），落点炸开一圈火星
  buildDrop(r) {
    const A = this.A, { x: hx, y: hy, r: HR } = this.hero;
    const NT = 700, NR = 1100, N = NT + NR;
    const a = new Float32Array(N * 4);
    for (let i = 0; i < NT; i++) a.set([0, i / NT, r(), r()], i * 4);
    for (let i = 0; i < NR; i++) a.set([1, r(), r(), r()], (NT + i) * 4);
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + /* glsl */ `
        attribute vec4 aS; uniform float uShift, uPxS;
        varying vec3 vC; varying float vB;
        void main(){
          const float T0 = 48.15, T1 = 48.78;
          vec2 q; float I; vec3 c = vec3(1.0, 0.36, 0.14);
          if (aS.x < 0.5){
            float p = clamp((uTime - T0) / (T1 - T0), 0.0, 1.0);
            float headY = mix(1.15, ${hy.toFixed(4)} + ${HR.toFixed(4)}, p * p);
            q = vec2(${hx.toFixed(4)} + (aS.z - 0.5) * 0.006 * aS.y, headY + aS.y * (0.12 + 0.5 * p));
            I = step(T0, uTime) * step(uTime, T1 + 0.03) * exp(-aS.y * 5.0) * 3.2;
            c = mix(vec3(1.0, 0.85, 0.75), c, smoothstep(0.0, 0.15, aS.y));
          } else {
            float dt = uTime - T1;
            float sp = 0.4 + 1.2 * aS.z;
            float rad = ${HR.toFixed(4)} * (1.0 + dt * 5.0 * sp) ;
            float ang = aS.y * 6.2831853;
            q = vec2(${hx.toFixed(4)}, ${hy.toFixed(4)}) + rad * vec2(cos(ang), sin(ang)) - vec2(0.0, 0.25 * dt * dt);
            I = step(0.0, dt) * exp(-dt * 2.6) * (0.4 + 1.2 * aS.w) * 1.3;
          }
          q.y -= uShift;
          vC = c * I;
          gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
          gl_PointSize = (2.2 + 1.6 * aS.w) * uPxS; vB = 0.0;
        }`,
    }));
    const g = pts([['aS', a, 4], ['position', new Float32Array(N * 3), 3]]);
    this.drop = new THREE.Points(g, m);
    this.drop.frustumCulled = false;
    this.front.add(this.drop);
  }

  makeBuildings(r) {
    const A = this.A, gy = this.groundY;
    const out = [];
    const layer = (near, x0, x1) => {
      let x = x0;
      while (x < x1) {
        const w = near ? 0.09 + 0.17 * r() : 0.07 + 0.12 * r();
        const cen = Math.abs(x + w / 2) / A;
        let h = near ? 0.12 + 0.52 * Math.pow(r(), 1.4) : 0.2 + 0.45 * r();
        h *= near ? 1.0 - 0.35 * cen : 1.0 - 0.2 * cen;
        if (this.portrait) h *= near ? 1.35 : 1.25;
        const top = gy + h;
        out.push({ near, x0: x, x1: x + w, top, ant: r() < 0.25 ? 0.03 + 0.08 * r() : 0, step: r() < 0.35 ? 0.3 + 0.3 * r() : 0 });
        x += w + (near ? 0.004 + 0.02 * r() : 0.01 * r());
      }
    };
    layer(false, -A - 0.1, A + 0.1);
    layer(true, -A - 0.12, A + 0.12);
    return out;
  }

  toPx(x, y) {
    return [((x / this.A) * 0.5 + 0.5) * this.W, (0.5 - y * 0.5) * this.H];
  }

  buildSilhouette() {
    const { W, H } = this;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const gyPx = this.toPx(0, this.groundY)[1];
    for (const near of [false, true]) {
      c.fillStyle = near ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0.72)';
      for (const b of this.buildings.filter((b) => b.near === near)) {
        const [x0, y0] = this.toPx(b.x0, b.top);
        const [x1] = this.toPx(b.x1, b.top);
        c.fillRect(x0, y0, x1 - x0 + 0.5, H - y0);
        if (b.step) {
          const [sx0, sy0] = this.toPx(b.x0 + (b.x1 - b.x0) * 0.2, b.top + 0.05);
          const [sx1] = this.toPx(b.x1 - (b.x1 - b.x0) * b.step * 0.5, b.top);
          c.fillRect(sx0, sy0, sx1 - sx0, y0 - sy0 + 1);
        }
        if (b.ant) {
          const [ax, ay] = this.toPx((b.x0 + b.x1) / 2, b.top + b.ant + 0.05);
          c.fillRect(ax - 1, ay, Math.max(2, W / 1000), y0 - ay + 1);
        }
      }
    }
    // 地面
    c.fillStyle = 'rgba(0,0,0,1)';
    c.fillRect(0, gyPx, W, H - gyPx);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    this.silU = { tSil: { value: tex }, uSil: { value: 0 }, uShift: this.u.uShift };
    const m = darken(new THREE.ShaderMaterial({
      uniforms: this.silU, vertexShader: VS_QUAD,
      fragmentShader: `uniform sampler2D tSil; uniform float uSil, uShift; varying vec2 vUv;
        void main(){ vec2 uv = vUv + vec2(0.0, uShift * 0.5); float a = uv.y < 0.0 ? 1.0 : texture2D(tSil, uv).a;
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * uSil); }`,
    }));
    const q = new THREE.Mesh(quadGeo(), m);
    q.frustumCulled = false;
    this.sil.add(q);
  }

  buildWindows(r) {
    const list = [];
    for (const b of this.buildings) {
      const cols = Math.max(2, Math.floor((b.x1 - b.x0) / 0.022));
      const rows = Math.max(2, Math.floor((b.top - this.groundY) / 0.03));
      for (let i = 0; i < cols; i++)
        for (let j = 1; j < rows; j++) {
          if (r() > (b.near ? 0.34 : 0.24)) continue;
          const x = b.x0 + ((i + 0.5) / cols) * (b.x1 - b.x0);
          const y = this.groundY + (j / rows) * (b.top - this.groundY);
          list.push([x, y, b.near ? 1 : 0.5, r()]);
        }
    }
    const N = list.length;
    const p = new Float32Array(N * 3), s = new Float32Array(N * 4);
    list.forEach(([x, y, k, q], i) => {
      p.set([x, y, 0], i * 3);
      s.set([k, q, r(), r()], i * 4);
    });
    const A = this.A;
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + /* glsl */ `
        attribute vec4 aSeed; uniform float uWin, uShift, uPxS, uOff; uniform vec2 uOffC;
        varying vec3 vC; varying float vB;
        void main(){
          vec2 q = position.xy - vec2(0.0, uShift);
          float on = step(aSeed.y, uWin);
          float off = 1.0 - smoothstep(0.0, 0.1, uOff * 1.3 - length(q - uOffC) * 0.25);
          vec3 c = mix(vec3(1.0, 0.62, 0.32), vec3(0.75, 0.8, 1.0), step(0.75, aSeed.z));
          vC = c * on * off * aSeed.x * (0.32 + 0.45 * aSeed.w);
          gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
          gl_PointSize = (2.4 + 1.4 * aSeed.x) * uPxS; vB = 0.0;
        }`,
    }));
    this.windows = new THREE.Points(pts([['position', p, 3], ['aSeed', s, 4]]), m);
    this.windows.frustumCulled = false;
    this.front.add(this.windows);
  }

  buildSigns(r) {
    const A = this.A, gy = this.groundY;
    const signs = [];
    const step = 0.0026 * (1080 / this.H) * 1.0;
    const add = (poly, col, near, closed = false) => signs.push({ poly, col, near, closed });
    const colPick = () => {
      const q = r();
      return q < 0.62 ? 'Ne' : q < 0.78 ? 'Ar' : q < 0.9 ? 'C' : 'H';
    };
    for (const b of this.buildings) {
      const w = b.x1 - b.x0, h = b.top - gy;
      if (!b.near && r() < 0.3) continue;
      const nS = b.near ? 2 + (r() < 0.5 ? 1 : 0) : 1;
      for (let k = 0; k < nS; k++) {
        const type = r();
        const col = colPick();
        const cx = b.x0 + w * (0.3 + 0.4 * r());
        if (type < 0.32) {
          // 竖排招牌：竖长方形边框 + 中间几道横杠
          const sw = 0.026 + 0.022 * r(), sh = Math.min(h * 0.7, 0.11 + 0.18 * r());
          const y0 = gy + h * (0.15 + 0.5 * r() * (1 - sh / h));
          add([[cx - sw / 2, y0], [cx + sw / 2, y0], [cx + sw / 2, y0 + sh], [cx - sw / 2, y0 + sh]], col, b.near, true);
          const nb = 2 + Math.floor(r() * 3);
          for (let j = 0; j < nb; j++) {
            const yy = y0 + sh * ((j + 0.6) / (nb + 0.2));
            add([[cx - sw * 0.3, yy], [cx + sw * 0.3, yy]], col, b.near);
          }
        } else if (type < 0.5) {
          // 圆环
          const rr = 0.022 + 0.026 * r();
          const cy = gy + h * (0.35 + 0.5 * r());
          if (cy + rr > b.top - 0.01) continue;
          const poly = [];
          for (let j = 0; j <= 48; j++) poly.push([cx + rr * Math.cos((j / 48) * Math.PI * 2), cy + rr * Math.sin((j / 48) * Math.PI * 2)]);
          add(poly, col, b.near);
        } else if (type < 0.7) {
          // 屋顶轮廓线
          add([[b.x0 + 0.004, b.top - 0.006], [b.x1 - 0.004, b.top - 0.006]], col, b.near);
          if (r() < 0.5) add([[b.x0 + 0.004, b.top - 0.006], [b.x0 + 0.004, b.top - Math.min(h * 0.4, 0.12)]], col, b.near);
        } else if (type < 0.85) {
          // 箭头 / 折线
          const y = gy + h * (0.2 + 0.5 * r());
          const sw = Math.min(w * 0.7, 0.05);
          add([[cx - sw / 2, y], [cx, y + 0.014], [cx + sw / 2, y], [cx, y - 0.014], [cx - sw / 2, y]], col, b.near);
        } else {
          // 店招：横长方形
          const sw = Math.min(w * 0.8, 0.07 + 0.05 * r()), sh = 0.022 + 0.01 * r();
          const y0 = gy + 0.02 + 0.06 * r();
          add([[cx - sw / 2, y0], [cx + sw / 2, y0], [cx + sw / 2, y0 + sh], [cx - sw / 2, y0 + sh]], col, b.near, true);
        }
      }
    }
    // 主角招牌：正中的一盏（第一盏被点亮）
    const hx = 0.0, hy = gy + (this.portrait ? 0.3 : 0.24);
    const HR = this.portrait ? 0.085 : 0.072;
    const ring = (rad, cx, cy, a0 = 0, a1 = Math.PI * 2, n = 96) => {
      const o = [];
      for (let j = 0; j <= n; j++) { const a = a0 + (a1 - a0) * (j / n); o.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
      return o;
    };
    signs.push({ poly: ring(HR, hx, hy), col: 'Ne', near: true, hero: true });
    // 环内一个霓虹问号：弧 + 竖笔 + 圆点
    const q = HR * 0.36;
    const arc = ring(q, hx, hy + q * 0.55, Math.PI * 0.95, -Math.PI * 0.45, 40);
    const last = arc[arc.length - 1];
    signs.push({ poly: [...arc, [hx, last[1] - q * 0.25], [hx, hy - q * 0.75]], col: 'Ne', near: true, hero: true });
    signs.push({ poly: ring(q * 0.12, hx, hy - q * 1.35, 0, Math.PI * 2, 16), col: 'Ne', near: true, hero: true });
    signs.push({ poly: [[hx, hy - HR], [hx, gy + 0.02]], col: 'Ne', near: true, hero: true });
    this.hero = { x: hx, y: hy, r: HR };
    // 点亮顺序：离主角越近越早；时间卡在 50–56 s 的大鼓上
    const hits = this.music.list('hit').filter((e) => e.t >= 49.9 && e.t < 56.2).map((e) => e.t);
    signs.forEach((s) => {
      const c = s.poly.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]).map((v) => v / s.poly.length);
      s.c = c;
      s.d = Math.hypot(c[0] - hx, (c[1] - hy) * 1.5);
    });
    const order = signs.filter((s) => !s.hero).sort((a, b) => a.d - b.d);
    order.forEach((s, i) => {
      const k = Math.floor((i / order.length) * hits.length);
      s.t0 = (hits[Math.min(k, hits.length - 1)] || 52) + 0.02 * r();
    });
    signs.filter((s) => s.hero).forEach((s) => (s.t0 = 48.78));
    this.signs = signs;
    // 采样成点
    const P = [], S = [];
    signs.forEach((s, si) => {
      const segs = s.closed ? [...s.poly, s.poly[0]] : s.poly;
      const c = EL[s.col].body;
      for (let i = 0; i + 1 < segs.length; i++) {
        const [x0, y0] = segs[i], [x1, y1] = segs[i + 1];
        const L = Math.hypot(x1 - x0, y1 - y0);
        const n = Math.max(2, Math.ceil(L / step));
        for (let j = 0; j < n; j++) {
          const t = j / n;
          P.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s.t0);
          S.push(c[0], c[1], c[2], s.near ? 1 : 0.55, si * 0.6180339 % 1, s.hero ? 1 : 0);
        }
      }
    });
    const N = P.length / 3;
    const s6 = new Float32Array(S);
    const col = new Float32Array(N * 3), par = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      col.set(s6.subarray(i * 6, i * 6 + 3), i * 3);
      par.set(s6.subarray(i * 6 + 3, i * 6 + 6), i * 3);
    }
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + /* glsl */ `
        attribute vec3 aCol; attribute vec3 aPar; uniform float uShift, uPxS, uSignG, uPulse, uOff, uTintI; uniform vec2 uOffC; uniform vec3 uTint;
        varying vec3 vC; varying float vB;
        void main(){
          vec2 q = position.xy - vec2(0.0, uShift);
          float t0 = position.z;
          float dt = uTime - t0;
          // 点亮时的闪烁（霓虹灯启辉），之后稳定并带轻微电流抖动
          float fl = 1.0;
          if (dt < 0.32){
            float h = hash11(floor(dt * 40.0) + aPar.y * 97.0);
            fl = step(0.45, h) * (0.4 + 0.6 * h);
          }
          float on = step(0.0, dt);
          float buzz = 0.92 + 0.08 * sin(uTime * 50.0 + aPar.y * 40.0);
          float boot = 1.0 + 2.5 * exp(-max(dt, 0.0) * 5.0) * on;
          float off = 1.0 - smoothstep(0.0, 0.1, uOff * 1.3 - length(q - uOffC) * 0.25);
          float I = on * fl * buzz * boot * aPar.x * uSignG * (1.0 + 0.8 * uPulse) * off * (aPar.z > 0.5 ? 1.5 : 1.0);
          vec3 c = mix(aCol, uTint, uTintI * 0.45);
          vC = c * I * 2.0;
          gl_Position = vec4(q.x / ${this.A.toFixed(5)}, q.y, 0.0, 1.0);
          gl_PointSize = (aPar.x > 0.8 ? 3.6 : 2.6) * uPxS; vB = 0.0;
        }`,
    }));
    this.signPts = new THREE.Points(pts([['position', new Float32Array(P), 3], ['aCol', col, 3], ['aPar', par, 3]]), m);
    this.signPts.frustumCulled = false;
    this.front.add(this.signPts);
  }

  // 光网：从招牌升向天空的弧线 + 天上的节点，节点按钟琴音逐层点亮
  buildNetwork(r) {
    const A = this.A;
    const stars = this.music.list('star').filter((e) => e.t >= 55.9 && e.t < 60.0);
    const L = 4;
    const nodes = [];
    for (let l = 0; l < L; l++) {
      const n = this.portrait ? 4 + l : 6 + l * 2;
      for (let k = 0; k < n; k++) {
        const x = (-A * 0.9) + (2 * A * 0.9) * ((k + 0.5 + (r() - 0.5) * 0.6) / n);
        const y = this.groundY + 0.55 + l * (this.portrait ? 0.26 : 0.22) + (r() - 0.5) * 0.08;
        nodes.push({ x, y, l });
      }
    }
    const signs = this.signs.filter((s) => s.near);
    const edges = [];
    // 第 0 层连到最近的招牌；其余层连到下一层最近的两个节点
    nodes.forEach((nd, i) => {
      if (nd.l === 0) {
        const s = signs.reduce((b, s) => (Math.hypot(s.c[0] - nd.x, s.c[1] - nd.y) < Math.hypot(b.c[0] - nd.x, b.c[1] - nd.y) ? s : b), signs[0]);
        edges.push({ a: [s.c[0], s.c[1]], b: [nd.x, nd.y], l: 0 });
      } else {
        const below = nodes.filter((m) => m.l === nd.l - 1).sort((a, b) => Math.abs(a.x - nd.x) - Math.abs(b.x - nd.x)).slice(0, 2);
        below.forEach((m) => edges.push({ a: [m.x, m.y], b: [nd.x, nd.y], l: nd.l }));
      }
    });
    // 同层相邻节点
    for (let l = 1; l < L; l++) {
      const ls = nodes.filter((n) => n.l === l).sort((a, b) => a.x - b.x);
      for (let k = 0; k + 1 < ls.length; k++) if (r() < 0.6) edges.push({ a: [ls[k].x, ls[k].y], b: [ls[k + 1].x, ls[k + 1].y], l });
    }
    // 每层的点亮时刻（按钟琴音）
    const per = Math.max(1, Math.floor(stars.length / L));
    const lt = (l) => (stars[Math.min(stars.length - 1, l * per)] || { t: 56 + l }).t;
    const P = [], S = [];
    const step = 0.0035;
    edges.forEach((e, ei) => {
      const t0 = lt(e.l);
      const [x0, y0] = e.a, [x1, y1] = e.b;
      const mx = (x0 + x1) / 2 + (y1 - y0) * 0.12, my = (y0 + y1) / 2 + Math.abs(x1 - x0) * 0.12;
      const len = Math.hypot(x1 - x0, y1 - y0) * 1.1;
      const n = Math.max(4, Math.ceil(len / step));
      const ci = ORDER[ei % 4 === 0 ? 2 : 3];
      const c = EL[ci].body;
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1;
        const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1;
        P.push(x, y, t0);
        S.push(t, c[0], c[1], c[2]);
      }
    });
    nodes.forEach((nd) => {
      for (let j = 0; j < 30; j++) {
        P.push(nd.x, nd.y, lt(nd.l) + 0.35);
        S.push(2.0, 1, 0.75, 0.55);
      }
    });
    this.nodes = nodes;
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + /* glsl */ `
        attribute vec4 aS; uniform float uShift, uPxS, uNet, uPulse, uOff; uniform vec2 uOffC;
        varying vec3 vC; varying float vB;
        void main(){
          vec2 q = position.xy - vec2(0.0, uShift);
          float t0 = position.z;
          float prog = clamp((uTime - t0) / 0.45, 0.0, 1.0);
          float I;
          float sz;
          if (aS.x > 1.5){
            float dt = uTime - t0;
            I = step(0.0, dt) * (1.0 + 3.0 * exp(-max(dt, 0.0) * 4.0)) * 0.9;
            sz = 5.0;
          } else {
            float head = exp(-pow((prog - aS.x) * 12.0, 2.0)) * (1.0 - prog) * 3.0 * step(t0, uTime);
            I = step(aS.x, prog) * 0.4 + head;
            sz = 1.8;
          }
          float off = 1.0 - smoothstep(0.0, 0.1, uOff * 1.3 - length(q - uOffC) * 0.25);
          vC = aS.yzw * I * uNet * (1.0 + uPulse) * off;
          gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
          gl_PointSize = sz * uPxS; vB = 0.0;
        }`,
    }));
    this.net = new THREE.Points(pts([['position', new Float32Array(P), 3], ['aS', new Float32Array(S), 4]]), m);
    this.net.frustumCulled = false;
    this.back.add(this.net);
  }
}

// ================================================================== 片尾霓虹灯牌：GEMINI 4（淡紫白）/ NEON（橙红），逐字母启辉
export class Sign {
  constructor(G, W, H) {
    this.W = W;
    this.H = H;
    this.A = W / H;
    this.portrait = H > W;
    const A = this.A;
    this.cam = new THREE.OrthographicCamera(-A, A, 1, -1, -1, 1);
    this.scene = new THREE.Scene();
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const big = this.portrait ? Math.round(W * 0.23) : Math.round(H * 0.25);
    const small = Math.round(big * 0.36);
    const cy = this.portrait ? H * 0.4 : H * 0.42;
    this.rows = [
      { text: 'GEMINI 4', size: small, y: cy - big * 0.72, col: [0.78, 0.66, 1.0], track: 0.32 },
      { text: 'NEON', size: big, y: cy + big * 0.1, col: EL.Ne.body, track: 0.08 },
    ];
    const P = [], S = [];
    let letter = 0;
    this.letterRow = [];
    const r = rng(9);
    this.rows.forEach((row, ri) => {
      c.clearRect(0, 0, W, H);
      c.font = `700 ${row.size}px ${EN_FONT}, serif`;
      const chars = [...row.text];
      const ws = chars.map((ch) => c.measureText(ch).width);
      const tw = ws.reduce((a, b) => a + b, 0) + row.size * row.track * (chars.length - 1);
      let x = W / 2 - tw / 2;
      const boxes = [];
      chars.forEach((ch, i) => {
        if (ch !== ' ') {
          c.clearRect(0, 0, W, H);
          c.lineWidth = Math.max(2, row.size * 0.05);
          c.lineJoin = 'round';
          c.strokeStyle = '#fff';
          c.strokeText(ch, x + ws[i] / 2, row.y);
          const x0 = Math.max(0, Math.floor(x - row.size * 0.2)), x1 = Math.min(W, Math.ceil(x + ws[i] + row.size * 0.2));
          const y0 = Math.max(0, Math.floor(row.y - row.size * 0.8)), y1 = Math.min(H, Math.ceil(row.y + row.size * 0.8));
          const img = c.getImageData(x0, y0, x1 - x0, y1 - y0).data;
          const st = Math.max(1, Math.round(row.size / 160));
          for (let yy = 0; yy < y1 - y0; yy += st)
            for (let xx = 0; xx < x1 - x0; xx += st) {
              const a = img[(yy * (x1 - x0) + xx) * 4 + 3];
              if (a > 100) {
                const px = x0 + xx + (r() - 0.5) * st, py = y0 + yy + (r() - 0.5) * st;
                P.push(((px / W) * 2 - 1) * A, 1 - (py / H) * 2, letter);
                S.push(row.col[0], row.col[1], row.col[2], r());
              }
            }
          this.letterRow.push(ri);
          letter++;
        }
        x += ws[i] + row.size * row.track;
      });
    });
    this.nLetters = letter;
    this.u = Object.assign({}, G, {
      uLet: { value: new Array(16).fill(0) }, uGlass: { value: 0 }, uPxS: { value: Math.min(W, H) / 1080 }, uG: { value: 1 },
    });
    const m = additive(new THREE.ShaderMaterial({
      uniforms: this.u, fragmentShader: POINTFRAG, vertexShader: COMMON + /* glsl */ `
        attribute vec4 aS; uniform float uLet[16]; uniform float uGlass, uPxS, uG;
        varying vec3 vC; varying float vB;
        void main(){
          int k = int(position.z + 0.5);
          float I = uLet[k];
          float buzz = 0.94 + 0.06 * sin(uTime * 60.0 + position.z * 2.0);
          vC = aS.xyz * I * buzz * uG * 1.7 + vec3(0.35, 0.33, 0.36) * uGlass * 0.05;
          gl_Position = vec4(position.x / ${A.toFixed(5)}, position.y, 0.0, 1.0);
          gl_PointSize = (2.8 + 0.9 * aS.w) * uPxS; vB = 0.0;
        }`,
    }));
    this.obj = new THREE.Points(pts([['position', new Float32Array(P), 3], ['aS', new Float32Array(S), 4]]), m);
    this.obj.frustumCulled = false;
    this.scene.add(this.obj);
  }

  // 逐字母启辉：每个字母在 tOn 之前若干次短促闪烁，之后常亮
  setLetters(T, tOn, steady = 1) {
    const L = this.u.uLet.value;
    for (let i = 0; i < 16; i++) {
      if (i >= this.nLetters) { L[i] = 0; continue; }
      const t0 = tOn[i];
      const dt = T - t0;
      let v = 0;
      if (dt >= 0) v = steady * (1 + 1.2 * Math.exp(-dt / 0.18));
      else if (dt > -0.5) {
        const h = Math.sin((Math.floor(T * 32) + i * 13) * 12.9898) * 43758.5453;
        const f = h - Math.floor(h);
        v = f > 0.62 ? 0.5 + 0.8 * f : 0;
      }
      L[i] = v;
    }
  }
}
