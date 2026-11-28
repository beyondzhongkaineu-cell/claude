// 粒子引擎：GPU 上的弹簧-噪声模拟（位置/速度两张浮点纹理）+ 景深点精灵 + 泛光 + 冲击波后期。
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { getFormation } from './formations.js';

// Loyel 渐变蓝 · 粒子用色（由暗到亮）
const RAMP = ['#263B54', '#376392', '#497DAE', '#6C9AC4', '#9FBDDA', '#CCDBEB', '#F4F7FB'];

const NOISE_GLSL = /* glsl */ `
  float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  vec3 swirl(vec3 p){
    return vec3(
      sin(p.y * 1.7 + cos(p.z * 1.3)) - cos(p.z * 1.1 + sin(p.y * 0.9)),
      sin(p.z * 1.5 + cos(p.x * 1.2)) - cos(p.x * 1.4 + sin(p.z * 0.8)),
      sin(p.x * 1.3 + cos(p.y * 1.6)) - cos(p.y * 1.2 + sin(p.x * 1.1)));
  }
  vec3 rotAxis(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
`;

const VEL_SHADER = /* glsl */ `
  uniform sampler2D tPrev, tNext;
  uniform float uTime, uDt, uSwitch, uSpread, uStiff, uDamp, uNoise, uTurb, uImpulse, uMaxSpeed;
  uniform int uMode;
  uniform vec3 uAxisP, uAxisN; uniform float uAngP, uAngN;
  ${NOISE_GLSL}
  vec3 placed(vec4 t, vec3 ax, float ang){ return t.w >= 1.5 ? t.xyz : rotAxis(t.xyz, ax, ang); }
  void main(){
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 p = texture2D(tPos, uv);
    vec4 v = texture2D(tVel, uv);
    float h = hash12(uv * 913.7);
    vec4 tn = texture2D(tNext, uv);
    vec4 tp = texture2D(tPrev, uv);
    vec3 targN = placed(tn, uAxisN, uAngN);
    float d;
    if (uMode == 1) d = clamp((targN.x + 17.0) / 34.0, 0.0, 1.0);          // 自左向右扫过
    else if (uMode == 2) d = clamp(length(targN) / 13.0, 0.0, 1.0);        // 由内向外
    else if (uMode == 3) d = clamp(1.0 - length(p.xyz) / 25.0, 0.0, 1.0);  // 由外向内（坍缩）
    else d = h;
    d = (d * 0.85 + h * 0.15) * uSpread;
    bool released = (uTime - uSwitch) >= d;
    vec3 target = released ? targN : placed(tp, uAxisP, uAngP);
    float attr = released ? tn.w : tp.w;
    float k = uStiff * (0.55 + 0.9 * fract(h * 7.13));
    vec3 delta = target - p.xyz;
    float dist = length(delta);
    vec3 acc = delta * k;
    acc += swirl(p.xyz * 0.35 + vec3(uTime * 0.07, 0.0, h)) * (uNoise + min(dist, 10.0) * uTurb);
    v.xyz += acc * uDt;
    v.xyz *= pow(uDamp, uDt * 60.0);
    if (uImpulse > 0.0) {
      vec3 dir = normalize(p.xyz + vec3(h - 0.5, fract(h * 3.7) - 0.5, fract(h * 9.1) - 0.5) * 0.3);
      v.xyz += dir * uImpulse * (0.4 + h);
    }
    float sp = length(v.xyz);
    if (sp > uMaxSpeed) v.xyz *= uMaxSpeed / sp;
    v.w = attr;
    gl_FragColor = v;
  }
`;

const POS_SHADER = /* glsl */ `
  uniform float uDt;
  void main(){
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 p = texture2D(tPos, uv);
    vec4 v = texture2D(tVel, uv);
    p.xyz += v.xyz * uDt;
    p.w = v.w;
    gl_FragColor = p;
  }
`;

