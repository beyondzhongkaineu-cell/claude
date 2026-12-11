// 《相干》新增的粒子系统：干涉光海、光的日冕、轨迹、遮挡（影）
import * as THREE from 'three';
import { COMMON, POINTSIZE, POINTFRAG, LINEFRAG, additive, darken } from './glsl.js';
import { rng } from './util.js';

function mk(uniforms, vs, fs, blend = 'add') {
  const m = new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs });
  return blend === 'add' ? additive(m) : darken(m);
}

// ------------------------------------------------------------------ 干涉光海
// 平面上的粒子：两组连续波（各自的角频率 / 相位）叠加 + 心跳 / 鼓点发出的波圈。
// 亮度 = 瞬时强度 (w1 + w2)² 与时间平均强度 a1² + a2² + 2a1a2·cos(Δφ − kΔr) 的混合；
// 两束光同频时暗纹（节线）静止不动——这就是“相干”；不同频时条纹不停扫过。
export class Sea {
  constructor(G, N = 260000, R = 62) {
    this.u = Object.assign({}, G, {
      uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() },
      uAmp: { value: new THREE.Vector2(1, 1) }, uPh: { value: new THREE.Vector2() }, uK: { value: new THREE.Vector2(2.6, 2.6) },
      uCont: { value: 0.6 }, uI: { value: 1 }, uHeight: { value: 0.12 }, uLight: { value: new THREE.Vector2() },
      uRA: { value: Array.from({ length: 8 }, () => new THREE.Vector2(-99, 0)) },
      uRB: { value: Array.from({ length: 8 }, () => new THREE.Vector2(-99, 0)) },
      uRingC: { value: 8.5 }, uFogD: { value: 42 }, uCam: { value: new THREE.Vector3() }, uSize: { value: 0.05 },
      uAvgW: { value: 0.5 },
    });
    const r = rng(91);
    const geo = new THREE.BufferGeometry();
    const base = new Float32Array(N * 2), seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      // 面积均匀 + 中心略密
      const rr = R * Math.pow(r(), 0.62);
      const a = r() * Math.PI * 2;
      base[i * 2] = Math.cos(a) * rr;
      base[i * 2 + 1] = Math.sin(a) * rr - 2.0;
      seed[i * 4] = r(); seed[i * 4 + 1] = r(); seed[i * 4 + 2] = r(); seed[i * 4 + 3] = r();
    }
    geo.setAttribute('aBase', new THREE.BufferAttribute(base, 2));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec2 aBase; attribute vec4 aSeed;
      uniform vec3 uA, uB, uCam; uniform vec2 uAmp, uPh, uK, uLight; uniform float uCont, uI, uHeight, uRingC, uFogD, uSize, uAvgW;
      uniform vec2 uRA[8]; uniform vec2 uRB[8];
      varying float vI; varying float vB;
      float rings(vec2 R[8], float r){
        float s = 0.0;
        for (int i = 0; i < 8; i++){
          float age = uTime - R[i].x;
          if (age < 0.0 || age > 6.0) continue;
          float d = r - age * uRingC;
          s += R[i].y * exp(-d * d / 0.55) * exp(-age * 0.55) / sqrt(1.0 + r * 0.12);
        }
        return s;
      }
      void main(){
        vec2 xz = aBase + (vec2(aSeed.x, aSeed.y) - 0.5) * 0.05;
        float r1 = length(xz - uA.xz), r2 = length(xz - uB.xz);
        float a1 = uAmp.x / sqrt(1.0 + r1 * 0.18), a2 = uAmp.y / sqrt(1.0 + r2 * 0.18);
        float w1 = a1 * cos(uPh.x - uK.x * r1);
        float w2 = a2 * cos(uPh.y - uK.y * r2);
        float rg = rings(uRA, r1) * step(0.001, uAmp.x) + rings(uRB, r2) * step(0.001, uAmp.y);
        float h = (w1 + w2) * uCont;
        float inst = h * h;
        float avg = 0.5 * (a1 * a1 + a2 * a2 + 2.0 * a1 * a2 * cos((uPh.x - uPh.y) - (uK.x * r1 - uK.y * r2))) * uCont * uCont;
        float I = mix(inst, avg, uAvgW) * 0.55 + rg * rg * 0.9 + rg * 0.25;
        // 光在海面上的倒影光池
        vec2 dA = xz - uA.xz, dB = xz - uB.xz;
        I += uLight.x / (1.0 + dot(dA, dA) * 0.6) * 0.2 + uLight.y / (1.0 + dot(dB, dB) * 0.6) * 0.2;
        I += 0.012;
        vec3 p = vec3(xz.x, (h + rg * 0.8) * uHeight, xz.y);
        float dc = length(p - uCam);
        I *= exp(-dc / uFogD) * uI * (0.55 + 0.9 * aSeed.z) * mix(0.3, 1.0, smoothstep(2.0, 10.0, dc));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(uSize * (0.6 + 0.8 * aSeed.w), -mv.z, iS, b);
        vI = I * iS; vB = b * 0.6;
      }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v;
  }
}

