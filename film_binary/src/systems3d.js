// 三维粒子系统：尘埃（光束中的微尘、景深散景）、蓝焰（主角火种）、风暴（灰烬 + 碎光）、爆发冲击波、蓝焰旋涡、光晕精灵
import * as THREE from 'three';
import { COMMON, BEAMS, POINTSIZE, POINTFRAG, LINEFRAG, additive, darken } from './glsl.js';
import { rng } from './util.js';

function attr(geo, name, arr, size) {
  geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
}

function pointsAndLines(N, fill, withLines = true) {
  // 点：每粒子 1 个顶点；线：每粒子 2 个顶点（aEnd = 0 / 1）
  const r = rng(fill.seed || 1);
  const per = fill.attrs; // [{name, size, gen(i, r)}]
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

function mk(uniforms, vs, fs, blend = 'add', defines = {}) {
  const m = new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, defines });
  return blend === 'add' ? additive(m) : darken(m);
}

// ------------------------------------------------------------------ 尘埃
export class Dust {
  constructor(G, N = 70000) {
    this.u = Object.assign({}, G, {
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(22, 15, 22) },
      uDrift: { value: new THREE.Vector3() }, uTurb: { value: 1.2 }, uAmb: { value: 0.02 }, uGain: { value: 1 },
      uEmber: { value: new THREE.Vector4(0, 0, 0, 0) }, uEmber2: { value: new THREE.Vector4(0, 0, 0, 0) }, uImplode: { value: 0 }, uImpC: { value: new THREE.Vector3() },
      uStreak: { value: new THREE.Vector3() }, uStreakGain: { value: 0 }, uSize: { value: 0.03 },
    });
    const { gp, gl } = pointsAndLines(N, { seed: 11, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const VS = (streak) => COMMON + BEAMS + POINTSIZE + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; ${streak ? 'attribute float aEnd;' : ''}
      uniform vec3 uCenter, uBox, uDrift, uImpC, uStreak; uniform float uTurb, uAmb, uGain, uImplode, uStreakGain, uSize; uniform vec4 uEmber, uEmber2;
      varying float vI; varying float vB;
      void main(){
        vec3 p = aBase * 2.0 * uBox;
        p += uDrift * (0.55 + 0.9 * aSeed.x);
        p += n3v(aBase * 0.6 + vec3(0.0, uTime * 0.004, uTime * 0.003)) * uTurb;
        vec3 lo = uCenter - uBox;
        p = mod(p - lo, 2.0 * uBox) + lo;
        vec3 toC = uImpC - p;
        float dist = length(toC);
        float k = clamp(uImplode * (1.25 - dist * 0.03) * (0.75 + 0.5 * aSeed.y), 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        p = mix(p, uImpC + (p - uImpC) * 0.02, k);
        ${streak ? 'p -= aEnd * (uStreak * (0.6 + 0.8 * aSeed.y) - normalize(toC + 1e-4) * k * 1.2 * (1.0 - k));' : ''}
        float lit = beamLight(p);
        vec3 de = p - uEmber.xyz;
        lit += uEmber.w / (1.0 + dot(de, de) * 0.7);
        vec3 de2 = p - uEmber2.xyz;
        lit += uEmber2.w / (1.0 + dot(de2, de2) * 0.7);
        float tw = 0.6 + 0.4 * sin(uTime * (0.6 + 2.2 * aSeed.z) + aSeed.w * 40.0);
        float I = (uAmb * (0.3 + 0.7 * aSeed.z) + lit) * tw * uGain * (0.45 + aSeed.x);
        I += k * (1.0 - k * 0.6) * 1.6 * uGain;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        ${streak ? 'vI = I * uStreakGain * 0.5; vB = 0.0;' : 'float iS, b; gl_PointSize = pointSize(uSize * (0.5 + aSeed.w), -mv.z, iS, b); vI = I * iS; vB = b;'}
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS(false), POINTFRAG));
    this.lines = new THREE.LineSegments(gl, mk(this.u, VS(true), LINEFRAG));
    for (const o of [this.points, this.lines]) o.frustumCulled = false;
  }
  addTo(scene) {
    scene.add(this.points, this.lines);
  }
  set visible(v) {
    this.points.visible = v;
    this.lines.visible = v && this.u.uStreakGain.value > 0.001;
  }
}

// ------------------------------------------------------------------ 火种：蓝色小火焰 + 飞溅火星
export class Ember {
  constructor(G) {
    this.u = Object.assign({}, G, {
      uPos: { value: new THREE.Vector3() }, uFlameI: { value: 0 }, uScale: { value: 1 }, uWind: { value: 0 },
      uSparkI: { value: 0 }, uRate: { value: 1 },
    });
    const { gp } = pointsAndLines(7000, { seed: 21, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VSF = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; uniform vec3 uPos; uniform float uFlameI, uScale, uWind, uRate;
      varying float vI; varying float vB;
      void main(){
        float age = fract(uTime * (0.8 + 0.7 * aSeed.x) * uRate + aSeed.y);
        float ang = aSeed.z * 6.2832 + age * 3.0 * (aSeed.w - 0.5);
        float rad = (0.03 + 0.2 * aSeed.w * aSeed.w) * pow(1.0 - age, 0.8) * uScale;
        vec3 off = vec3(cos(ang) * rad, age * (0.35 + 0.7 * aSeed.x) * uScale, sin(ang) * rad);
        off.x += uWind * age * age * uScale * 1.4;
        off += n3v(vec3(aSeed.xy * 3.0, uTime * 0.25 + age * 0.5)) * 0.35 * uScale * age;
        vec3 p = uPos + off;
        float core = exp(-rad / uScale * 12.0);
        float I = uFlameI * pow(1.0 - age, 1.4) * (0.3 + 0.7 * aSeed.x) * smoothstep(0.0, 0.05, age) * (0.6 + core);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize((0.012 + 0.03 * aSeed.w) * uScale * (1.0 - 0.5 * age), -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.flame = new THREE.Points(gp, mk(this.u, VSF, POINTFRAG));
    const { gl } = pointsAndLines(900, { seed: 22, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] });
    const VSS = COMMON + /* glsl */ `
      attribute vec4 aSeed; attribute float aEnd; uniform vec3 uPos; uniform float uScale, uWind, uSparkI;
      varying float vI;
      vec3 sp(float age){
        vec3 dir = normalize(vec3(aSeed.z - 0.5, 0.5 + aSeed.w, aSeed.x - 0.5));
        float spd = (0.5 + 1.8 * aSeed.w) * uScale;
        return uPos + dir * spd * age * 1.4 + vec3(uWind * age * age * 3.0, age * age * 0.9, 0.0) * uScale
               + n3v(vec3(aSeed.yz, age * 0.4)) * 0.5 * age * uScale;
      }
      void main(){
        float age = fract(uTime * (0.22 + 0.3 * aSeed.x) + aSeed.y);
        float a2 = max(age - 0.03 * (1.0 + abs(uWind) * 0.6), 0.0);
        vec3 p = mix(sp(age), sp(a2), aEnd);
        vI = uSparkI * pow(1.0 - age, 2.0) * smoothstep(0.0, 0.04, age) * (0.4 + aSeed.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.sparks = new THREE.LineSegments(gl, mk(this.u, VSS, LINEFRAG));
    for (const o of [this.flame, this.sparks]) o.frustumCulled = false;
  }
  addTo(scene) {
    scene.add(this.flame, this.sparks);
  }
  set visible(v) {
    this.flame.visible = v && this.u.uFlameI.value > 1e-4;
    this.sparks.visible = v && this.u.uSparkI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 光晕精灵（世界坐标）
export class Glows {
  constructor(G, max = 24) {
    this.max = max;
    this.u = Object.assign({}, G);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.par = new Float32Array(max * 2);
    attr(geo, 'position', this.pos, 3);
    attr(geo, 'aPar', this.par, 2);
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    geo.attributes.aPar.setUsage(THREE.DynamicDrawUsage);
    this.geo = geo;
    const VS = COMMON + /* glsl */ `
      attribute vec2 aPar; varying float vI;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = aPar.x * uPx / max(-mv.z, 0.1);
        gl_PointSize = clamp(px, 2.0, 900.0);
        vI = aPar.y * (px < 2.0 ? (px * px) / 4.0 : 1.0);
        if (aPar.y <= 0.0) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
      }`;
    const FS = /* glsl */ `varying float vI;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
        float a = exp(-r2 * 60.0) * 1.6 + exp(-r2 * 14.0) * 0.45 + exp(-r2 * 4.0) * 0.12 * (1.0 - r2);
        gl_FragColor = vec4(vI * a, 0.0, 0.0, 1.0); }`;
    this.obj = new THREE.Points(geo, mk(this.u, VS, FS));
    this.obj.frustumCulled = false;
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  add(p, size, I) {
    if (this.n >= this.max || I <= 0) return;
    const i = this.n++;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.par[i * 2] = size; this.par[i * 2 + 1] = I;
  }
  end() {
    for (let i = this.n; i < this.max; i++) this.par[i * 2 + 1] = 0;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aPar.needsUpdate = true;
    this.obj.visible = this.n > 0;
  }
}

// ------------------------------------------------------------------ 风暴：灰烬（变暗）+ 碎光（线）
export class Storm {
  constructor(G) {
    this.u = Object.assign({}, G, {
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(18, 12, 16) },
      uDrift: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uTurb: { value: 2.0 },
      uAsh: { value: 0 }, uDebris: { value: 0 }, uAshSize: { value: 1 },
    });
    const { gp } = pointsAndLines(22000, { seed: 31, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const POS = /* glsl */ `
      vec3 stormPos(vec3 base, vec4 s, vec3 drift, float speedK){
        vec3 p = base * 2.0 * uBox + drift * (0.7 + 0.6 * s.x) * speedK;
        p += n3v(base * 0.7 + vec3(uTime * 0.03, 0.0, uTime * 0.02)) * uTurb * 2.0;
        p.y += sin(p.x * 0.25 + uTime * 1.3 + s.z * 6.0) * 0.6;
        vec3 lo = uCenter - uBox;
        return mod(p - lo, 2.0 * uBox) + lo;
      }`;
    const VSA = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; uniform vec3 uCenter, uBox, uDrift; uniform float uTurb, uAsh, uAshSize;
      varying float vA;
      ${POS}
      void main(){
        vec3 p = stormPos(aBase, aSeed, uDrift, 1.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = (0.1 + 0.55 * aSeed.w * aSeed.w) * uAshSize * uPx / max(-mv.z, 0.1);
        gl_PointSize = clamp(px, 1.0, 90.0);
        vA = uAsh * (0.12 + 0.5 * aSeed.z) * clamp(px / 3.0, 0.0, 1.0);
      }`;
    const FSA = /* glsl */ `varying float vA;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, vA * exp(-r2 * 2.2) * (1.0 - r2)); }`;
    this.ash = new THREE.Points(gp, mk(this.u, VSA, FSA, 'dark'));
    const { gl } = pointsAndLines(9000, { seed: 32, attrs: [{ name: 'aBase', size: 3, gen: base3 }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const VSD = COMMON + BEAMS + /* glsl */ `
      attribute vec3 aBase; attribute vec4 aSeed; attribute float aEnd; uniform vec3 uCenter, uBox, uDrift, uVel; uniform float uTurb, uDebris;
      varying float vI;
      ${POS}
      void main(){
        vec3 p = stormPos(aBase, aSeed, uDrift, 1.6);
        p -= aEnd * uVel * (0.04 + 0.05 * aSeed.y);
        float lit = 0.25 + beamLight(p) * 1.5;
        vI = uDebris * lit * (0.2 + 0.8 * aSeed.z * aSeed.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.debris = new THREE.LineSegments(gl, mk(this.u, VSD, LINEFRAG));
    for (const o of [this.ash, this.debris]) o.frustumCulled = false;
  }
  set visible(v) {
    this.ash.visible = v && this.u.uAsh.value > 1e-3;
    this.debris.visible = v && this.u.uDebris.value > 1e-3;
  }
}

// ------------------------------------------------------------------ 爆发：球壳冲击波 + 面向镜头的光环
export class Burst {
  constructor(G, seed = 41, N = 50000) {
    this.u = Object.assign({}, G, {
      uC: { value: new THREE.Vector3() }, uT0: { value: 1e9 }, uI: { value: 1 }, uRingI: { value: 1 }, uRingR: { value: 22 },
      uRight: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uSpeed: { value: 1 },
    });
    const dir = (i, r) => {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      return [s * Math.cos(a), s * Math.sin(a), z];
    };
    const { gp, gl } = pointsAndLines(N, { seed, attrs: [{ name: 'aDir', size: 3, gen: dir }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const POS = /* glsl */ `
      uniform vec3 uC, uRight, uUp; uniform float uT0, uI, uRingI, uRingR, uSpeed;
      vec3 shell(float tau){
        float v = mix(2.5, 30.0, pow(aSeed.x, 2.2)) * uSpeed;
        float k = 1.5 + 2.2 * aSeed.y;
        float r = v * (1.0 - exp(-tau * k)) / k;
        return uC + aDir * r + vec3(0.0, 0.35 * tau * tau * (0.3 + aSeed.z), 0.0) + n3v(aDir * 0.35 + tau * 0.08) * r * 0.3;
      }`;
    const VSP = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; varying float vI; varying float vB;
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
        vI = I * iS; vB = b;
      }`;
    const VSL = COMMON + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; attribute float aEnd; varying float vI;
      ${POS}
      void main(){
        float tau = uTime - uT0;
        float t2 = max(tau - 0.05 - 0.05 * aSeed.y, 0.0);
        vec3 p = mix(shell(max(tau, 0.0)), shell(t2), aEnd);
        vI = (tau < 0.0 || aSeed.w < 0.22) ? 0.0 : uI * 0.55 * (0.2 + 0.8 * aSeed.z) * exp(-max(tau, 0.0) * (0.8 + 1.6 * aSeed.y));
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

// ------------------------------------------------------------------ 蓝焰旋涡：上升、旋转、随鼓点向上传递的波纹
export class Vortex {
  constructor(G, N = 150000) {
    this.u = Object.assign({}, G, {
      uC: { value: new THREE.Vector3() }, uH: { value: 0 }, uR: { value: 4 }, uSpin: { value: 1.2 }, uTwist: { value: 5 },
      uI: { value: 0 }, uBurst: { value: 0 }, uHits: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector2(-99, 0)) },
      uSparkI: { value: 0 }, uWaveSpeed: { value: 26 },
    });
    const { gp } = pointsAndLines(N, { seed: 51, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const POS = /* glsl */ `
      uniform vec3 uC; uniform float uH, uR, uSpin, uTwist, uI, uBurst, uSparkI, uWaveSpeed; uniform vec2 uHits[6];
      float wave(float y){
        float w = 0.0;
        for (int i = 0; i < 6; i++){
          float d = (uTime - uHits[i].x) * uWaveSpeed - y;
          w += uHits[i].y * exp(-d * d / 18.0) * step(0.0, uTime - uHits[i].x) * exp(-(uTime - uHits[i].x) * 0.6);
        }
        return w;
      }
      float prof(float h){ return mix(0.28, 1.0, pow(h, 0.75)); }`;
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; varying float vI; varying float vB;
      ${POS}
      void main(){
        float h = fract(aSeed.x + uTime * (0.035 + 0.05 * aSeed.w));
        float y = h * uH;
        float pr = prof(h);
        float rf = pow(aSeed.z, 0.55);
        float th0 = aSeed.y * 6.2832;
        float tongue = n3(vec3(th0 * 0.16 + aSeed.z * 0.2, h * 1.6 - uTime * 0.22, aSeed.w * 0.3));
        float rr = uR * pr * (0.08 + 0.92 * rf) * (0.65 + 0.8 * tongue);
        float wv = wave(y);
        rr *= 1.0 + 0.45 * wv;
        float th = th0 + uTime * uSpin * (1.5 / (0.35 + pr)) + h * uTwist;
        vec3 p = uC + vec3(cos(th) * rr, y, sin(th) * rr);
        p += n3v(vec3(aSeed.zw, h * 0.6 + uTime * 0.05)) * 0.9 * pr;
        // 顶端炸开（转入星空）
        float bh = smoothstep(0.35, 1.0, h);
        p.xz += normalize(p.xz - uC.xz + 1e-3) * uBurst * bh * (10.0 + 26.0 * aSeed.w);
        p.y += uBurst * bh * (6.0 + 14.0 * aSeed.z);
        float I = uI * (0.22 + 0.78 * aSeed.w) * smoothstep(0.0, 0.04, h) * (1.0 - smoothstep(0.82, 1.0, h) * (1.0 - uBurst));
        float lick = n3(vec3(th0 * 0.32 + aSeed.z * 0.1, h * 3.2 - uTime * 0.85, 0.5 + aSeed.w * 0.1));
        I *= (0.55 + 1.6 * (1.0 - rf)) * (0.18 + 1.9 * smoothstep(0.42, 0.7, lick));
        I *= 1.0 + 1.6 * wv;
        I *= 1.0 - uBurst * 0.85;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(0.03 + 0.05 * aSeed.y * pr, -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS, POINTFRAG));
    const { gl } = pointsAndLines(10000, { seed: 52, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] });
    const VSS = COMMON + /* glsl */ `
      attribute vec4 aSeed; attribute float aEnd; varying float vI;
      ${POS}
      vec3 sp(float age){
        float h0 = aSeed.x;
        float th = aSeed.y * 6.2832 + uTime * uSpin * 0.6;
        vec3 rad = vec3(cos(th), 0.0, sin(th));
        vec3 tan = vec3(-sin(th), 0.0, cos(th));
        vec3 s = uC + vec3(0.0, h0 * uH, 0.0) + rad * uR * prof(h0) * 0.9;
        return s + (tan * (2.0 + 4.0 * aSeed.z) + rad * (1.0 + 3.0 * aSeed.w) + vec3(0.0, 4.0 + 7.0 * aSeed.z, 0.0)) * age
                 + vec3(0.0, 2.0 * age * age, 0.0);
      }
      void main(){
        float age = fract(uTime * (0.35 + 0.4 * aSeed.w) + aSeed.z);
        float a2 = max(age - 0.02, 0.0);
        vec3 p = mix(sp(age), sp(a2), aEnd);
        vI = uSparkI * pow(1.0 - age, 1.6) * smoothstep(0.0, 0.05, age) * (0.3 + aSeed.y) * (1.0 + wave(aSeed.x * uH));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.sparks = new THREE.LineSegments(gl, mk(this.u, VSS, LINEFRAG));
    for (const o of [this.points, this.sparks]) o.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && this.u.uI.value > 1e-4;
    this.sparks.visible = v && this.u.uSparkI.value > 1e-4;
  }
}

// ================================================================== 《双星》新增
// ------------------------------------------------------------------ 星：各向同性的光冕（向外飘散的光粒）+ 火星
export class Star {
  constructor(G, seed = 61) {
    this.u = Object.assign({}, G, {
      uPos: { value: new THREE.Vector3() }, uI: { value: 0 }, uScale: { value: 1 }, uWind: { value: new THREE.Vector3() },
      uSparkI: { value: 0 }, uRate: { value: 1 }, uVel: { value: new THREE.Vector3() },
    });
    const dir = (i, r) => {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      return [s * Math.cos(a), s * Math.sin(a), z];
    };
    const { gp } = pointsAndLines(6000, { seed, attrs: [{ name: 'aDir', size: 3, gen: dir }, { name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; uniform vec3 uPos, uWind, uVel; uniform float uI, uScale, uRate;
      varying float vI; varying float vB;
      void main(){
        float age = fract(uTime * (0.45 + 0.6 * aSeed.x) * uRate + aSeed.y);
        float rad = (0.015 + (0.06 + 0.32 * aSeed.w * aSeed.w) * pow(age, 0.7)) * uScale;
        vec3 off = aDir * rad;
        off += n3v(vec3(aSeed.xy * 3.0, uTime * 0.3 + age * 0.6)) * 0.22 * uScale * age;
        off += uWind * age * age * uScale;
        off -= uVel * age * 0.12;
        vec3 p = uPos + off;
        float core = exp(-rad / uScale * 9.0);
        float I = uI * pow(1.0 - age, 1.5) * (0.3 + 0.7 * aSeed.x) * smoothstep(0.0, 0.06, age) * (0.5 + core * 1.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize((0.01 + 0.026 * aSeed.z) * uScale * (1.0 - 0.4 * age), -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.corona = new THREE.Points(gp, mk(this.u, VS, POINTFRAG));
    const { gl } = pointsAndLines(700, { seed: seed + 1, attrs: [{ name: 'aDir', size: 3, gen: dir }, { name: 'aSeed', size: 4, gen: seed4 }] });
    const VSS = COMMON + /* glsl */ `
      attribute vec3 aDir; attribute vec4 aSeed; attribute float aEnd; uniform vec3 uPos, uWind, uVel; uniform float uScale, uSparkI;
      varying float vI;
      vec3 sp(float age){
        float spd = (0.6 + 2.0 * aSeed.w) * uScale;
        return uPos + aDir * spd * age + uWind * age * age * 2.0 * uScale - uVel * age * 0.25
               + n3v(vec3(aSeed.yz, age * 0.4)) * 0.4 * age * uScale;
      }
      void main(){
        float age = fract(uTime * (0.3 + 0.35 * aSeed.x) + aSeed.y);
        float a2 = max(age - 0.035, 0.0);
        vec3 p = mix(sp(age), sp(a2), aEnd);
        vI = uSparkI * pow(1.0 - age, 2.0) * smoothstep(0.0, 0.04, age) * (0.4 + aSeed.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    this.sparks = new THREE.LineSegments(gl, mk(this.u, VSS, LINEFRAG));
    for (const o of [this.corona, this.sparks]) o.frustumCulled = false;
  }
  set visible(v) {
    this.corona.visible = v && this.u.uI.value > 1e-4;
    this.sparks.visible = v && this.u.uSparkI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 引力线：两颗星之间若有若无的一缕光，心跳沿线传给对方
export class Thread {
  constructor(G, N = 9000) {
    this.u = Object.assign({}, G, {
      uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uI: { value: 0 }, uW: { value: 0.03 },
      uWig: { value: 0.1 }, uHA: { value: -99 }, uHB: { value: -99 }, uRush: { value: 0 },
    });
    const { gp } = pointsAndLines(N, { seed: 71, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }] }, false);
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; uniform vec3 uA, uB; uniform float uI, uW, uWig, uHA, uHB, uRush;
      varying float vI; varying float vB;
      void main(){
        float dirn = aSeed.w < 0.5 ? 1.0 : -1.0;
        float u = fract(aSeed.x + dirn * uTime * (0.05 + 0.08 * aSeed.y) * (1.0 + uRush * 6.0));
        vec3 d = uB - uA;
        float L = length(d) + 1e-4;
        vec3 t = d / L;
        vec3 n1 = normalize(cross(t, vec3(0.0, 0.0, 1.0)) + vec3(1e-4));
        vec3 n2 = cross(t, n1);
        float g1 = (aSeed.y + aSeed.z - 1.0), g2 = (fract(aSeed.y * 7.3) + fract(aSeed.z * 5.1) - 1.0);
        vec3 p = mix(uA, uB, u);
        float env = sin(3.14159 * u);
        p += (n1 * g1 + n2 * g2) * uW * (0.6 + 0.4 * env);
        p += n3v(vec3(u * 2.0 + aSeed.w * 0.1, uTime * 0.08, 0.3)) * uWig * env * L * 0.12;
        // 心跳：从 A 出发的光点（uHA）与从 B 出发的光点（uHB）沿线传给对方
        float sp = 1.25;
        float pa = (uTime - uHA) * sp, pb = 1.0 - (uTime - uHB) * sp;
        float beadA = exp(-pow(u - pa, 2.0) / 0.0016) * step(0.0, uTime - uHA) * step(pa, 1.05);
        float beadB = exp(-pow(u - pb, 2.0) / 0.0016) * step(0.0, uTime - uHB) * step(-0.05, pb);
        float tw = 0.6 + 0.4 * sin(uTime * (1.0 + 3.0 * aSeed.z) + aSeed.y * 30.0);
        float I = uI * (0.25 + 0.75 * aSeed.z) * tw * (0.35 + 0.65 * env) * (1.0 + 4.0 * (beadA + beadB));
        I *= 1.0 + uRush * 2.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(0.012 + 0.018 * aSeed.y, -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && this.u.uI.value > 1e-4;
  }
}

// ------------------------------------------------------------------ 双螺旋：两颗星绕共同中心旋转、一路上升，身后的轨迹拧成双螺旋
// 粒子种类：aSeed.w < 0.78 轨迹；0.78–0.92 横桥（只在鼓点光波经过时亮）；≥ 0.92 中心轴（“共同的中心”）
export class Helix {
  constructor(G, N = 150000) {
    this.u = Object.assign({}, G, {
      uC: { value: new THREE.Vector3() }, uH: { value: 0 }, uR: { value: 2.5 }, uTh: { value: 0 }, uTwist: { value: 0.8 },
      uI: { value: 0 }, uAxis: { value: 0 }, uBurst: { value: 0 }, uHits: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector2(-99, 0)) },
      uWaveSpeed: { value: 30 }, uTrail: { value: 46 }, uBridge: { value: 1 },
    });
    const { gp } = pointsAndLines(N, { seed: 81, attrs: [{ name: 'aSeed', size: 4, gen: seed4 }, { name: 'aS2', size: 4, gen: seed4 }] }, false);
    const VS = COMMON + POINTSIZE + /* glsl */ `
      attribute vec4 aSeed; attribute vec4 aS2; varying float vI; varying float vB;
      uniform vec3 uC; uniform float uH, uR, uTh, uTwist, uI, uAxis, uBurst, uWaveSpeed, uTrail, uBridge; uniform vec2 uHits[6];
      float wave(float y){
        float w = 0.0;
        for (int i = 0; i < 6; i++){
          float d = (uTime - uHits[i].x) * uWaveSpeed - (y - max(uH - uTrail, 0.0));
          w += uHits[i].y * exp(-d * d / 10.0) * step(0.0, uTime - uHits[i].x) * exp(-(uTime - uHits[i].x) * 0.5);
        }
        return w;
      }
      vec3 strand(float y, float s){
        float th = uTh + s * 3.14159 - (uH - y) * uTwist;
        float hh = clamp((y - uC.y) / max(uH - uC.y, 1e-3), 0.0, 1.0);
        float R = uR * (0.55 + 0.45 * hh);
        return vec3(uC.x + cos(th) * R, y, uC.z + sin(th) * R);
      }
      void main(){
        float kind = aSeed.w;
        // 沿轨迹的位置：越靠近星（顶端）越密
        float h = 1.0 - pow(aSeed.x, 0.55);
        float span = min(uTrail, uH - uC.y);
        float y = uH - h * span;
        float age = h;                       // 0 = 刚划过（星的位置），1 = 很久以前
        vec3 p;
        float I;
        float wv = wave(y);
        if (kind < 0.78) {
          float s = aSeed.y < 0.5 ? 0.0 : 1.0;
          p = strand(y, s);
          float sprd = 0.1 + 0.95 * pow(age, 1.1);
          vec3 g = vec3(aS2.x + aS2.y - 1.0, aS2.z + aS2.w - 1.0, fract(aS2.x * 9.1) + fract(aS2.w * 4.7) - 1.0);
          p += g * sprd;
          p += n3v(vec3(aSeed.zy * 2.0, y * 0.05 + uTime * 0.04)) * (0.2 + 1.2 * age);
          float lick = n3(vec3(aSeed.z * 0.4 + s * 0.5, y * 0.12 - uTime * 0.6, 0.3));
          I = uI * (0.07 + 1.0 * pow(1.0 - age, 2.4)) * (0.3 + 1.4 * smoothstep(0.35, 0.7, lick)) * (0.25 + 0.75 * aS2.y * aS2.y);
          I *= 1.0 + 1.6 * wv;
        } else if (kind < 0.92) {
          float s0 = fract(aSeed.y * 13.0);
          float yb = floor(y / 1.6) * 1.6 + 0.8;
          vec3 a = strand(yb, 0.0), b = strand(yb, 1.0);
          p = mix(a, b, s0) + n3v(vec3(aSeed.yz * 5.0, uTime * 0.1)) * 0.08;
          I = uI * uBridge * 2.4 * wv * (0.4 + 0.6 * aS2.x) * (1.0 - 0.5 * age);
        } else {
          p = vec3(uC.x, y, uC.z) + vec3(aS2.x - 0.5, 0.0, aS2.y - 0.5) * 0.12;
          float tw = 0.7 + 0.3 * sin(uTime * 3.0 + aS2.z * 40.0);
          I = uAxis * (0.25 + 0.75 * aS2.z) * tw * (1.0 - 0.6 * age) * (1.0 + 1.2 * wv) * 0.9;
        }
        // 顶端炸开（转入星空）
        float bh = smoothstep(0.55, 0.0, age);
        vec3 out_ = p - vec3(uC.x, p.y, uC.z);
        p.xz += normalize(out_.xz + 1e-3) * uBurst * bh * (10.0 + 26.0 * aS2.w);
        p.y += uBurst * bh * (6.0 + 14.0 * aS2.z);
        I *= 1.0 - uBurst * 0.85;
        I *= smoothstep(0.0, 0.02, y - uC.y + 0.3);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float iS, b; gl_PointSize = pointSize(0.022 + 0.032 * aSeed.z * (1.0 - 0.5 * age), -mv.z, iS, b);
        vI = I * iS; vB = b;
      }`;
    this.points = new THREE.Points(gp, mk(this.u, VS, POINTFRAG));
    this.points.frustumCulled = false;
  }
  set visible(v) {
    this.points.visible = v && (this.u.uI.value > 1e-4 || this.u.uAxis.value > 1e-4);
  }
}