const RENDER_VS = /* glsl */ `
  attribute vec2 ref; attribute float rnd; attribute float idx;
  uniform sampler2D tPos, tVel;
  uniform float uTime, uSize, uViewH, uVisible, uBright, uFocus, uDof, uPulse, uPulseFreq, uPulseSpeed;
  uniform float uWarp, uWarpSpeed, uWarpMin, uWarpLen, uHot;
  uniform vec3 uRamp[7];
  varying vec3 vCol; varying float vA;
  vec3 ramp(float t){
    t = clamp(t, 0.0, 1.0) * 6.0;
    float i = floor(t); float f = t - i;
    vec3 a = uRamp[0], b = uRamp[1];
    for (int k = 0; k < 6; k++) { if (float(k) == i) { a = uRamp[k]; b = uRamp[k + 1]; } }
    if (i >= 6.0) { a = uRamp[6]; b = uRamp[6]; }
    return mix(a, b, f);
  }
  void main(){
    vec4 p = texture2D(tPos, ref);
    vec3 vel = texture2D(tVel, ref).xyz;
    vec3 pos = p.xyz;
    float attr = p.w >= 1.5 ? p.w - 2.0 : p.w;
    if (uWarp > 0.0) {
      float z = mod(pos.z - uWarpMin + uTime * uWarpSpeed, uWarpLen) + uWarpMin;
      pos.z = mix(pos.z, z, uWarp);
    }
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float depth = max(0.05, -mv.z);
    float coc = min(abs(depth - uFocus) * uDof, 0.18);
    float pulse = uPulse * pow(0.5 + 0.5 * sin((attr * uPulseFreq - uTime * uPulseSpeed) * 6.2831853), 10.0);
    float speed = length(vel);
    float hot = uHot * step(0.95, attr);
    float s = uSize * (0.5 + 1.7 * pow(rnd, 5.0)) * (1.0 + hot * 1.2) + coc;
    float px = s * uViewH / depth;
    float a = uBright * (0.3 + 0.7 * rnd) * (0.55 + 0.45 * attr) / (1.0 + coc * 22.0);
    if (px < 1.0) { a *= px; px = 1.0; }
    a *= 1.0 + pulse * 2.6 + hot * 0.8;
    a *= smoothstep(0.6, 3.5, depth);
    if (idx >= uVisible) a = 0.0;
    if (uWarp > 0.0) a *= mix(1.0, smoothstep(uWarpMin, uWarpMin + 18.0, pos.z) * (1.0 - smoothstep(uWarpMin + uWarpLen - 6.0, uWarpMin + uWarpLen, pos.z)), uWarp);
    vCol = ramp(0.18 + attr * 0.55 + rnd * 0.22 + min(speed * 0.02, 0.25) + pulse * 0.35 + hot * 0.4);
    vA = a;
    gl_PointSize = a <= 0.0005 ? 0.0 : min(px, 72.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const RENDER_FS = /* glsl */ `
  varying vec3 vCol; varying float vA;
  void main(){
    vec2 c = gl_PointCoord - 0.5;
    float r2 = dot(c, c) * 4.0;
    if (r2 > 1.0) discard;
    float f = exp(-r2 * 3.2) - 0.04;
    gl_FragColor = vec4(vCol * f * vA, 1.0);
  }
`;

const FINAL = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    uExposure: { value: 1.0 }, uVignette: { value: 0.55 }, uGrain: { value: 0.03 },
    uShock: { value: 0 }, uShockT: { value: 0 }, uFlash: { value: 0 }, uFade: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uGlow: { value: new THREE.Color('#263B54') }, uGlowAmt: { value: 0.05 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes, uCenter; uniform float uTime, uExposure, uVignette, uGrain, uShock, uShockT, uFlash, uFade, uGlowAmt; uniform vec3 uGlow;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 uv = vUv;
      float asp = uRes.x / uRes.y;
      vec2 dc = (uv - uCenter) * vec2(asp, 1.0);
      float d = length(dc);
      float ring = 0.0;
      if (uShock > 0.0) {
        float R = uShockT * 1.25;
        ring = exp(-pow((d - R) / 0.07, 2.0)) * uShock;
        uv -= normalize(dc + 1e-5) / vec2(asp, 1.0) * ring * 0.035;
      }
      vec3 col = texture2D(tDiffuse, uv).rgb * uExposure;
      col = 1.0 - exp(-col);
      vec2 vc = (vUv - 0.5) * vec2(asp, 1.0);
      float vd = length(vc) / (0.5 * sqrt(asp * asp + 1.0));
      col += uGlow * uGlowAmt * (1.0 - smoothstep(0.0, 1.0, vd)) * (1.0 - col);
      col += ring * 0.12 * vec3(0.8, 0.86, 0.92);
      col = mix(col, vec3(0.9, 0.93, 0.97), clamp(uFlash, 0.0, 1.0));
      col *= mix(1.0, smoothstep(1.15, 0.3, vd), uVignette);
      col *= 1.0 - uFade;
      col = toSRGB(clamp(col, 0.0, 1.0));
      col += (hash(vUv * uRes + fract(uTime * 7.13) * 100.0) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// 泛光前的软削顶：极亮的密集处（上万粒子叠在几个像素上）先压缩，避免泛光出现方形伪影
const SOFTCLIP = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c / (1.0 + l / 1.8) * 1.3, 1.0); }`,
};

