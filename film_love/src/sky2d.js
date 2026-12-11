// 星空段（48–72 s）：屏幕平面上的星空、银河带、连线网络、山脊与人影剪影、人手中的光
// 坐标单位：y ∈ [-1, 1]（下→上），x ∈ [-A, A]，A = 宽 / 高
import * as THREE from 'three';
import { COMMON, POINTFRAG, LINEFRAG, additive, darken } from './glsl.js';
import { rng, sstep, clamp } from './util.js';

const VS_QUAD = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Sky {
  constructor(G, W, H, music) {
    this.W = W;
    this.H = H;
    this.A = W / H;
    this.portrait = H > W;
    this.music = music;
    const A = this.A;
    const r = rng(77);
    this.cam = new THREE.OrthographicCamera(-A, A, 1, -1, -1, 1);
    this.back = new THREE.Scene();   // 星空、银河、网络（在剪影之后）
    this.sil = new THREE.Scene();    // 剪影（变暗）
    this.front = new THREE.Scene();  // 人手中的光、山脊边缘光
    this.u = Object.assign({}, G, {
      uSkyI: { value: 0 }, uStarT: { value: 0 }, uImp: { value: 0 }, uImpC: { value: new THREE.Vector2(0, 0.12) },
      uWaveT: { value: -99 }, uWaveI: { value: 0 }, uPulse: { value: 0 }, uBand: { value: 0 }, uPxS: { value: H / 1080 },
      uNetI: { value: 0 }, uFinal: { value: 0 },
    });
    const U = this.u;
    const SH = /* glsl */ `
      uniform float uSkyI, uImp, uWaveT, uWaveI, uPulse, uBand, uPxS, uNetI, uFinal; uniform vec2 uImpC;
      vec2 imp(vec2 p, float s){
        float k = clamp(uImp * (0.75 + 0.5 * s), 0.0, 1.0);
        k = k * k * k;
        return mix(p, uImpC, k);
      }
      float wave(vec2 p){
        float d = length(p - uImpC) - (uTime - uWaveT) * 1.9;
        return uWaveI * exp(-d * d / 0.012) * step(0.0, uTime - uWaveT);
      }`;

    // ---------- 地平线天光：点亮的人越多，天边越亮（剪影因此显形）
    {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
      this.hzU = { uHz: { value: 0 }, uHero: { value: new THREE.Vector2() }, uHeroG: { value: 0 }, uHzY: { value: this.portrait ? -0.56 : -0.6 } };
      const m = additive(new THREE.ShaderMaterial({
        uniforms: this.hzU, vertexShader: VS_QUAD,
        fragmentShader: `uniform float uHz, uHeroG, uHzY; uniform vec2 uHero; varying vec2 vUv;
          void main(){
            vec2 q = vec2((vUv.x * 2.0 - 1.0) * ${A.toFixed(5)}, vUv.y * 2.0 - 1.0);
            float up = max(q.y - uHzY, 0.0);
            float g = (exp(-up / 0.32) * 0.75 + exp(-up / 1.1) * 0.25) * (0.55 + 0.45 * exp(-q.x * q.x / ${(A * A * 0.9).toFixed(4)}));
            vec2 d = q - uHero;
            float h = exp(-dot(d, d) / 0.06) + 0.35 * exp(-dot(d, d) / 0.5);
            gl_FragColor = vec4(uHz * g + uHeroG * h, 0.0, 0.0, 1.0);
          }`,
      }));
      const q = new THREE.Mesh(geo, m);
      q.frustumCulled = false;
      this.back.add(q);
    }

    // ---------- 背景星：一部分在爆开时就在，其余在 55–60 s 越来越密地点亮
    const NS = this.portrait ? 5200 : 7000;
    {
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(NS * 3), s = new Float32Array(NS * 4);
      for (let i = 0; i < NS; i++) {
        p[i * 3] = (r() * 2 - 1) * (A + 0.05);
        p[i * 3 + 1] = -0.75 + r() * 1.8;
        const early = r() < 0.22;
        const tIgn = early ? 48.2 + r() * 1.5 : 54.5 + 5.5 * Math.pow(r(), 0.7);
        p[i * 3 + 2] = tIgn;
        s[i * 4] = r(); s[i * 4 + 1] = r(); s[i * 4 + 2] = r(); s[i * 4 + 3] = r();
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4));
      const m = additive(new THREE.ShaderMaterial({
        uniforms: U, fragmentShader: POINTFRAG, vertexShader: COMMON + SH + /* glsl */ `
          attribute vec4 aSeed; varying float vI; varying float vB;
          void main(){
            vec2 q = imp(position.xy, aSeed.x);
            float on = smoothstep(position.z, position.z + 0.35, uTime);
            float flash = exp(-max(uTime - position.z, 0.0) * 6.0) * step(position.z, uTime) * 2.0;
            float tw = 0.55 + 0.45 * sin(uTime * (1.0 + 3.0 * aSeed.y) + aSeed.z * 30.0);
            float I = uSkyI * on * (0.08 + 0.5 * pow(aSeed.w, 3.0)) * tw * (1.0 + flash) * (1.0 + uPulse * 1.5 + wave(q) * 3.0);
            I *= 1.0 + uImp * 2.0;
            gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
            float sz = (1.4 + 2.2 * pow(aSeed.w, 4.0)) * uPxS;
            gl_PointSize = max(sz, 1.4);
            vI = I * min(1.0, sz * sz / 2.0); vB = 0.0;
          }`,
      }));
      this.stars = new THREE.Points(g, m);
      this.stars.frustumCulled = false;
      this.back.add(this.stars);
    }

    // ---------- 银河带（极淡的长条星云）
    {
      const NB = 22000;
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(NB * 3), s = new Float32Array(NB * 4);
      const ang = this.portrait ? 1.15 : 0.42;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let i = 0; i < NB; i++) {
        const u = (r() * 2 - 1) * (this.portrait ? 1.3 : 2.1);
        let v = 0;
        for (let k = 0; k < 4; k++) v += r() - 0.5;
        v *= 0.16 * (1 + 0.6 * Math.sin(u * 3.1));
        p[i * 3] = u * ca - v * sa;
        p[i * 3 + 1] = 0.25 + u * sa + v * ca;
        p[i * 3 + 2] = 0;
        s[i * 4] = r(); s[i * 4 + 1] = r(); s[i * 4 + 2] = r(); s[i * 4 + 3] = r();
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4));
      const m = additive(new THREE.ShaderMaterial({
        uniforms: U, fragmentShader: POINTFRAG, vertexShader: COMMON + SH + /* glsl */ `
          attribute vec4 aSeed; varying float vI; varying float vB;
          void main(){
            vec2 q = imp(position.xy, aSeed.x);
            float cl = n3(vec3(position.xy * 0.9, 0.3));
            float I = uBand * uSkyI * (0.02 + 0.07 * aSeed.w * aSeed.w) * (0.4 + 1.4 * cl) * (1.0 + uPulse + wave(q) * 2.0);
            gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
            gl_PointSize = (1.5 + 2.5 * aSeed.y) * uPxS;
            vI = I; vB = 0.0;
          }`,
      }));
      this.band = new THREE.Points(g, m);
      this.band.frustumCulled = false;
      this.back.add(this.band);
    }

    // ---------- 山脊与人影（剪影纹理）+ 边缘光纹理
    this.buildSilhouette(r);

    // ---------- 网络：节点 + 连线，点亮时刻卡在钟琴音符上
    this.buildNetwork(r);
  }

  ridgeY(x, near = true) {
    const A = this.A;
    const base = this.portrait ? -0.56 : -0.6;
    if (!near) return base + 0.13 + 0.06 * Math.sin(x * 2.3 + 1.0) + 0.035 * Math.sin(x * 6.1 + 0.4) + 0.012 * Math.sin(x * 17.0);
    return base + 0.025 * Math.sin(x * 1.7 + 0.3) - 0.05 * Math.pow(Math.abs(x) / A, 2.0) + 0.01 * Math.sin(x * 9.0) + 0.004 * Math.sin(x * 31.0);
  }

  toPx(x, y) {
    return [((x / this.A) * 0.5 + 0.5) * this.W, (0.5 - y * 0.5) * this.H];
  }

  buildSilhouette(r) {
    const { W, H, A } = this;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const rim = document.createElement('canvas');
    rim.width = W; rim.height = H;
    const rc = rim.getContext('2d');
    // 远山（半透明的影）
    c.fillStyle = 'rgba(0,0,0,0.62)';
    c.beginPath();
    c.moveTo(0, H);
    for (let i = 0; i <= 200; i++) {
      const x = -A + (2 * A * i) / 200;
      const [px, py] = this.toPx(x, this.ridgeY(x, false));
      c.lineTo(px, py);
    }
    c.lineTo(W, H);
    c.closePath();
    c.fill();
    // 近处山脊（全黑）
    c.fillStyle = 'rgba(0,0,0,1)';
    c.beginPath();
    c.moveTo(0, H);
    const edge = [];
    for (let i = 0; i <= 300; i++) {
      const x = -A + (2 * A * i) / 300;
      const [px, py] = this.toPx(x, this.ridgeY(x, true));
      edge.push([px, py]);
      c.lineTo(px, py);
    }
    c.lineTo(W, H);
    c.closePath();
    c.fill();
    // 山脊边缘光
    rc.strokeStyle = 'rgba(255,255,255,1)';
    rc.lineWidth = Math.max(1.2, H / 900);
    rc.beginPath();
    edge.forEach(([x, y], i) => (i ? rc.lineTo(x, y + 1) : rc.moveTo(x, y + 1)));
    rc.stroke();

    // 人影：站在山脊上。中间是一对：内侧的手相握，外侧的手各自举着自己的光
    const unitPx = Math.min(W, H);
    const xs = this.portrait ? [-0.45, -0.28, -0.075, 0.075, 0.28, 0.45] : [-1.36, -0.97, -0.56, -0.13, 0.13, 0.56, 0.97, 1.36];
    const heroes = this.portrait ? [2, 3] : [3, 4];
    const poses = this.portrait ? ['reach', 'raise', '', '', 'raise', 'reach'] : ['raise', 'reach', 'raise', '', '', 'raise', 'reach', 'raise'];
    this.figures = [];
    const hh = unitPx * (this.portrait ? 0.112 : 0.12);
    const midX = (xs[heroes[0]] + xs[heroes[1]]) / 2;
    const [midPx] = this.toPx(midX, 0);
    const joinY = this.ridgeY(midX, true);
    const [, joinPy] = this.toPx(midX, joinY);
    xs.forEach((fx, i) => {
      const isHero = heroes.includes(i);
      const h = isHero ? hh * (i === heroes[0] ? 1.04 : 0.97) : unitPx * (this.portrait ? 0.098 : 0.105) * (0.86 + 0.14 * r());
      const fy = this.ridgeY(fx, true);
      const [px, py] = this.toPx(fx, fy);
      const s = fx < midX ? 1 : -1;
      const hand = isHero ? this.drawHero(c, px, py + h * 0.02, h, s, midPx, joinPy - hh * 0.5) : this.drawFigure(c, px, py + h * 0.02, h, s, poses[i]);
      const hx = (hand[0] / W - 0.5) * 2 * A;
      const hy = (0.5 - hand[1] / H) * 2;
      this.figures.push({ x: hx, y: hy, hero: isHero, idx: i, foot: [fx, fy] });
    });
    this.heroIdxs = heroes.map((k) => this.figures.findIndex((f) => f.idx === k));
    this.joinPt = { x: midX, y: (0.5 - (joinPy - hh * 0.5) / H) * 2 };
    this.heroIdx = this.figures.findIndex((f) => f.hero);

    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const rtex = new THREE.CanvasTexture(rim);
    rtex.minFilter = rtex.magFilter = THREE.LinearFilter;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.silU = { tSil: { value: tex }, uSil: { value: 0 }, uShift: { value: 0 } };
    const ms = darken(new THREE.ShaderMaterial({
      uniforms: this.silU, vertexShader: VS_QUAD,
      fragmentShader: `uniform sampler2D tSil; uniform float uSil, uShift; varying vec2 vUv;
        void main(){ vec2 uv = vec2(vUv.x, vUv.y + uShift); float a = uv.y > 1.0 ? 0.0 : texture2D(tSil, uv).a; if (uv.y < 0.0) a = 1.0;
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * uSil); }`,
    }));
    const q = new THREE.Mesh(geo, ms);
    q.frustumCulled = false;
    this.sil.add(q);
    this.rimU = { tRim: { value: rtex }, uRim: { value: 0 }, uShift: this.silU.uShift, uRimC: { value: new THREE.Vector2(0.5, 0.2) } };
    const mr = additive(new THREE.ShaderMaterial({
      uniforms: this.rimU, vertexShader: VS_QUAD,
      fragmentShader: `uniform sampler2D tRim; uniform float uRim; uniform vec2 uRimC; uniform float uShift; varying vec2 vUv;
        void main(){ vec2 uv = vec2(vUv.x, vUv.y + uShift); float a = (uv.y > 1.0 || uv.y < 0.0) ? 0.0 : texture2D(tRim, uv).a;
          float d = length((vUv - uRimC) * vec2(1.6, 1.0));
          gl_FragColor = vec4(a * uRim * (0.25 + 1.4 * exp(-d * d * 8.0)), 0.0, 0.0, 1.0); }`,
    }));
    const q2 = new THREE.Mesh(geo, mr);
    q2.frustumCulled = false;
    this.front.add(q2);

    // 人手中的光（屏幕平面光晕）
    const max = 48;
    const g = new THREE.BufferGeometry();
    this.gPos = new Float32Array(max * 3);
    this.gPar = new Float32Array(max * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.gPos, 3));
    g.setAttribute('aPar', new THREE.BufferAttribute(this.gPar, 2));
    this.gGeo = g;
    this.gMax = max;
    const mg = additive(new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: COMMON + /* glsl */ `
        attribute vec2 aPar; varying float vI; uniform float uPxS;
        void main(){ gl_Position = vec4(position.x / ${A.toFixed(5)}, position.y, 0.0, 1.0); gl_PointSize = aPar.x * uPxS; vI = aPar.y;
          if (aPar.y <= 0.0) gl_Position = vec4(9.0); }`,
      fragmentShader: `varying float vI; void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
        float a = exp(-r2 * 70.0) * 1.8 + exp(-r2 * 16.0) * 0.45 + exp(-r2 * 4.0) * 0.14 * (1.0 - r2);
        gl_FragColor = vec4(vI * a, 0.0, 0.0, 1.0); }`,
    }));
    this.glows = new THREE.Points(g, mg);
    this.glows.frustumCulled = false;
    this.front.add(this.glows);
  }

  // 主角：内侧手伸向中点与对方相握；外侧手高举自己的光
  drawHero(c, fx, fy, h, s, jx, jy) {
    c.fillStyle = '#000';
    c.strokeStyle = '#000';
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.arc(fx + 0.02 * h * s, fy - 0.905 * h, 0.066 * h, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(fx - 0.03 * h, fy - 0.85 * h);
    c.lineTo(fx + 0.035 * h, fy - 0.85 * h);
    c.lineTo(fx + 0.135 * h, fy - 0.79 * h);
    c.quadraticCurveTo(fx + 0.12 * h, fy - 0.6 * h, fx + 0.09 * h, fy - 0.46 * h);
    c.lineTo(fx + 0.105 * h, fy - 0.4 * h);
    c.lineTo(fx - 0.105 * h, fy - 0.4 * h);
    c.lineTo(fx - 0.09 * h, fy - 0.46 * h);
    c.quadraticCurveTo(fx - 0.12 * h, fy - 0.6 * h, fx - 0.135 * h, fy - 0.79 * h);
    c.closePath();
    c.fill();
    c.lineWidth = 0.07 * h;
    c.beginPath();
    c.moveTo(fx - 0.055 * h, fy - 0.42 * h);
    c.lineTo(fx - 0.07 * h, fy - 0.2 * h);
    c.lineTo(fx - 0.075 * h, fy - 0.01 * h);
    c.moveTo(fx + 0.055 * h, fy - 0.42 * h);
    c.lineTo(fx + 0.065 * h, fy - 0.2 * h);
    c.lineTo(fx + 0.085 * h, fy - 0.01 * h);
    c.stroke();
    c.lineWidth = 0.05 * h;
    // 内侧手：肩 → 肘 → 两人之间的中点（相握）
    const sx = fx + 0.115 * h * s, sy = fy - 0.77 * h;
    c.beginPath();
    c.moveTo(sx, sy);
    c.quadraticCurveTo(sx + (jx - sx) * 0.35, sy + 0.2 * h, jx - 0.012 * h * s, jy);
    c.stroke();
    c.beginPath();
    c.arc(jx - 0.01 * h * s, jy, 0.034 * h, 0, Math.PI * 2);
    c.fill();
    // 外侧手：高举
    c.beginPath();
    c.moveTo(fx - 0.115 * h * s, fy - 0.77 * h);
    c.lineTo(fx - 0.18 * h * s, fy - 0.98 * h);
    c.lineTo(fx - 0.2 * h * s, fy - 1.17 * h);
    c.stroke();
    return [fx - 0.2 * h * s, fy - 1.24 * h];
  }

  drawFigure(c, fx, fy, h, s, pose) {
    c.fillStyle = '#000';
    c.strokeStyle = '#000';
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // 头
    c.beginPath();
    c.arc(fx + 0.012 * h * s, fy - 0.905 * h, 0.066 * h, 0, Math.PI * 2);
    c.fill();
    // 颈 + 躯干
    c.beginPath();
    c.moveTo(fx - 0.03 * h, fy - 0.85 * h);
    c.lineTo(fx + 0.035 * h, fy - 0.85 * h);
    c.lineTo(fx + 0.135 * h, fy - 0.79 * h);
    c.quadraticCurveTo(fx + 0.12 * h, fy - 0.6 * h, fx + 0.09 * h, fy - 0.46 * h);
    c.lineTo(fx + 0.105 * h, fy - 0.4 * h);
    c.lineTo(fx - 0.105 * h, fy - 0.4 * h);
    c.lineTo(fx - 0.09 * h, fy - 0.46 * h);
    c.quadraticCurveTo(fx - 0.12 * h, fy - 0.6 * h, fx - 0.135 * h, fy - 0.79 * h);
    c.closePath();
    c.fill();
    // 腿
    c.lineWidth = 0.07 * h;
    c.beginPath();
    c.moveTo(fx - 0.055 * h, fy - 0.42 * h);
    c.lineTo(fx - 0.07 * h, fy - 0.2 * h);
    c.lineTo(fx - 0.075 * h, fy - 0.01 * h);
    c.moveTo(fx + 0.055 * h, fy - 0.42 * h);
    c.lineTo(fx + 0.065 * h, fy - 0.2 * h);
    c.lineTo(fx + 0.085 * h, fy - 0.01 * h);
    c.stroke();
    // 手臂
    c.lineWidth = 0.05 * h;
    c.beginPath();
    c.moveTo(fx - 0.115 * h * s, fy - 0.77 * h);
    c.lineTo(fx - 0.145 * h * s, fy - 0.6 * h);
    c.lineTo(fx - 0.15 * h * s, fy - 0.45 * h);
    c.stroke();
    let hand;
    c.beginPath();
    c.moveTo(fx + 0.115 * h * s, fy - 0.77 * h);
    if (pose === 'raise') {
      c.lineTo(fx + 0.17 * h * s, fy - 0.98 * h);
      c.lineTo(fx + 0.17 * h * s, fy - 1.17 * h);
      hand = [fx + 0.17 * h * s, fy - 1.24 * h];
    } else if (pose === 'reach') {
      c.lineTo(fx + 0.26 * h * s, fy - 0.9 * h);
      c.lineTo(fx + 0.36 * h * s, fy - 1.04 * h);
      hand = [fx + 0.39 * h * s, fy - 1.1 * h];
    } else {
      c.lineTo(fx + 0.2 * h * s, fy - 0.66 * h);
      c.lineTo(fx + 0.27 * h * s, fy - 0.72 * h);
      hand = [fx + 0.31 * h * s, fy - 0.76 * h];
    }
    c.stroke();
    return hand;
  }

  buildNetwork(r) {
    const A = this.A;
    const nodes = [];
    const N = this.portrait ? 150 : 230;
    const minD = this.portrait ? 0.1 : 0.13;
    let tries = 0;
    while (nodes.length < N && tries < 40000) {
      tries++;
      const x = (r() * 2 - 1) * A * 0.96;
      const y = -0.38 + r() * 1.32;
      if (y < this.ridgeY(x, false) + 0.08) continue;
      if (nodes.some((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < minD * minD)) continue;
      nodes.push({ x, y, layer: -1, t: 99, parent: -1 });
    }
    // 近邻连线（每个节点 2–3 条）
    const edges = new Set();
    nodes.forEach((n, i) => {
      const d = nodes.map((m, j) => [j, (m.x - n.x) ** 2 + (m.y - n.y) ** 2]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]);
      const k = 2 + (r() < 0.4 ? 1 : 0);
      for (let q = 0; q < k; q++) {
        const j = d[q][0];
        edges.add(i < j ? `${i}-${j}` : `${j}-${i}`);
      }
    });
    const adj = nodes.map(() => []);
    for (const e of edges) {
      const [a, b] = e.split('-').map(Number);
      adj[a].push(b);
      adj[b].push(a);
    }
    // 每个人影上方最近的节点作为根
    const roots = this.figures.map((f) => {
      let best = -1, bd = 1e9;
      nodes.forEach((n, j) => {
        const d = (n.x - f.x) ** 2 + (n.y - f.y - 0.25) ** 2;
        if (d < bd && !nodes[j].isRoot) { bd = d; best = j; }
      });
      nodes[best].isRoot = true;
      return best;
    });
    // 广度优先分层，层号对应钟琴音符
    const glock = this.music.list('star').map((e) => e.t).filter((t) => t >= 54.2 && t < 60.0);
    const q = [];
    roots.forEach((j) => { nodes[j].layer = 0; q.push(j); });
    while (q.length) {
      const i = q.shift();
      for (const j of adj[i]) if (nodes[j].layer < 0) { nodes[j].layer = nodes[i].layer + 1; nodes[j].parent = i; q.push(j); }
    }
    const maxL = Math.max(...nodes.map((n) => n.layer));
    nodes.forEach((n) => {
      if (n.layer < 0) n.layer = maxL;
      const k = Math.min(glock.length - 1, Math.round((n.layer / Math.max(1, maxL)) * (glock.length - 1)));
      n.t = glock[k];
    });
    this.nodes = nodes;
    this.roots = roots;

    // 节点（点）
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(nodes.length * 3), s = new Float32Array(nodes.length * 4);
    nodes.forEach((n, i) => { p[i * 3] = n.x; p[i * 3 + 1] = n.y; p[i * 3 + 2] = n.t; s.set([r(), r(), r(), r()], i * 4); });
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4));
    const SH = this.shaderHead();
    const mN = additive(new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: COMMON + SH + /* glsl */ `
        attribute vec4 aSeed; varying float vI; varying float vB;
        void main(){
          vec2 q = imp(position.xy, aSeed.x);
          float on = step(position.z, uTime);
          float flash = exp(-max(uTime - position.z, 0.0) * 4.0) * on;
          float tw = 0.75 + 0.25 * sin(uTime * (2.0 + 2.0 * aSeed.y) + aSeed.z * 20.0);
          float I = uNetI * on * (0.55 + 0.45 * aSeed.w) * tw * (1.0 + flash * 3.0) * (1.0 + uPulse * 1.2 + wave(q) * 2.5) * (1.0 + uImp * 1.5);
          gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
          float sz = (5.0 + 5.0 * aSeed.w + flash * 14.0) * uPxS;
          gl_PointSize = sz; vI = I; vB = 0.0;
        }`, fragmentShader: /* glsl */ `varying float vI; varying float vB;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
          float a = exp(-r2 * 30.0) * 1.5 + exp(-r2 * 6.0) * 0.3;
          gl_FragColor = vec4(vI * a, 0.0, 0.0, 1.0); }`,
    }));
    this.nodePts = new THREE.Points(g, mN);
    this.nodePts.frustumCulled = false;
    this.back.add(this.nodePts);

    // 连线：树边沿“父 → 子”生长（从父节点点亮到子节点点亮）；其余边在两端都亮后淡入
    const segs = [];
    for (const e of edges) {
      const [a, b] = e.split('-').map(Number);
      const na = nodes[a], nb = nodes[b];
      if (nb.parent === a) segs.push([na.x, na.y, nb.x, nb.y, na.t - 0.02, nb.t, 1]);
      else if (na.parent === b) segs.push([nb.x, nb.y, na.x, na.y, nb.t - 0.02, na.t, 1]);
      else {
        const t = Math.max(na.t, nb.t);
        segs.push([na.x, na.y, nb.x, nb.y, t + 0.1, t + 0.7, 0.6]);
      }
    }
    // 人影之间沿山脊的光线（链式传递）+ 人影手中光 → 根节点
    const figs = this.figures;
    const H2 = this.heroIdxs;
    const jx = this.joinPt.x;
    const order = figs.map((f, i) => i).filter((i) => !H2.includes(i)).sort((a, b) => Math.abs(figs[a].x - jx) - Math.abs(figs[b].x - jx));
    const taiko = this.music.list('hit').map((e) => e.t).filter((t) => t > 52.3 && t < 55.2);
    const igniteT = new Array(figs.length).fill(0);
    H2.forEach((h) => { igniteT[h] = 49.4; });
    order.forEach((fi, k) => { igniteT[fi] = taiko[Math.min(k, taiko.length - 1)]; });
    this.figT = igniteT;
    order.forEach((fi) => {
      // 从已点亮的最近邻（更靠近主角的一侧）拉线
      const lit = figs.map((f, i) => i).filter((i) => igniteT[i] < igniteT[fi]);
      const src = lit.sort((a, b) => Math.abs(figs[a].x - figs[fi].x) - Math.abs(figs[b].x - figs[fi].x))[0];
      const a = figs[src], b = figs[fi];
      const t0 = Math.max(igniteT[src] + 0.05, igniteT[fi] - 0.6), t1 = igniteT[fi];
      const K = 14;
      for (let k = 0; k < K; k++) {
        const u0 = k / K, u1 = (k + 1) / K;
        const P = (u) => [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u + Math.sin(Math.PI * u) * 0.09];
        const [x0, y0] = P(u0), [x1, y1] = P(u1);
        segs.push([x0, y0, x1, y1, t0 + (t1 - t0) * u0, t0 + (t1 - t0) * u1, 1.2]);
      }
    });
    figs.forEach((f, i) => {
      const n = nodes[roots[i]];
      const t0 = Math.max(igniteT[i] + 0.2, 54.0), t1 = Math.max(n.t, t0 + 0.25);
      n.t = Math.max(n.t, t1);
      segs.push([f.x, f.y, n.x, n.y, t0, t1, 1.1]);
    });
    // 根节点时间可能被推迟，更新节点缓冲
    nodes.forEach((n, i) => { p[i * 3 + 2] = n.t; });
    g.attributes.position.needsUpdate = true;

    const NE = segs.length;
    const lg = new THREE.BufferGeometry();
    const la = new Float32Array(NE * 2 * 4), lt = new Float32Array(NE * 2 * 4);
    segs.forEach((sg, i) => {
      for (let e = 0; e < 2; e++) {
        la.set([sg[0], sg[1], sg[2], sg[3]], (i * 2 + e) * 4);
        lt.set([sg[4], sg[5], sg[6], e], (i * 2 + e) * 4);
      }
    });
    lg.setAttribute('aAB', new THREE.BufferAttribute(la, 4));
    lg.setAttribute('aT', new THREE.BufferAttribute(lt, 4));
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NE * 2 * 3), 3));
    const mL = additive(new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: COMMON + SH + /* glsl */ `
        attribute vec4 aAB; attribute vec4 aT; varying float vI;
        void main(){
          float pr = clamp((uTime - aT.x) / max(aT.y - aT.x, 1e-3), 0.0, 1.0);
          vec2 A0 = imp(aAB.xy, 0.5), B0 = imp(aAB.zw, 0.5);
          vec2 q = mix(A0, mix(A0, B0, pr), aT.w);
          float head = exp(-max(uTime - aT.y, 0.0) * 3.0);
          float I = uNetI * aT.z * step(aT.x, uTime) * (0.22 + 0.9 * head) * (1.0 + uPulse * 1.5 + wave(q) * 3.0) * (1.0 - uImp * 0.3);
          gl_Position = vec4(q.x / ${A.toFixed(5)}, q.y, 0.0, 1.0);
          vI = I;
        }`, fragmentShader: LINEFRAG,
    }));
    this.lines = new THREE.LineSegments(lg, mL);
    this.lines.frustumCulled = false;
    this.back.add(this.lines);
  }

  shaderHead() {
    return /* glsl */ `
      uniform float uSkyI, uImp, uWaveT, uWaveI, uPulse, uBand, uPxS, uNetI; uniform vec2 uImpC;
      vec2 imp(vec2 p, float s){
        float k = clamp(uImp * (0.75 + 0.5 * s), 0.0, 1.0);
        k = k * k * k;
        return mix(p, uImpC, k);
      }
      float wave(vec2 p){
        float d = length(p - uImpC) - (uTime - uWaveT) * 1.9;
        return uWaveI * exp(-d * d / 0.012) * step(0.0, uTime - uWaveT);
      }`;
  }

  // 手中的光与飞行的光点
  setGlows(list) {
    for (let i = 0; i < this.gMax; i++) {
      const g = list[i];
      if (g) {
        this.gPos[i * 3] = g.x; this.gPos[i * 3 + 1] = g.y;
        this.gPar[i * 2] = g.size; this.gPar[i * 2 + 1] = g.I;
      } else this.gPar[i * 2 + 1] = 0;
    }
    this.gGeo.attributes.position.needsUpdate = true;
    this.gGeo.attributes.aPar.needsUpdate = true;
  }
}
