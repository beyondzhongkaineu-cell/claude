// 三维粒子系统（彩色版）：尘埃、火焰（本生灯）、放电管（玻璃 + 等离子体 + 电极）、电弧、管内微观世界、
// 爆发冲击波、等离子球（橙红放电丝）、光晕精灵
// 规则：每个粒子的位置都是时间 T 的纯函数（不累积状态），可任意定格、分段并行渲染
import * as THREE from 'three';
import { COMMON, BEAMS, LIGHTS, POINTSIZE, POINTFRAG, LINEFRAG, additive, darken } from './glsl.js';
import { rng } from './util.js';

function attr(geo, name, arr, size) {
  geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
}

function pointsAndLines(N, fill, withLines = true) {
  const r = rng(fill.seed || 1);
  const per = fill.attrs;
  const gp = new THREE.BufferGeometry();
  const gl = withLines ? new THREE.BufferGeometry() : null;
  for (const a of per) {
    const ap = new Float32Array(N * a.size);
    for (let i = 0; i < N; i++) {
      const v = a.gen(i, r);
      for (let c = 0; c < a.size; c++) ap[i * a.size + c] = a.size === 1 ? v : v[c];
    }
    attr(gp, a.name, ap, a.size);
    if (gl) {
      const al = new Float32Array(N * 2 * a.size);
      for (let i = 0; i < N; i++)
        for (let e = 0; e < 2; e++)
          for (let c = 0; c < a.size; c++) al[(i * 2 + e) * a.size + c] = ap[i * a.size + c];
      attr(gl, a.name, al, a.size);
    }
  }
  attr(gp, 'position', new Float32Array(N * 3), 3);
  if (gl) {
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) end[i * 2 + 1] = 1;
    attr(gl, 'aEnd', end, 1);
    attr(gl, 'position', new Float32Array(N * 6), 3);
  }
  return { gp, gl };
}

const seed4 = (i, r) => [r(), r(), r(), r()];
const base3 = (i, r) => [r(), r(), r()];
const V3 = (a = [0, 0, 0]) => new THREE.Vector3(a[0], a[1], a[2]);

function mk(uniforms, vs, fs, blend = 'add') {
  const m = new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs });
  return blend === 'add' ? additive(m) : darken(m);
}

// ------------------------------------------------------------------ 尘埃：被光束与彩色点光源照亮
export class Dust {
  constructor(G, N = 60000) {
    this.u = Object.assign({}, G, {
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(14, 9, 14) },
      uDrift: { value: new THREE.Vector3() }, uTurb: { value: 1.0 }, uAmb: { value: 0.02 }, uAmbC: { value: new THREE.Vector3(0.6, 0.62, 0.7) },
      uGain: { value: 1 }, uFall: { value: 0.9 }, uStreak: { value: new THREE.Vector3() }, uStreakGain: { value: 0 }, uSize: { value: 0.03 },
    });
    const { gp, gl } = pointsAndLines(N, { seed: 11, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const VS = (streak) => COMMON + BEAMS + LIGHTS + POINTSIZE + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; ${streak ? 'attribute float aEnd;' : ''}
      uniform vec3 uCenter, uBox, uDrift, uStreak, uAmbC; uniform float uTurb, uAmb, uGain, uStreakGain, uSize, uFall;
      varying vec3 vC; varying float vB;
      void main(){
        vec3 p = aBase * 2.0 * uBox;
        p += uDrift * (0.55 + 0.9 * aSeed.x);
        p += n3v(aBase * 0.6 + vec3(0.0, uTime * 0.004, uTime * 0.003)) * uTurb;
        vec3 lo = uCenter - uBox;
        p = mod(p - lo, 2.0 * uBox) + lo;
        ${streak ? 'p -= aEnd * uStreak * (0.6 + 0.8 * aSeed.y);' : ''}
        vec3 lit = beamLight(p) * uBeamC + pointLights(p, uFall);
        float tw = 0.6 + 0.4 * sin(uTime * (0.6 + 2.2 * aSeed.z) + aSeed.w * 40.0);
        vec3 C = (uAmb * (0.3 + 0.7 * aSeed.z) * uAmbC + lit) * tw * uGain * (0.45 + aSeed.x);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        ${streak ? 'vC = C * uStreakGain * 0.5; vB = 0.0;' : 'float iS, b; gl_PointSize = pointSize(uSize * (0.5 + aSeed.w), -mv.z, iS, b); vC = C * iS; vB = b;'}
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS(false), POINTFRAG));
    this.lines = new THREE.LineSegments(gl, mk(this.u, VS(true), LINEFRAG));
    for (const o of [this.points, this.lines]) o.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v;
    this.lines.visible = v && this.u.uStreakGain.value > 0.001;
  }
}