const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));

export const DEFAULT_PARAMS = {
  bright: 1, size: 0.05, bloom: 0.9, bloomRadius: 0.42, bloomThreshold: 0.12, exposure: 1.1,
  focus: 30, dof: 0.02, noise: 0.08, turb: 0.35, stiff: 3.2, damp: 0.94, pulse: 0, pulseFreq: 3, pulseSpeed: 0.25,
  warp: 0, warpSpeed: 18, hot: 0, glow: 0.05, vignette: 0.6,
};

export class Engine {
  constructor(canvas, { mobile = false, count, prMax = 0 } = {}) {
    this.canvas = canvas;
    this.mobile = mobile;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    if (!renderer.capabilities.isWebGL2) throw new Error('需要 WebGL2');
    renderer.setClearColor(0x000000, 1);
    this.renderer = renderer;
    this.maxPR = prMax || (mobile ? 1.5 : 1.75);
    this.pr = Math.min(window.devicePixelRatio || 1, this.maxPR);

    const sx = count >= 131072 ? 512 : 256;
    const sy = count >= 131072 ? 256 : (count >= 65536 ? 256 : 128);
    this.sx = sx; this.sy = sy; this.N = sx * sy;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);

    // —— GPU 模拟 ——
    const gpu = new GPUComputationRenderer(sx, sy, renderer);
    const floatOK = renderer.extensions.has('EXT_color_buffer_float');
    if (!floatOK) gpu.setDataType(THREE.HalfFloatType);
    const pos0 = gpu.createTexture(), vel0 = gpu.createTexture();
    pos0.image.data.set(getFormation('point', this.N));
    this.posVar = gpu.addVariable('tPos', POS_SHADER, pos0);
    this.velVar = gpu.addVariable('tVel', VEL_SHADER, vel0);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    this.targets = [this._dataTex(getFormation('point', this.N)), this._dataTex(getFormation('point', this.N))];
    this.cur = 0;
    const vu = this.velVar.material.uniforms;
    Object.assign(vu, {
      tPrev: { value: this.targets[1] }, tNext: { value: this.targets[0] },
      uTime: { value: 0 }, uDt: { value: 1 / 60 }, uSwitch: { value: 0 }, uSpread: { value: 1 },
      uStiff: { value: 3 }, uDamp: { value: 0.9 }, uNoise: { value: 0.08 }, uTurb: { value: 0.35 },
      uImpulse: { value: 0 }, uMaxSpeed: { value: 60 }, uMode: { value: 0 },
      uAxisP: { value: new THREE.Vector3(0, 1, 0) }, uAxisN: { value: new THREE.Vector3(0, 1, 0) },
      uAngP: { value: 0 }, uAngN: { value: 0 },
    });
    this.posVar.material.uniforms.uDt = { value: 1 / 60 };
    const err = gpu.init();
    if (err) throw new Error(err);
    this.gpu = gpu;