// ------------------------------------------------------------------ 干涉光膜：与光海同一套波动公式的连续发光面
// 粒子负责质感，光膜负责让明暗条纹一眼可读；相位变化超过像素分辨率的远处自动退化为平均亮度（防摩尔纹）。
export class SeaFilm {
  constructor(seaU, R = 64) {
    this.u = Object.assign({}, seaU, { uGain: { value: 0.1 }, uFR: { value: R }, uAvgF: { value: 0.6 } });
    const geo = new THREE.PlaneGeometry(R * 2.2, R * 2.2, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const VS = COMMON + /* glsl */ `
      varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const FS = COMMON + /* glsl */ `
      uniform vec3 uA, uB, uCam; uniform vec2 uAmp, uPh, uK, uLight; uniform float uCont, uI, uRingC, uFogD, uAvgF, uGain, uFR;
      uniform vec2 uRA[8]; uniform vec2 uRB[8];
      varying vec3 vW;
      float aaf(float ph){ return 1.0 - smoothstep(0.7, 2.0, fwidth(ph)); }
      float rings(vec2 R[8], float r){
        float s = 0.0;
        for (int i = 0; i < 8; i++){
          float age = uTime - R[i].x;
          if (age < 0.0 || age > 6.0) continue;
          float d = r - age * uRingC;
          s += R[i].y * exp(-d * d / 0.35) * exp(-age * 0.55) / sqrt(1.0 + r * 0.12);
        }
        return s;
      }
      void main(){
        vec2 xz = vW.xz;
        float r1 = length(xz - uA.xz), r2 = length(xz - uB.xz);
        float a1 = uAmp.x / sqrt(1.0 + r1 * 0.18), a2 = uAmp.y / sqrt(1.0 + r2 * 0.18);
        float q1 = uK.x * r1, q2 = uK.y * r2;
        float p1 = uPh.x - q1, p2 = uPh.y - q2;
        float f1 = aaf(q1), f2 = aaf(q2), fD = aaf(q1 - q2), fS = aaf(q1 + q2);
        // 瞬时强度 (a1 cos p1 + a2 cos p2)²，逐项抗锯齿
        float inst = a1 * a1 * (0.5 + 0.5 * cos(2.0 * p1) * f1) + a2 * a2 * (0.5 + 0.5 * cos(2.0 * p2) * f2)
                   + a1 * a2 * (cos(p1 - p2) * fD + cos(p1 + p2) * fS);
        // 时间平均强度：只剩差频项——同频时条纹静止
        float avg = 0.5 * (a1 * a1 + a2 * a2) + a1 * a2 * cos(p1 - p2) * fD;
        float I = mix(inst, avg, uAvgF) * uCont * uCont;
        I = I * I * 0.55;                         // 提高明暗纹对比
        float rg = rings(uRA, r1) * step(0.001, uAmp.x) + rings(uRB, r2) * step(0.001, uAmp.y);
        I += rg * 0.55 + rg * rg * 0.35;
        vec2 dA = xz - uA.xz, dB = xz - uB.xz;
        I += uLight.x / (1.0 + dot(dA, dA) * 0.9) * 0.18 + uLight.y / (1.0 + dot(dB, dB) * 0.9) * 0.18;
        float dc = length(vW - uCam);
        float edge = 1.0 - smoothstep(uFR * 0.55, uFR, length(xz - vec2(0.0, -2.0)));
        I *= exp(-dc / uFogD) * uI * uGain * edge * mix(0.12, 1.0, smoothstep(3.0, 12.0, dc));   // 近处压暗，给文字留出底
        gl_FragColor = vec4(max(I, 0.0), 0.0, 0.0, 1.0);
      }`;
    this.mesh = new THREE.Mesh(geo, mk(this.u, VS, FS));
    this.mesh.frustumCulled = false;
  }
  set visible(v) {
    this.mesh.visible = v && this.u.uGain.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 光：日冕粒子（球状、缓慢旋转，随心跳膨胀）
export class Orb {
  constructor(G, seedN = 1, N = 3200) {
    this.u = Object.assign({}, G, { uPos: { value: new THREE.Vector3() }, uI: { value: 0 }, uPulse: { value: 0 }, uScale: { value: 1 } });
    const r = rng(100 + seedN);
    const geo = new THREE.BufferGeometry();
    const seed = new Float32Array(N * 4), dir = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      dir.set([s * Math.cos(a), z, s * Math.sin(a)], i * 3);
      seed.set([r(), r(), r(), r()], i * 4);
    }
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; uniform vec3 uPos; uniform float uI, uPulse, uScale;
      varying float vI; varying float vB;
      void main(){
        float rad = (0.03 + 0.62 * pow(aSeed.x, 2.4)) * uScale * (1.0 + 0.55 * uPulse * (0.4 + aSeed.y));
        float sp = uTime * (0.25 + 0.6 * aSeed.z) + aSeed.w * 6.2832;
        vec3 d = aDir;
        float c = cos(sp), s = sin(sp);
        d = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
        d += n3v(vec3(aSeed.xy * 3.0, uTime * 0.2)) * 0.5;
        vec3 p = uPos + normalize(d) * rad;
        float I = uI * exp(-rad / uScale * 3.2) * (0.35 + 0.65 * aSeed.y) * (1.0 + 0.8 * uPulse);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize((0.012 + 0.022 * aSeed.w) * uScale, -mv.z, iS, b);
        vI = I * iS * 0.9; vB = b;
      }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && this.u.uI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 轨迹：每帧由 CPU 按导演函数给出 T − lag 时刻的位置
export class Trail {
  constructor(G, seedN = 1, N = 2400) {
    this.N = N;
    this.u = Object.assign({}, G, { uI: { value: 0 } });
    const r = rng(200 + seedN);
    this.lag = new Float32Array(N);
    this.jit = new Float32Array(N * 3);
    const seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      this.lag[i] = Math.pow(r(), 1.35);
      const a = r() * Math.PI * 2, z = r() * 2 - 1, s = Math.sqrt(1 - z * z), m = 0.02 + 0.16 * Math.pow(r(), 2);
      this.jit.set([s * Math.cos(a) * m, z * m, s * Math.sin(a) * m], i * 3);
      seed.set([r(), r(), r(), r()], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3);
    this.age = new Float32Array(N);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    geo.attributes.aAge.setUsage(THREE.DynamicDrawUsage);
    this.geo = geo;
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute float aAge; attribute vec4 aSeed; uniform float uI; varying float vI; varying float vB;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float I = uI * pow(1.0 - aAge, 1.8) * (0.3 + 0.7 * aSeed.x) * (0.75 + 0.25 * sin(uTime * 9.0 + aSeed.y * 40.0));
        float iS, b; gl_PointSize = pointSize(0.018 + 0.03 * aSeed.z * (1.0 - aAge), -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  update(fn, T, span) {
    for (let i = 0; i < this.N; i++) {
      const lg = this.lag[i] * span;
      const p = fn(T - lg);
      const spread = 1 + this.lag[i] * 4;
      this.pos[i * 3] = p.x + this.jit[i * 3] * spread;
      this.pos[i * 3 + 1] = p.y + this.jit[i * 3 + 1] * spread;
      this.pos[i * 3 + 2] = p.z + this.jit[i * 3 + 2] * spread;
      this.age[i] = this.lag[i];
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
  }
  set visible(v) {
    this.points.visible = v && this.u.uI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 遮挡（影）：前面那束光的“本体”挡住后面那束
export class Occluder {
  constructor(G) {
    this.u = Object.assign({}, G, { uPos: { value: new THREE.Vector3() }, uR: { value: 0.3 }, uA: { value: 0 } });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    const VS = COMMON + /* glsl */ `
      uniform vec3 uPos; uniform float uR; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(uPos, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(2.0 * uR * uPx / max(-mv.z, 0.1), 2.0, 1200.0);
      }`;
    const FS = /* glsl */ `uniform float uA;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q); if (r > 1.0) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, uA * smoothstep(1.0, 0.55, r)); }`;
    this.points = new THREE.Points(geo, mk(this.u, VS, FS, 'dark'));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && this.u.uA.value > 1e-3;
  }
}