// ------------------------------------------------------------------ 火焰：本生灯（内焰蓝锥 + 外焰主体 + 火星）
export class Flame {
  constructor(G, seed = 21, N = 7000) {
    this.u = Object.assign({}, G, {
      uPos: { value: new THREE.Vector3() }, uFlameI: { value: 0 }, uScale: { value: 1 }, uWind: { value: 0 }, uRate: { value: 1 },
      uSparkI: { value: 0 }, uConeI: { value: 1 }, uH: { value: 1 }, uW: { value: 1 },
      uBody: { value: new THREE.Vector3(1, 0.5, 0.12) }, uCone: { value: new THREE.Vector3(0.2, 0.4, 1) },
      uTip: { value: new THREE.Vector3(1, 0.3, 0.08) }, uLean: { value: new THREE.Vector3() },
    });
    const { gp } = pointsAndLines(N, { seed, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VSF = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; uniform vec3 uPos, uBody, uCone, uTip, uLean; uniform float uFlameI, uScale, uWind, uRate, uConeI, uH, uW;
      varying vec3 vC; varying float vB;
      void main(){
        bool cone = aSeed.w < 0.22;
        float age = fract(uTime * (0.9 + 0.8 * aSeed.x) * uRate + aSeed.y);
        vec3 off; vec3 col; float I;
        if (cone){
          // 内焰：贴着锥面上升的亮蓝
          float u = age;
          float ang = aSeed.z * 6.2832 + uTime * 0.7;
          float rad = 0.055 * uW * (1.0 - u) * (0.85 + 0.3 * aSeed.x);
          off = vec3(cos(ang) * rad, u * 0.32 * uH, sin(ang) * rad) * uScale;
          col = uCone;
          I = uConeI * (0.5 + 0.9 * u) * smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.85, 1.0, u)) * 1.3;
        } else {
          float ang = aSeed.z * 6.2832 + age * 3.0 * (aSeed.w - 0.5);
          float rad = (0.025 + 0.12 * aSeed.w * aSeed.w) * uW * pow(1.0 - age, 0.7) * (0.6 + 0.8 * smoothstep(0.0, 0.25, age));
          off = vec3(cos(ang) * rad, age * (0.55 + 0.75 * aSeed.x) * uH, sin(ang) * rad) * uScale;
          off.x += uWind * age * age * uScale * 1.4;
          off += uLean * age * age * uScale;
          off += n3v(vec3(aSeed.xy * 3.0, uTime * 0.3 + age * 0.6)) * 0.28 * uScale * age * uW;
          col = mix(mix(uCone, uBody, smoothstep(0.02, 0.22, age)), uTip, smoothstep(0.55, 1.0, age));
          float core = exp(-rad / max(uScale * uW, 0.01) * 14.0);
          I = pow(1.0 - age, 1.2) * (0.3 + 0.7 * aSeed.x) * smoothstep(0.0, 0.05, age) * (0.55 + core);
        }
        vec3 p = uPos + off;
        I *= uFlameI * reflK(p);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize((0.012 + 0.028 * aSeed.w) * uScale * (1.0 - 0.4 * age), -mv.z, iS, b);
        vC = col * I * iS; vB = b;
      }`;
    this.flame = new THREE.Points(gp, mk(this.u, VSF, POINTFRAG));
    const { gl } = pointsAndLines(500, { seed: seed + 1, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] });
    const VSS = COMMON + /* glsl */ `
      attribute vec4 aSeed; attribute float aEnd; uniform vec3 uPos, uTip, uBody; uniform float uScale, uWind, uSparkI, uH;
      varying vec3 vC;
      vec3 sp(float age){
        vec3 dir = normalize(vec3(aSeed.z - 0.5, 0.8 + aSeed.w, aSeed.x - 0.5));
        float spd = (0.4 + 1.4 * aSeed.w) * uScale;
        return uPos + vec3(0.0, 0.5 * uH * uScale, 0.0) + dir * spd * age * 1.4 + vec3(uWind * age * age * 3.0, age * age * 0.6, 0.0) * uScale
               + n3v(vec3(aSeed.yz, age * 0.4)) * 0.4 * age * uScale;
      }
      void main(){
        float age = fract(uTime * (0.25 + 0.3 * aSeed.x) + aSeed.y);
        float a2 = max(age - 0.025, 0.0);
        vec3 p = mix(sp(age), sp(a2), aEnd);
        vC = mix(uBody, uTip, age) * uSparkI * pow(1.0 - age, 2.0) * smoothstep(0.0, 0.04, age) * (0.4 + aSeed.x) * reflK(p);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.sparks = new THREE.LineSegments(gl, mk(this.u, VSS, LINEFRAG));
    for (const o of [this.flame, this.sparks]) o.frustumCulled = false;
  }
  setColors(body, cone, tip) {
    this.u.uBody.value.set(...body);
    this.u.uCone.value.set(...cone);
    this.u.uTip.value.set(...tip);
  }
  set visible(v) {
    this.flame.visible = v && this.u.uFlameI.value > 1e-4;
    this.sparks.visible = v && this.u.uSparkI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 放电管：玻璃（菲涅耳边缘 + 彩色高光）+ 管内等离子体（辉纹）+ 电极
export class Tube {
  constructor(G, seed = 61) {
    this.u = Object.assign({}, G, {
      uPos: { value: new THREE.Vector3() }, uLen: { value: 1.6 }, uRad: { value: 0.09 },
      uPlasmaI: { value: 0 }, uPlasmaC: { value: new THREE.Vector3(1, 0.24, 0.05) }, uStri: { value: 0.35 },
      uGlassI: { value: 1 }, uGlassC: { value: new THREE.Vector3(0.5, 0.5, 0.55) }, uElecI: { value: 0 },
      uElecC: { value: new THREE.Vector3(0.75, 0.85, 1.0) }, uFall: { value: 1.2 },
    });
    const N = 14000;
    const { gp } = pointsAndLines(N, { seed, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VS = COMMON + LIGHTS + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; uniform vec3 uPos, uPlasmaC, uGlassC, uElecC; uniform float uLen, uRad, uPlasmaI, uStri, uGlassI, uElecI, uFall;
      varying vec3 vC; varying float vB;
      void main(){
        float kind = aSeed.w;           // < 0.42 玻璃；< 0.9 等离子体；其余电极
        float hl = uLen * 0.5;
        vec3 p; vec3 C; float sz;
        if (kind < 0.42){
          // 玻璃：圆柱面 + 两端半球
          float a = aSeed.x * 6.2832;
          float y = (aSeed.y * 2.0 - 1.0) * (hl + uRad);
          vec3 n = vec3(cos(a), 0.0, sin(a));
          vec3 q = n * uRad;
          float yc = clamp(y, -hl, hl);
          if (abs(y) > hl){
            float e = (abs(y) - hl) / uRad;
            float s = sqrt(max(1.0 - e * e, 0.0));
            q = n * uRad * s;
            n = normalize(vec3(n.x * s, sign(y) * e, n.z * s));
          }
          p = uPos + vec3(q.x, yc + (abs(y) > hl ? sign(y) * (abs(y) - hl) : 0.0), q.z);
          vec3 v = normalize(cameraPosition - p);
          float fr = pow(1.0 - abs(dot(n, v)), 3.0);
          // 彩色高光：每个点光源在玻璃上的反射
          vec3 spec = vec3(0.0);
          for (int i = 0; i < 6; i++){
            if (uL[i].w <= 0.0001) continue;
            vec3 l = normalize(uL[i].xyz - p);
            float s = pow(max(dot(reflect(-l, n), v), 0.0), 40.0);
            vec3 d = p - uL[i].xyz;
            spec += uLC[i] * uL[i].w * s * 2.5 / (1.0 + dot(d, d) * uFall * 0.4);
          }
          C = uGlassI * ((0.04 + fr) * (uGlassC * 0.35 + pointLights(p, uFall) * 0.6) + spec) + uPlasmaC * uPlasmaI * fr * 0.5;
          sz = 0.006;
        } else if (kind < 0.9){
          // 等离子体：管内正柱区 + 两端负辉区，辉纹缓慢移动
          float rr = uRad * 0.82 * sqrt(aSeed.x);
          float a = aSeed.z * 6.2832;
          float y = (aSeed.y * 2.0 - 1.0) * hl * 0.96;
          p = uPos + vec3(cos(a) * rr, y, sin(a) * rr);
          float yy = (y + hl) / uLen;
          float stri = 1.0 - uStri + uStri * (0.5 + 0.5 * sin(yy * 46.0 - uTime * 6.0));
          float endg = exp(-yy * 18.0) * 1.6 + exp(-(1.0 - yy) * 30.0) * 0.6;
          float fl = 0.85 + 0.15 * n3(vec3(yy * 2.0, uTime * 3.0, aSeed.z));
          C = uPlasmaC * uPlasmaI * (stri + endg) * fl * (0.55 + 0.45 * (1.0 - rr / uRad)) * 0.5;
          sz = 0.014 + 0.02 * aSeed.x;
        } else {
          // 电极：两端的小金属柱
          float top = step(0.95, kind);
          float a = aSeed.x * 6.2832;
          float rr = uRad * 0.28 * sqrt(aSeed.z);
          float y = (top > 0.5 ? 1.0 : -1.0) * (hl - 0.02 - aSeed.y * 0.14);
          p = uPos + vec3(cos(a) * rr, y, sin(a) * rr);
          C = (uElecC * uElecI * 1.4 + uGlassC * 0.06) * (0.6 + 0.4 * aSeed.y);
          sz = 0.008;
        }
        C *= reflK(p);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(sz, -mv.z, iS, b);
        vC = C * iS; vB = b;
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v;
  }
}

// ------------------------------------------------------------------ 电弧：最多 16 道，带 2 条分叉；形状由 CPU 每帧给的种子决定（噼啪跳动）
export class Arcs {
  constructor(G, M = 16, P = 150, FB = 45) {
    this.M = M;
    this.u = Object.assign({}, G, {
      uA: { value: Array.from({ length: M }, () => new THREE.Vector3()) },
      uB: { value: Array.from({ length: M }, () => new THREE.Vector3()) },
      uBP: { value: Array.from({ length: M }, () => new THREE.Vector4()) },   // (强度, 种子, 抖动幅度, 粗细)
      uBC: { value: Array.from({ length: M }, () => new THREE.Vector3(0.7, 0.8, 1)) },
    });
    const per = P + 2 * FB;
    const N = M * per;
    const geo = new THREE.BufferGeometry();
    const a = new Float32Array(N * 4);
    const r = rng(71);
    for (let b = 0; b < M; b++)
      for (let k = 0; k < per; k++) {
        const i = b * per + k;
        const br = k < P ? 0 : k < P + FB ? 1 : 2;
        const t = br === 0 ? k / (P - 1) : (k - P - (br - 1) * FB) / (FB - 1);
        a.set([b, t, br, r()], i * 4);
      }
    attr(geo, 'aB', a, 4);
    attr(geo, 'position', new Float32Array(N * 3), 3);
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aB; uniform vec3 uA[${M}], uB[${M}], uBC[${M}]; uniform vec4 uBP[${M}];
      varying vec3 vC; varying float vB;
      vec3 bolt(vec3 A, vec3 Bp, float t, float sd, float amp, vec3 e1, vec3 e2){
        float L = length(Bp - A);
        vec2 d = vec2(0.0);
        d += n3v(vec3(t * 0.35 + sd, sd * 1.7, 0.1)).xy * 1.0;
        d += n3v(vec3(t * 0.9 + sd * 2.3, sd * 0.3, 0.4)).xy * 0.5;
        d += n3v(vec3(t * 2.4 + sd * 3.1, sd * 0.9, 0.7)).xy * 0.24;
        d += n3v(vec3(t * 6.0 + sd * 1.1, sd * 2.2, 0.85)).xy * 0.1;
        float env = pow(sin(3.14159 * clamp(t, 0.0, 1.0)), 0.6);
        return mix(A, Bp, t) + (e1 * d.x + e2 * d.y) * amp * L * env;
      }
      void main(){
        int b = int(aB.x + 0.5);
        vec4 P = uBP[b];
        vec3 A = uA[b], Bp = uB[b];
        vec3 dir = normalize(Bp - A + 1e-5);
        vec3 e1 = normalize(cross(dir, abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 e2 = cross(dir, e1);
        float t = aB.y;
        vec3 p;
        float I = P.x;
        if (aB.z < 0.5){
          p = bolt(A, Bp, t, P.y, P.z, e1, e2);
          I *= 0.75 + 0.25 * hash11(P.y * 31.0 + t * 7.0);
        } else {
          float tb = 0.2 + 0.55 * hash11(P.y * 13.0 + aB.z * 5.0);
          vec3 S = bolt(A, Bp, tb, P.y, P.z, e1, e2);
          float L = length(Bp - A) * (0.2 + 0.25 * hash11(P.y * 7.0 + aB.z));
          vec3 bd = normalize(dir * 0.7 + (e1 * (hash11(P.y * 3.0 + aB.z) - 0.5) + e2 * (hash11(P.y * 5.0 + aB.z * 2.0) - 0.5)) * 2.2);
          p = bolt(S, S + bd * L, t, P.y + aB.z * 0.37, P.z * 1.2, e1, e2);
          I *= 0.55 * (1.0 - t * 0.7);
        }
        I *= reflK(p);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, bk; gl_PointSize = pointSize(P.w, -mv.z, iS, bk);
        vC = uBC[b] * I * max(iS, 0.25); vB = 0.0;
        if (P.x <= 0.0) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
      }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  add(A, B, I, seed, amp = 0.12, width = 0.02, col = [0.7, 0.8, 1]) {
    if (this.n >= this.M || I <= 0) return;
    const i = this.n++;
    this.u.uA.value[i].set(A.x, A.y, A.z);
    this.u.uB.value[i].set(B.x, B.y, B.z);
    this.u.uBP.value[i].set(I, seed, amp, width);
    this.u.uBC.value[i].set(col[0], col[1], col[2]);
  }
  end() {
    for (let i = this.n; i < this.M; i++) this.u.uBP.value[i].x = 0;
    this.points.visible = this.n > 0;
  }
}

// ------------------------------------------------------------------ 管内微观世界：原子（暗点，被激发时闪出橙红光）+ 电子流（白色拖线）
export class Micro {
  constructor(G) {
    this.u = Object.assign({}, G, {
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(9, 6, 9) },
      uAtomI: { value: 0 }, uExcite: { value: 0 }, uExRate: { value: 6 }, uFlow: { value: 0 }, uSpeed: { value: 12 },
      uNeC: { value: new THREE.Vector3(1, 0.24, 0.05) }, uEC: { value: new THREE.Vector3(0.72, 0.84, 1.0) }, uConv: { value: 0 },
      uConvC: { value: new THREE.Vector3() },
    });
    const { gp } = pointsAndLines(26000, { seed: 81, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VSA = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; uniform vec3 uCenter, uBox, uNeC, uConvC; uniform float uAtomI, uExcite, uExRate, uConv;
      varying vec3 vC; varying float vB;
      void main(){
        vec3 p = aBase * 2.0 * uBox + n3v(aBase * 0.8 + vec3(uTime * 0.02)) * 0.6;
        vec3 lo = uCenter - uBox;
        p = mod(p - lo, 2.0 * uBox) + lo;
        float k = clamp(uConv * (0.8 + 0.4 * aSeed.y), 0.0, 1.0);
        k = k * k * k;
        p = mix(p, uConvC, k * 0.97);
        // 激发：按时间片随机闪光，闪光后指数衰减（发出一颗光子）
        float ph = uTime * uExRate + aSeed.z * 17.0;
        float slot = floor(ph);
        float on = step(hash21(vec2(slot, aSeed.w * 931.0)), uExcite);
        float fl = on * exp(-fract(ph) * 5.0);
        vec3 C = vec3(0.32, 0.36, 0.45) * uAtomI * (0.3 + 0.7 * aSeed.x) + uNeC * fl * 3.2 + uNeC * k * 2.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(0.05 + 0.05 * aSeed.x + fl * 0.12, -mv.z, iS, b);
        vC = C * iS; vB = b;
      }`;
    this.atoms = new THREE.Points(gp, mk(this.u, VSA, POINTFRAG));
    const { gl } = pointsAndLines(3000, { seed: 82, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const VSE = COMMON + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; attribute float aEnd; uniform vec3 uCenter, uBox, uEC; uniform float uFlow, uSpeed;
      varying vec3 vC;
      void main(){
        float sp = uSpeed * (0.7 + 0.6 * aSeed.y);
        vec3 p = aBase * 2.0 * uBox + vec3(uTime * sp, 0.0, 0.0);
        p.yz += n3v(vec3(aBase.yz * 0.5, uTime * 0.2 + aSeed.x)).yz * 0.8;
        vec3 lo = uCenter - uBox;
        p = mod(p - lo, 2.0 * uBox) + lo;
        p.x -= aEnd * sp * 0.045;
        float vis = step(aSeed.x, uFlow);
        vC = uEC * vis * (0.5 + aSeed.z) * 0.9;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.electrons = new THREE.LineSegments(gl, mk(this.u, VSE, LINEFRAG));
    for (const o of [this.atoms, this.electrons]) o.frustumCulled = false;
  }
  set visible(v) {
    this.atoms.visible = v;
    this.electrons.visible = v && this.u.uFlow.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 爆发：球壳冲击波 + 面向镜头的光环（彩色）
export class Burst {
  constructor(G, seed = 41, N = 50000) {
    this.u = Object.assign({}, G, {
      uC: { value: new THREE.Vector3() }, uT0: { value: 1e9 }, uI: { value: 1 }, uRingI: { value: 1 }, uRingR: { value: 22 },
      uRight: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uSpeed: { value: 1 },
      uCol: { value: new THREE.Vector3(1, 0.24, 0.05) }, uCol2: { value: new THREE.Vector3(1, 0.6, 0.3) },
    });
    const dir = (i, r) => {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      return [s * Math.cos(a), s * Math.sin(a), z];
    };
    const { gp, gl } = pointsAndLines(N, { seed, attrs: [{ name: 'aDir', size: 3, gen: dir }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const POS = /* glsl */ `
      uniform vec3 uC, uRight, uUp, uCol, uCol2; uniform float uT0, uI, uRingI, uRingR, uSpeed;
      vec3 shell(float tau){
        float v = mix(2.5, 30.0, pow(aSeed.x, 2.2)) * uSpeed;
        float k = 1.5 + 2.2 * aSeed.y;
        float r = v * (1.0 - exp(-tau * k)) / k;
        return uC + aDir * r + vec3(0.0, 0.35 * tau * tau * (0.3 + aSeed.z), 0.0) + n3v(aDir * 0.35 + tau * 0.08) * r * 0.3;
      }`;
    const VSP = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; varying vec3 vC; varying float vB;
      ${POS}
      void main(){
        float tau = uTime - uT0;
        bool ring = aSeed.w < 0.22;
        vec3 p;
        float I;
        if (ring){
          float th = aSeed.z * 6.2832;
          float R = uRingR * uSpeed * (1.0 - exp(-max(tau, 0.0) * (2.6 + aSeed.x))) * (0.93 + 0.14 * aSeed.y);
          p = uC + (cos(th) * uRight + sin(th) * uUp) * R + n3v(aDir * 0.5 + tau * 0.1) * 0.6;
          I = uRingI * exp(-max(tau, 0.0) * 2.0) * 1.4;
        } else {
          p = shell(max(tau, 0.0));
          I = uI * (0.25 + 0.75 * aSeed.z) * exp(-max(tau, 0.0) * (0.45 + 1.2 * aSeed.y));
        }
        if (tau < 0.0) I = 0.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(0.035 + 0.05 * aSeed.y, -mv.z, iS, b);
        vC = mix(uCol, uCol2, aSeed.z * aSeed.z) * I * iS; vB = b;
      }`;
    const VSL = COMMON + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; attribute float aEnd; varying vec3 vC;
      ${POS}
      void main(){
        float tau = uTime - uT0;
        float t2 = max(tau - 0.05 - 0.05 * aSeed.y, 0.0);
        vec3 p = mix(shell(max(tau, 0.0)), shell(t2), aEnd);
        float I = (tau < 0.0 || aSeed.w < 0.22) ? 0.0 : uI * 0.55 * (0.2 + 0.8 * aSeed.z) * exp(-max(tau, 0.0) * (0.8 + 1.6 * aSeed.y));
        vC = mix(uCol, uCol2, aSeed.z) * I;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VSP, POINTFRAG));
    this.lines = new THREE.LineSegments(gl, mk(this.u, VSL, LINEFRAG));
    for (const o of [this.points, this.lines]) o.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v;
    this.lines.visible = v;
  }
}

// ------------------------------------------------------------------ 等离子球：从核心放射的橙红放电丝（末端分叉）+ 光鞘；鼓点让光波沿丝向外传
export class Plasma {
  constructor(G, F = 60, P = 220, FB = 55, seed = 91) {
    this.F = F;
    this.u = Object.assign({}, G, {
      uC: { value: new THREE.Vector3() }, uR: { value: 6 }, uR0: { value: 0.35 }, uI: { value: 0 }, uCol: { value: new THREE.Vector3(1, 0.24, 0.05) },
      uCore: { value: new THREE.Vector3(1, 0.55, 0.45) }, uHits: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector2(-99, 0)) },
      uWave: { value: 2.2 }, uReach: { value: 1 }, uSheath: { value: 1 }, uBurst: { value: 0 }, uWiggle: { value: 1 },
    });
    const per = P + 2 * FB;
    const sheathK = 2;   // 每个丝点再配 2 个光鞘点
    const N = F * per * (1 + sheathK);
    const geo = new THREE.BufferGeometry();
    const a = new Float32Array(N * 4), s = new Float32Array(N * 4);
    const r = rng(seed);
    const dirs = [];
    for (let f = 0; f < F; f++) {
      // 均匀分布在球面上（黄金角螺旋）+ 少许抖动
      const yy = 1 - (2 * (f + 0.5)) / F;
      const rr = Math.sqrt(1 - yy * yy);
      const th = f * 2.399963 + r() * 0.3;
      dirs.push([rr * Math.cos(th), yy, rr * Math.sin(th)]);
    }
    let i = 0;
    for (let f = 0; f < F; f++)
      for (let k = 0; k < per; k++) {
        const br = k < P ? 0 : k < P + FB ? 1 : 2;
        const t = br === 0 ? k / (P - 1) : (k - P - (br - 1) * FB) / (FB - 1);
        for (let sh = 0; sh <= sheathK; sh++) {
          a.set([f, t, br, sh], i * 4);
          s.set([dirs[f][0], dirs[f][1], dirs[f][2], r()], i * 4);
          i++;
        }
      }
    attr(geo, 'aF', a, 4);
    attr(geo, 'aD', s, 4);
    attr(geo, 'position', new Float32Array(N * 3), 3);
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aF; attribute vec4 aD; uniform vec3 uC, uCol, uCore; uniform float uR, uR0, uI, uWave, uReach, uSheath, uBurst, uWiggle;
      uniform vec2 uHits[6];
      varying vec3 vC; varying float vB;
      float wave(float s){
        float w = 0.0;
        for (int i = 0; i < 6; i++){
          float dt = uTime - uHits[i].x;
          float d = dt * uWave - s;
          w += uHits[i].y * exp(-d * d / 0.02) * step(0.0, dt) * exp(-dt * 0.9);
        }
        return w;
      }
      vec3 path(float s, float fid, vec3 d0){
        vec3 d = normalize(d0 + 0.55 * n3v(d0 * 0.3 + vec3(uTime * 0.035, fid * 0.013, 0.2)));
        vec3 wob = n3v(vec3(s * 0.9 + fid * 0.071, fid * 0.13, uTime * 0.06)) * 0.9
                 + n3v(vec3(s * 3.5 + fid * 0.21, uTime * 0.45, fid * 0.05)) * 0.22 * uWiggle;
        float R = mix(uR0, uR * uReach, s);
        return uC + normalize(d + wob * s) * R;
      }
      void main(){
        float fid = aF.x, t = aF.y, br = aF.z, sh = aF.w;
        float s = t;
        vec3 p;
        if (br < 0.5){
          p = path(s, fid, aD.xyz);
        } else {
          float sb = 0.62 + 0.12 * hash11(fid * 7.0 + br);
          s = mix(sb, 1.0, t);
          vec3 a0 = path(s, fid, aD.xyz);
          vec3 side = normalize(n3v(vec3(fid * 0.37, br * 0.5, uTime * 0.05)) + 1e-4);
          p = a0 + side * (s - sb) * uR * uReach * 0.5;
        }
        float w = wave(s);
        float fl = 0.65 + 0.35 * n3(vec3(fid * 0.11, uTime * 1.7, 0.3)) * 1.4;
        float I = uI * fl * (0.35 + 0.65 * smoothstep(1.0, 0.25, s)) * (1.0 + 2.4 * w) * (br > 0.5 ? 0.7 : 1.0);
        I *= smoothstep(1.0, 0.9, s) * 0.85 + 0.15;
        vec3 col = mix(uCore, uCol, smoothstep(0.0, 0.35, s));
        float sz = 0.03 + 0.03 * (1.0 - s);
        if (sh > 0.5){
          // 光鞘：在丝周围的柔和散光
          vec3 j = n3v(vec3(aD.w * 13.0, fid * 0.3 + sh, s * 4.0 + uTime * 0.3));
          p += j * (0.15 + 0.45 * s) * uSheath;
          I *= 0.11;
          sz = 0.06 + 0.06 * s;
        }
        // 炸开（转场）：沿径向飞出
        p += normalize(p - uC + 1e-4) * uBurst * (4.0 + 20.0 * s * aD.w);
        I *= 1.0 - uBurst * 0.7;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(sz, -mv.z, iS, b);
        vC = col * I * iS; vB = b;
      }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && this.u.uI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 光晕精灵（世界坐标，彩色）
export class Glows {
  constructor(G, max = 32) {
    this.max = max;
    this.u = Object.assign({}, G);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.par = new Float32Array(max * 2);
    this.col = new Float32Array(max * 3);
    attr(geo, 'position', this.pos, 3);
    attr(geo, 'aPar', this.par, 2);
    attr(geo, 'aCol', this.col, 3);
    for (const k of ['position', 'aPar', 'aCol']) geo.attributes[k].setUsage(THREE.DynamicDrawUsage);
    this.geo = geo;
    const VS = COMMON + /* glsl */ `
      attribute vec2 aPar; attribute vec3 aCol; varying vec3 vC;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = aPar.x * uPx / max(-mv.z, 0.1);
        gl_PointSize = clamp(px, 2.0, 1200.0);
        vC = aCol * aPar.y * (px < 2.0 ? (px * px) / 4.0 : 1.0) * reflK(position);
        if (aPar.y <= 0.0 || mv.z > -0.05) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
      }`;
    const FS = /* glsl */ `varying vec3 vC;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
        float a = exp(-r2 * 60.0) * 1.6 + exp(-r2 * 14.0) * 0.45 + exp(-r2 * 4.0) * 0.12 * (1.0 - r2);
        a *= smoothstep(1.0, 0.8, r2);
        gl_FragColor = vec4(vC * a, 1.0); }`;
    this.obj = new THREE.Points(geo, mk(this.u, VS, FS));
    this.obj.frustumCulled = false;
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  add(p, size, I, c = [1, 1, 1]) {
    if (this.n >= this.max || I <= 0) return;
    const i = this.n++;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.par[i * 2] = size; this.par[i * 2 + 1] = I;
    this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
  }
  end() {
    for (let i = this.n; i < this.max; i++) this.par[i * 2 + 1] = 0;
    for (const k of ['position', 'aPar', 'aCol']) this.geo.attributes[k].needsUpdate = true;
    this.obj.visible = this.n > 0;
  }
}

export { V3 };