    // —— 渲染点云 ——
    const N = this.N;
    const geo = new THREE.BufferGeometry();
    const ref = new Float32Array(N * 2), rnd = new Float32Array(N), idx = new Float32Array(N);
    let s = 1234567;
    for (let i = 0; i < N; i++) {
      ref[i * 2] = ((i % sx) + 0.5) / sx;
      ref[i * 2 + 1] = (Math.floor(i / sx) + 0.5) / sy;
      s = (s * 16807) % 2147483647;
      rnd[i] = s / 2147483647;
      idx[i] = i;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('ref', new THREE.BufferAttribute(ref, 2));
    geo.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
    geo.setAttribute('idx', new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: RENDER_VS, fragmentShader: RENDER_FS,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: {
        tPos: { value: null }, tVel: { value: null }, uTime: { value: 0 }, uSize: { value: 0.05 }, uViewH: { value: 800 },
        uVisible: { value: N }, uBright: { value: 1 }, uFocus: { value: 30 }, uDof: { value: 0.02 },
        uPulse: { value: 0 }, uPulseFreq: { value: 3 }, uPulseSpeed: { value: 0.25 },
        uWarp: { value: 0 }, uWarpSpeed: { value: 18 }, uWarpMin: { value: -70 }, uWarpLen: { value: 84 }, uHot: { value: 0 },
        uRamp: { value: RAMP.map((h) => new THREE.Color(h)) },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    // —— 后期 ——
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new ShaderPass(SOFTCLIP));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.55, 0.02);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FINAL);
    this.composer.addPass(this.final);

    // —— 状态 ——
    this.params = { ...DEFAULT_PARAMS };
    this.goal = { ...DEFAULT_PARAMS };
    this.cam = { dist: 30, theta: 0, phi: 0.2, fov: 40, tx: 0, ty: 0, tz: 0, fx: 0, fy: 0 };
    this.camGoal = { ...this.cam };
    this.orbit = 0; this.orbitPhase = 0;
    this.spinP = { axis: [0, 1, 0], speed: 0, ang: 0 };
    this.spinN = { axis: [0, 1, 0], speed: 0, ang: 0 };
    this.visible = N; this.visibleGoal = N;
    this.time = 0; this.shockT = -1; this.shockAmt = 0; this.flash = 0;
    this.pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.drawFraction = 1;
    this.resize();
  }

  _dataTex(arr) {
    const t = new THREE.DataTexture(new Float32Array(arr), this.sx, this.sy, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  }

  // 切换到新形态：旧目标保留给“尚未出发”的粒子，延迟模式决定出发顺序
  setFormation(name, { mode = 0, spread = 1.2, impulse = 0, spin = null, text, font } = {}) {
    const data = getFormation(name, this.N, { text, font });
    const vu = this.velVar.material.uniforms;
    const old = this.targets[this.cur];
    this.cur ^= 1;
    const nt = this.targets[this.cur];
    nt.image.data.set(data);
    nt.needsUpdate = true;
    vu.tPrev.value = old; vu.tNext.value = nt;
    vu.uSwitch.value = this.time;
    vu.uSpread.value = this.reduced ? 0.2 : spread;
    vu.uMode.value = mode;
    this.spinP = this.spinN;
    this.spinN = { axis: spin ? spin.axis : [0, 1, 0], speed: spin ? spin.speed : 0, ang: 0 };
    if (impulse && !this.reduced) this.pendingImpulse = impulse;
  }

  set(params) { Object.assign(this.goal, params); }
  setCamera(c) { Object.assign(this.camGoal, c); }
  setOrbit(speed) { this.orbit = speed; }
  setVisible(n, instant = false) { this.visibleGoal = n; if (instant) this.visible = n; }
  shock(amount = 1, cx = 0.5, cy = 0.5) {
    if (this.reduced) return;
    this.shockT = 0; this.shockAmt = amount;
    this.final.uniforms.uCenter.value.set(cx, cy);
  }
  doFlash(a = 0.6) { if (!this.reduced) this.flash = Math.max(this.flash, a); }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(w, h);
    const bs = this.mobile ? 0.35 : 0.5;
    this.bloom.setSize(Math.round(w * this.pr * bs), Math.round(h * this.pr * bs));
    this.final.uniforms.uRes.value.set(w * this.pr, h * this.pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(level) {
    // level 0 = 默认，1 = 降分辨率，2 = 再减半粒子
    if (level >= 1) { this.maxPR = 1; this.pr = 1; this.resize(); }
    if (level >= 2) { this.drawFraction = 0.5; this.points.geometry.setDrawRange(0, Math.floor(this.N / 2)); }
  }

  // 测试用：只跑模拟、不渲染，把转场快进 sec 秒
  simulate(sec) {
    const n = Math.round(sec * 30);
    for (let i = 0; i < n; i++) this.step(1 / 30, false);
  }

  update(dtRaw) { this.step(Math.min(dtRaw, 1 / 24), true); }

  step(dt, draw) {
    this.time += dt;
    const P = this.params, G = this.goal;
    for (const k in G) P[k] = damp(P[k], G[k], 2.6, dt);
    this.visible = this.visibleGoal >= this.visible ? this.visibleGoal : damp(this.visible, this.visibleGoal, 6, dt);

    // 相机
    const C = this.cam, CG = this.camGoal;
    for (const k in CG) C[k] = damp(C[k], CG[k], 1.9, dt);
    this.orbitPhase += this.orbit * dt;
    this.pointer.sx = damp(this.pointer.sx, this.pointer.x, 2.5, dt);
    this.pointer.sy = damp(this.pointer.sy, this.pointer.y, 2.5, dt);
    const th = C.theta + this.orbitPhase + this.pointer.sx * 0.06;
    const ph = C.phi + this.pointer.sy * 0.04;
    const cam = this.camera;
    cam.position.set(C.tx + C.dist * Math.cos(ph) * Math.sin(th), C.ty + C.dist * Math.sin(ph), C.tz + C.dist * Math.cos(ph) * Math.cos(th));
    cam.lookAt(C.tx, C.ty, C.tz);
    if (Math.abs(cam.fov - C.fov) > 0.01) { cam.fov = C.fov; }
    const W = this.w, H = this.h;
    cam.setViewOffset(W, H, -C.fx * W, C.fy * H, W, H);
    cam.updateProjectionMatrix();

    // 自转
    this.spinP.ang += this.spinP.speed * dt;
    this.spinN.ang += this.spinN.speed * dt;
    const vu = this.velVar.material.uniforms;
    vu.uAxisP.value.fromArray(this.spinP.axis).normalize();
    vu.uAxisN.value.fromArray(this.spinN.axis).normalize();
    vu.uAngP.value = this.spinP.ang; vu.uAngN.value = this.spinN.ang;
    vu.uTime.value = this.time; vu.uDt.value = dt;
    vu.uStiff.value = P.stiff; vu.uDamp.value = P.damp; vu.uNoise.value = this.reduced ? P.noise * 0.3 : P.noise; vu.uTurb.value = P.turb;
    vu.uImpulse.value = this.pendingImpulse || 0;
    this.pendingImpulse = 0;
    this.posVar.material.uniforms.uDt.value = dt;
    this.gpu.compute();
    if (!draw) return;

    const mu = this.mat.uniforms;
    mu.tPos.value = this.gpu.getCurrentRenderTarget(this.posVar).texture;
    mu.tVel.value = this.gpu.getCurrentRenderTarget(this.velVar).texture;
    mu.uTime.value = this.time;
    mu.uSize.value = P.size; mu.uBright.value = P.bright * (this.drawFraction < 1 ? 1.5 : 1) * (this.brightMul || 1);
    mu.uFocus.value = P.focus; mu.uDof.value = P.dof;
    mu.uPulse.value = P.pulse; mu.uPulseFreq.value = this.goal.pulseFreq; mu.uPulseSpeed.value = P.pulseSpeed;
    mu.uWarp.value = P.warp; mu.uWarpSpeed.value = P.warpSpeed; mu.uHot.value = P.hot;
    mu.uVisible.value = this.visible;
    mu.uViewH.value = (H * this.pr) / (2 * Math.tan((cam.fov * Math.PI) / 360));

    this.bloom.strength = P.bloom; this.bloom.radius = P.bloomRadius; this.bloom.threshold = P.bloomThreshold;
    const fu = this.final.uniforms;
    fu.uTime.value = this.time; fu.uExposure.value = P.exposure; fu.uGlowAmt.value = P.glow; fu.uVignette.value = P.vignette;
    if (this.shockT >= 0) {
      this.shockT += dt;
      fu.uShockT.value = this.shockT;
      fu.uShock.value = this.shockAmt * Math.max(0, 1 - this.shockT / 1.4);
      if (this.shockT > 1.4) { this.shockT = -1; fu.uShock.value = 0; }
    }
    this.flash = damp(this.flash, 0, 3.2, dt);
    fu.uFlash.value = this.flash;
    this.composer.render(dt);
  }
}
