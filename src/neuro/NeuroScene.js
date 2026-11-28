import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { NeuronSystem } from './NeuronSystem.js';
import { NEURO_A, NEURO_B, NEURO_I, NEURO_L } from './neuroFormations.js';
import { Network, slabNodes, domeNodes } from './Network.js';
import { MyelinAxon } from './MyelinAxon.js';
import { Particles, GlowSprite } from '../scene/Particles.js';
import { buildStates, DEFAULTS } from './neuroTimeline.js';

// 神经元版场景：运镜、构图与光纤版逐帧一致，画面元素换成神经元——
//   首屏：一个神经元的树突树从左缘胞体扇形长出，末端在突触层形成突触；背景里一张网络逐条连接
//   叙事：胞体分叉 → 有髓轴突（跳跃式传导）→ 交叉通路 → 有髓轴突环 → 新神经元苏醒 → 星状神经元与网络
// 所有“放电”都由音乐事件表驱动（main.js 按音乐时钟传入最近的事件），因此闪光与音符同拍。

const E16 = 0.1875;                       // 80 BPM 的十六分音符
const TCUT = 1.09 / 2.5;                  // 首屏树突在突触层被“截断”的位置（与时间线 tCut 相同，与画幅无关）
const NO_EV = { pulse: [], spark: [], bars: [], lmix: [] };

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.0 },
    uVignette: { value: 0.35 },
    uGrain: { value: 0.035 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uCA: { value: 0.0 },
    uBg: { value: new THREE.Color('#000000') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uVignette, uGrain, uTime, uFade, uCA;
    uniform vec2 uRes;
    uniform vec3 uBg;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 uv = vUv;
      vec2 dc = uv - 0.5;
      float r2 = dot(dc, dc);
      vec3 col;
      vec2 off = dc * r2 * uCA;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      col *= uExposure;
      float m = max(max(col.r, col.g), col.b);
      vec3 huePres = col * ((1.0 - exp(-m)) / max(m, 1e-4));
      vec3 perChan = 1.0 - exp(-col);
      col = mix(huePres, perChan, 0.38);
      col += uBg;
      float vig = smoothstep(1.05, 0.25, sqrt(r2) * 1.55);
      col *= mix(1.0, vig, uVignette);
      col *= 1.0 - uFade;
      col = toSRGB(clamp(col, 0.0, 1.0));
      float g = hash(uv * uRes + fract(uTime * 7.13) * 100.0) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

function lerp(a, b, t) { return a + (b - a) * t; }
function ease(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function introEase(x) { const t = Math.min(1, Math.max(0, x)); return 1 - Math.pow(1 - t, 2.2); }

// 最近若干次放电的总闪光量（delay：放电到达此处所需时间）
function flash(list, delay = 0, k = 6) {
  let s = 0;
  for (const e of list) {
    const a = e.age - delay;
    if (a >= 0 && a < 3) s += e.amp * Math.exp(-a * k);
  }
  return s;
}

function setU(u, o) { for (const k in o) u[k].value = o[k]; }

function common(u, tm, au, op, focus, dof, maxCoc) {
  u.uTime.value = tm; u.uAudio.value = au; u.uOpacity.value = op;
  u.uFocus.value = focus; u.uDof.value = dof; u.uMaxCoc.value = maxCoc;
}

const bUniforms = () => ({
  uForm: { value: 0 },
  uNode: { value: new THREE.Vector3() },
  uTrunk: { value: new THREE.Vector3(-12, 0, 0) },
  uSplit: { value: new THREE.Vector4(0.34, 0.62, 1, 1) },
  uBeam: { value: new THREE.Vector4(1.6, 9, 1.8, 0.0) },
  uHyper: { value: new THREE.Vector4(7, 3.8, 2.8, 0.45) },
  uLines: { value: 84 },
  uXCol: { value: 0 },
});

// 每棵树（主干及其全部分支）共享放电参与编号：一次放电点亮整棵树，而不是零散的枝
const perTree = (off) => (f) => [0, f.idx + 1 + off, 0, 0];

export class NeuroScene {
  constructor(canvas, { quality = 'high' } = {}) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: true });
    this.renderer.setClearColor(0x000000, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    this.camera.position.set(0, 0, 10);
    this.target = new THREE.Vector3();
    this.time = 0;
    this.T = 0;
    this.intro = 0;
    this.audio = 0;
    this.params = { ...DEFAULTS };
    this.onConnect = null;      // (网络名, 连接编号) → 距离下一个十六分音符的秒数（由音频模块排程钟琴）
    this.kicks = [];            // 场景音效的画面“重拍”：{ t, amt }

    const lite = quality === 'low';
    this.lite = lite;
    const spikeN = lite ? 4 : 8;
    this.spikeN = spikeN;

    // A：首屏神经元的树突树
    this.A = new NeuronSystem({
      primaries: lite ? 14 : 24, children: lite ? 4 : 5, grand: lite ? 2 : 3, segments: lite ? 44 : 64,
      formationGLSL: NEURO_A, seed: 11, spines: lite ? 4 : 6, spikeN, planar: 0.8,
      branchTb: [0.03, 0.42], childLen: [0.22, 0.6], grandLen: [0.1, 0.32],
      extraFn: perTree(0),
      extraUniforms: {
        uFan: { value: new THREE.Vector4(3.2, 1.1, 0.22, 12) },
        uFan2: { value: new THREE.Vector4(0.55, 1, 1, 0) },
        uFan3: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });
    setU(this.A.uniforms, { uSpineLen: 0.035, uBranchTau: 0.03, uBranchLin: 0.9, uTaperStart: 2.6, uTaperEnd: 0.35, uTaperLen: 0.5 });

    // B：叙事神经元（胞体 → 轴突 → 交叉通路）；G：上一屏同一个神经元的残影（结构与 B 完全相同，切换无缝）
    const bCfg = { primaries: lite ? 10 : 14, children: lite ? 6 : 7, grand: lite ? 2 : 3, seed: 23, spines: 4, spikeN, planar: 0.8,
      branchTb: [0.36, 0.7], childLen: [0.2, 0.5], grandLen: [0.1, 0.28], extraFn: perTree(40) };
    this.B = new NeuronSystem({ ...bCfg, segments: lite ? 100 : 140, formationGLSL: NEURO_B, extraUniforms: bUniforms(), renderOrder: 2 });
    this.G = new NeuronSystem({ ...bCfg, segments: lite ? 50 : 72, formationGLSL: NEURO_B, extraUniforms: bUniforms(), renderOrder: 2 });
    for (const s of [this.B, this.G]) setU(s.uniforms, { uBranchTau: 0.05, uBranchLin: 0.7, uTaperStart: 2.2, uTaperEnd: 0.4, uTaperLen: 0.9 });

    // I：星状神经元（尾声穹顶）
    this.I = new NeuronSystem({
      primaries: lite ? 28 : 40, children: lite ? 3 : 4, grand: lite ? 2 : 3, segments: lite ? 26 : 32,
      formationGLSL: NEURO_I, seed: 37, spines: lite ? 2 : 3, spikeN, planar: 0.7,
      branchTb: [0.1, 0.6], childLen: [0.2, 0.55], grandLen: [0.1, 0.3], extraFn: perTree(80),
      extraUniforms: {
        uDome: { value: new THREE.Vector4(0.34, 1.32, 0.6, 1) },
        uSpin: { value: 0 },
        uRimBias: { value: 0 },
      },
      renderOrder: 3,
    });
    setU(this.I.uniforms, { uTipMode: 0, uBranchTau: 0.1, uBranchLin: 0.5, uTaperStart: 2.2, uTaperEnd: 0.35, uTaperLen: 1 });

    // L：突触栅栏层（朝观众延伸的平行轴突 + 膨体 + 飞出的囊泡）
    this.L = new NeuronSystem({
      primaries: lite ? 170 : 300, segments: lite ? 22 : 30, formationGLSL: NEURO_L, seed: 51, beads: 3, spines: lite ? 2 : 4, spikeN,
      primaryLen: [1, 1],
      extraUniforms: {
        uLW: { value: new THREE.Vector4(4, 0.2, 0, 6) },
        uLW2: { value: new THREE.Vector4(0.6, 3, 0.5, 0.16) },
      },
      renderOrder: 1,
    });
    const ul = this.L.uniforms;
    ul.uTipMode.value = 1; ul.uTipCone.value = 0; ul.uSpineLen.value = 0; ul.uBranchScale.value = 0; ul.uTaperEnd.value = 0.8;

    // 网络：首屏背景（单位坐标，按画幅缩放）与尾声穹顶（单位球壳，按星状神经元半径缩放）
    this.bgNet = new Network({
      nodes: slabNodes(lite ? 44 : 70, 71, { w: 1, h: 1, z0: 0, dz: 1.4 }), k: 2, maxLen: 0.62, seed: 71, spikeN,
      segments: lite ? 22 : 32, bulge: 0.14,
      // 由左向右逐条连接（树突先到达左侧），带少量随机
      delayFn: (a, b, r) => 0.04 + 0.58 * ((Math.min(a[0], b[0]) + 1) / 2) + r() * 0.12,
    });
    this.domeNet = new Network({
      nodes: domeNodes(lite ? 48 : 80, 83), k: 2, maxLen: 0.62, seed: 83, spikeN, segments: lite ? 22 : 30, bulge: 0.1,
      // 由内向外：离星状神经元越近越早连接
      delayFn: (a, b, r) => 0.04 + 0.55 * Math.min(1, Math.max(0, (Math.min(Math.hypot(...a), Math.hypot(...b)) - 1.0) / 0.6)) + r() * 0.14,
    });
    for (const n of [this.bgNet, this.domeNet]) {
      const u = n.sys.uniforms;
      u.uTipGlow.value = 0.9; u.uTipCone.value = 1; u.uTipSize.value = 4.2; u.uTaperEnd.value = 0.7;
      u.uSpikeSpeed.value = 1.2; u.uSpikeW.value = 0.07; u.uSpikeFrac.value = 0.3; u.uSpikeGain.value = 1.3;
      u.uHaloI.value = 0.12; u.uBranchScale.value = 0; u.uTaperStart.value = 1.4; u.uTaperLen.value = 1;
    }

    this.dust = new Particles({
      count: lite ? 700 : 1500, box: new THREE.Vector3(9, 6, 5), seed: 3,
      distribution: (i, r) => {
        if (r() < 0.55) return [(r() - 0.5) * 0.9 + (r() - 0.5) * 0.6, (r() * 2 - 1) * 4.2, (r() * 2 - 1) * 2.2];
        return [(r() * 2 - 1) * 9, (r() * 2 - 1) * 6, (r() * 2 - 1) * 5];
      },
    });
    this.bokeh = new Particles({ count: lite ? 18 : 28, box: new THREE.Vector3(1.45, 1.75, 0.8), seed: 9, sizeRange: 1.3 });
    this.bokeh.points.position.set(1.3, 0, -4.4);
    this.bokeh.uniforms.uSize.value = 46;
    this.bokeh.uniforms.uTwinkle.value = 0.15;

    // 胞体（带细胞核与核仁的发光体）
    this.heroSoma = new GlowSprite({ mode: 4, size: 0.82 });
    this.nodeSoma = new GlowSprite({ mode: 4, size: 0.42 });
    this.irisSoma = new GlowSprite({ mode: 4, size: 0.5 });
    this.irisHalo = new GlowSprite({ mode: 2, size: 1 });
    this.irisGhost = new GlowSprite({ mode: 3, size: 1, ring: 0.9, width: 0.06 });
    this.tube = new MyelinAxon({ spikeN });

    this.scene.add(this.bgNet.group, this.A.group, this.L.group, this.G.group, this.B.group, this.I.group, this.domeNet.group,
      this.dust.points, this.heroSoma.mesh, this.nodeSoma.mesh, this.irisSoma.mesh, this.irisGhost.mesh, this.irisHalo.mesh, this.tube.mesh);
    this.camera.add(this.bokeh.points);
    this.scene.add(this.camera);

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.32);
    this.finalPass = new ShaderPass(FinalShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.finalPass);

    this.palette = null;
    this.paletteTarget = null;
    this.paletteMix = 1;
    this.resize();
  }

  get systems() { return [this.A, this.B, this.G, this.I, this.L]; }

  // ───────── 色系（沿用三套主题的 gl 色值）
  static toGLPalette(theme) {
    const c = (h) => new THREE.Color(h);
    const g = theme.gl;
    const mk = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, c(v)]));
    return { bg: c(g.bg), fiber: mk(g.fiber), iris: mk(g.iris), tube: mk(g.tube), dust: mk(g.dust), bead: mk(g.bead) };
  }

  setTheme(theme, instant = false) {
    const target = NeuroScene.toGLPalette(theme);
    if (!this.palette || instant) {
      this.palette = target;
      this.paletteFrom = NeuroScene.toGLPalette(theme);
      this.paletteTarget = target;
      this.paletteMix = 1;
      this.applyPalette();
      return;
    }
    this.paletteFrom = clonePalette(this.palette);
    this.paletteTarget = target;
    this.paletteMix = 0;
  }

  applyPalette() {
    const p = this.palette;
    const spike = p.bead.core;
    for (const s of [this.A, this.B, this.G, this.L]) s.setPalette(p.fiber, spike);
    const ir = p.iris;
    const ip = { core: ir.core, main: ir.main, deep: ir.deep, cool: ir.cool, accA: ir.main, accB: ir.cool };
    this.I.setPalette(ip, spike);
    this.bgNet.setPalette(p.fiber, spike, p.fiber.main, p.fiber.cool);
    this.domeNet.setPalette(ip, spike, ir.main, ir.cool);
    this.tube.setPalette(p.tube);
    this.tube.uniforms.uSpikeCol.value.copy(spike);
    const du = this.dust.uniforms, bu = this.bokeh.uniforms;
    du.uColA.value.copy(p.dust.a); du.uColB.value.copy(p.dust.b); du.uColC.value.copy(p.dust.c);
    bu.uColA.value.copy(p.dust.a); bu.uColB.value.copy(p.dust.b); bu.uColC.value.copy(p.dust.c);
    for (const s of [this.heroSoma, this.nodeSoma]) {
      s.uniforms.uColor.value.copy(p.fiber.core);
      s.uniforms.uColor2.value.copy(p.fiber.main);
    }
    this.irisSoma.uniforms.uColor.value.copy(ir.core);
    this.irisSoma.uniforms.uColor2.value.copy(ir.main);
    this.irisHalo.uniforms.uColor.value.copy(ir.main).multiplyScalar(0.3);
    this.irisGhost.uniforms.uColor.value.copy(ir.main);
    this.irisGhost.uniforms.uColor2.value.copy(ir.deep);
    this.finalPass.uniforms.uBg.value.copy(p.bg);
  }

  degrade() {
    if (this.degraded) return false;
    this.degraded = true;
    this.maxDpr = 1;
    this.resize();
    return true;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr || (this.quality === 'low' ? 1.25 : 1.75));
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.aspect = w / h;
    this.H = 10 * Math.tan(THREE.MathUtils.degToRad(35 / 2));
    this.W = this.H * this.aspect;
    this.portrait = this.aspect < 0.9;
    this.camScale = this.portrait ? Math.min(2.1, 3.3 / this.W) : 1;
    const res = new THREE.Vector2(w * dpr, h * dpr);
    for (const s of this.systems) { s.uniforms.uRes.value.copy(res); s.uniforms.uPR.value = dpr; }
    this.bgNet.setRes(res, dpr);
    this.domeNet.setRes(res, dpr);
    for (const p of [this.dust, this.bokeh]) { p.uniforms.uRes.value.copy(res); p.uniforms.uPR.value = dpr; }
    this.finalPass.uniforms.uRes.value.copy(res);
    const Weff = this.W * this.camScale, Heff = this.H * this.camScale;
    this.Weff = Weff; this.Heff = Heff;
    this.tube.rebuild(Math.max(Weff, 4.2), Heff);
    this.states = buildStates(Weff, Heff, this.aspect, this.portrait);
  }

  sample(T) {
    const S = this.states;
    if (T <= S[0].T) return S[0];
    if (T >= S[S.length - 1].T) return S[S.length - 1];
    let i = 0;
    while (i < S.length - 2 && T > S[i + 1].T) i++;
    const a = S[i], b = S[i + 1];
    const f = ease((T - a.T) / Math.max(1e-6, b.T - a.T));
    const out = {};
    for (const k in a) out[k] = typeof a[k] === 'number' ? lerp(a[k], b[k], f) : a[k];
    return out;
  }

  // 网络：推进生长，新完成的连接请音频模块在下一个十六分音符上放一个钟琴单音，突触在同一时刻闪光
  _grow(net, name, grow, visible) {
    const done = net.update(grow);
    if (!done.length) return;
    for (const e of done) {
      const d = visible && this.onConnect ? this.onConnect(name, e) : 0;
      net.flashAt(e, this.time + Math.max(0, d || 0));
    }
  }

  // 场景音效落在拍点上时，泛光同步一次重拍
  kick(delay, amt = 0.6) {
    this.kicks.push({ t: this.time + Math.max(0, delay), amt });
    if (this.kicks.length > 6) this.kicks.shift();
  }

  update(T, dt, ev = NO_EV) {
    this.time += dt;
    this.T = T;
    if (this.paletteMix < 1) {
      this.paletteMix = Math.min(1, this.paletteMix + dt / 1.1);
      this.palette = mixPalette(this.paletteFrom, this.paletteTarget, ease(this.paletteMix));
      this.applyPalette();
    }
    const P = this.sample(T);
    this.params = P;
    const intro = this.intro;
    const pulse = ev.pulse || [], spark = ev.spark || [];

    // 相机
    const cs = this.camScale;
    this.camera.position.set(P.cx * cs, P.cy * cs, P.cz * cs);
    this.target.set(P.tx * cs, P.ty * cs, P.tz * cs);
    this.camera.up.set(Math.sin(P.roll), Math.cos(P.roll), 0);
    this.camera.lookAt(this.target);
    if (Math.abs(this.camera.fov - P.fov) > 1e-3) { this.camera.fov = P.fov; this.camera.updateProjectionMatrix(); }
    const focusBase = P.focus * cs;
    const tm = this.time;
    const au = this.audio;
    const portrait = this.portrait;

    // ── A 首屏神经元：突触输入从突触层沿树突汇向胞体，1 拍后胞体放电
    const A = this.A, ua = A.uniforms;
    const aOp = P.aOp * Math.min(1, intro * 3);
    A.setVisible(aOp > 0.003);
    const tEndA = P.aTEnd * introEase(intro);
    const originA = Math.min(tEndA, TCUT);
    if (A.group.visible) {
      common(ua, tm, au, aOp, focusBase, P.dof, P.maxCoc);
      ua.uTEnd.value = tEndA;
      ua.uEndJitter.value = P.aJit;
      const syn = flash(pulse, 0, 7);
      ua.uTipGlow.value = Math.max(P.aTip * (1 + 0.6 * syn), intro < 1 ? 1.2 * (1 - intro) : 0);
      ua.uTipCone.value = 1 - smooth(0.42, 0.58, T);
      ua.uTermFlash.value = 0.5;
      ua.uBaseWidth.value = P.aW;
      ua.uGain.value = P.aGain * (portrait ? 0.68 : 1);
      ua.uHaloI.value = P.aHalo;
      ua.uFan.value.set(P.aFA, P.aFK, P.aFB, P.aLen);
      ua.uFan2.value.set(P.aZS, P.aSway, P.aSqY, P.aFlat);
      ua.uFan3.value.set(P.aCurlU, P.aCurlD, P.aTwist, P.aPlug);
      ua.uTipSize.value = 4.5 + 5 * (1 - Math.min(1, intro));   // 开场生长时生长锥更大
      ua.uBranchScale.value = P.aBr;
      ua.uSpikeSpeed.value = P.aSpkSpd;
      ua.uSpikeFrac.value = P.aSpkFrac;
      ua.uSpikeGain.value = P.aSpkGain;
      ua.uSpikeOrigin.value = originA;
      ua.uSpineGlow.value = P.aSpine;
      A.setSpikes(pulse);
      A.group.position.set(P.aPX, P.aPY, P.aPZ);
      A.group.rotation.set(P.aRX, P.aRY, P.aRZ);
    }
    const hs = this.heroSoma, hOp = P.heroSoma * aOp;
    hs.mesh.visible = hOp > 0.003;
    if (hs.mesh.visible) {
      hs.mesh.position.set(P.aPX, P.aPY, P.aPZ);
      hs.uniforms.uOpacity.value = hOp;
      hs.uniforms.uScale.value = P.heroSomaR * (1 + 0.025 * Math.sin(tm * 1.7));
      hs.uniforms.uFlash.value = flash(pulse, originA / Math.max(0.05, P.aSpkSpd), 5) * 0.9;
    }

    // ── L 突触栅栏层：钟琴 / 拨弦触发的电位从立面朝观众传来，膨体依次闪亮
    const L = this.L, ul = L.uniforms;
    const lOp = P.lOp * Math.min(1, intro * 2);
    L.setVisible(lOp > 0.003);
    if (L.group.visible) {
      common(ul, tm, au, lOp, focusBase, P.dof * P.lDof, P.maxCoc);
      ul.uTEnd.value = 1;
      ul.uEndJitter.value = 0;
      ul.uTipGlow.value = P.lTip * (1 + 0.5 * flash(spark, 0, 6));
      ul.uTipSize.value = P.lTipSize;
      ul.uBaseWidth.value = P.lW;
      ul.uGain.value = P.lGain * (portrait ? 0.8 : 1);
      ul.uHaloI.value = P.lHalo;
      ul.uNearFade.value = 1.35;
      ul.uLW.value.set(P.lHalf, P.lThick, 0, P.lLen);
      ul.uLW2.value.set(P.lZJ, 3, 0.55, 0.22);
      ul.uBeadGlow.value = P.lBead;
      ul.uBeadSpeed.value = P.lBeadSpd;
      ul.uBeadSize.value = P.lBeadSize;
      ul.uBeadMaxCoc.value = 110;
      ul.uSpikeSpeed.value = 1.25;
      ul.uSpikeW.value = 0.06;
      ul.uSpikeFrac.value = 0.32;
      ul.uSpikeGain.value = P.lSpkGain;
      ul.uSpikeOrigin.value = 0;
      ul.uSpineGlow.value = 0.28;
      ul.uSpineFlash.value = 2.2;
      ul.uSpineSize.value = 2.4;
      L.setSpikes(ev.lmix || spark);
      L.group.position.set(P.lX, P.lY, P.lZ);
      L.group.rotation.set(0, P.lRY, 0);
    }

    // ── G 上一屏神经元的残影
    const G = this.G, ug = G.uniforms;
    G.setVisible(P.gOp > 0.003);
    if (G.group.visible) {
      common(ug, tm, au, P.gOp, focusBase, P.dof * 1.3, P.maxCoc * 1.6);
      ug.uTEnd.value = 1;
      ug.uEndJitter.value = 0.04;
      ug.uTipGlow.value = 0.25;
      ug.uTipCone.value = 0;
      ug.uBaseWidth.value = P.bW;
      ug.uGain.value = P.gGain * (portrait ? 0.75 : 1);
      ug.uHaloI.value = 0.12;
      ug.uForm.value = 0;
      ug.uNode.value.set(P.gNX, P.gNY, P.gNZ);
      ug.uTrunk.value.set(P.gNX, P.gNY, P.gNZ);
      ug.uSplit.value.set(0.34, P.bDown, P.gK, P.bUpK);
      ug.uXCol.value = 0;
      ug.uBranchScale.value = 0.9 * P.gK;
      ug.uSpikeSpeed.value = 0.6; ug.uSpikeFrac.value = 0.35; ug.uSpikeGain.value = 0.8; ug.uSpikeOrigin.value = 0.34;
      ug.uSpineGlow.value = 0.3;
      G.setSpikes(pulse);
      G.group.position.set(P.gPX, P.gPY, P.gPZ);
      G.group.rotation.set(0, 0, P.gRZ);
    }

    // ── B 叙事神经元：动作电位从胞体（轴丘）出发；有髓段按郎飞结跳跃
    const B = this.B, ub = B.uniforms;
    B.setVisible(P.bOp > 0.003);
    if (B.group.visible) {
      common(ub, tm, au, P.bOp, focusBase, P.dof * P.bDof, P.maxCoc);
      ub.uTEnd.value = P.bTEnd;
      ub.uEndJitter.value = P.bJit;
      ub.uTipGlow.value = P.bTip;
      ub.uTipCone.value = 1;
      ub.uTermFlash.value = 0.6;
      ub.uBaseWidth.value = P.bW;
      ub.uGain.value = P.bGain * (portrait ? 0.75 : 1);
      ub.uHaloI.value = P.bHalo;
      ub.uForm.value = P.bForm;
      ub.uNode.value.set(P.bNX, P.bNY, P.bNZ);
      ub.uTrunk.value.set(P.bTX, P.bNY, P.bNZ - 0.4);
      ub.uSplit.value.set(P.bTs, P.bDown, P.bK, P.bUpK);
      ub.uBeam.value.set(P.bBR, P.bBL, P.bBE, P.bBMin);
      ub.uHyper.value.set(P.bHL, P.bHR, P.bHTau, P.bHZ);
      ub.uLines.value = Math.round(P.bLines);
      ub.uXCol.value = P.bXCol;
      ub.uTipSize.value = 4.0;
      ub.uBranchScale.value = P.bBr;
      ub.uTaperStart.value = lerp(2.2, 1.0, Math.max(P.bMyelin, P.bUnique, smooth(1, 2, P.bForm)));
      ub.uTaperEnd.value = lerp(0.4, 0.85, Math.max(P.bMyelin, P.bUnique, smooth(1, 2, P.bForm)));
      ub.uMyelin.value = P.bMyelin;
      ub.uNodes.value = P.bNodes;
      ub.uUniqueSeed.value = P.bUnique;
      ub.uSpikeSpeed.value = P.bSpkSpd;
      ub.uSpikeFrac.value = P.bSpkFrac;
      ub.uSpikeGain.value = P.bSpkGain;
      ub.uSpikeOrigin.value = P.bTs * (1 - smooth(1.5, 2.0, P.bForm));
      // 树突棘只长在树突上：有髓轴突、交叉通路上没有
      const spineK = (1 - P.bUnique) * (1 - P.bMyelin) * (1 - smooth(0.5, 1, P.bForm));
      ub.uSpineGlow.value = P.bSpine * spineK;
      ub.uSpineFlash.value = 1.5 * spineK;
      B.setSpikes(pulse);
      B.group.position.set(P.bPX, P.bPY, P.bPZ);
      B.group.rotation.set(P.bRX, P.bRY, P.bRZ);
    }
    const ns = this.nodeSoma, nOp = P.nodeSoma * P.bOp;
    ns.mesh.visible = nOp > 0.003;
    if (ns.mesh.visible) {
      B.group.updateMatrixWorld();
      ns.mesh.position.set(P.bNX, P.bNY, P.bNZ).applyMatrix4(B.group.matrixWorld);
      ns.uniforms.uOpacity.value = nOp;
      ns.uniforms.uScale.value = P.nodeSomaR * (1 + 0.03 * Math.sin(tm * 2.2));
      ns.uniforms.uFlash.value = flash(pulse, 0, 6);
    }

    // ── 有髓轴突环：每小节一次动作电位，按“每个十六分音符一个结点”跳跃传导
    const tube = this.tube, tu = tube.uniforms;
    tube.mesh.visible = P.tubeOp > 0.003;
    if (tube.mesh.visible) tube.setMorph(P.tubeMorph);
    tu.uOpacity.value = P.tubeOp;
    tu.uProgress.value = 1;
    tu.uStart.value = P.tubeStart;
    tu.uThick.value = P.tubeThick;
    tu.uHide.value = P.tubeHide;
    tu.uTime.value = tm;
    tu.uSpikeSpeed.value = 1 / (tu.uNodes.value * E16);
    tube.setSpikes(ev.bars || []);

    // ── I 星状神经元 + 胞体 + 穹顶网络
    const I = this.I, ui = I.uniforms;
    const iVis = P.iOp > 0.003;
    I.setVisible(iVis);
    this.irisHalo.mesh.visible = iVis;
    if (!iVis) this.irisGhost.mesh.visible = false;
    if (iVis) {
      common(ui, tm, au, P.iOp, focusBase, P.dof * 0.5, P.maxCoc);
      ui.uTEnd.value = P.iTEnd;
      ui.uEndJitter.value = 0.06;
      ui.uTipGlow.value = P.iTip;
      ui.uTipSize.value = 3.2;
      ui.uTipCone.value = 1;
      ui.uTermFlash.value = 0.6;
      ui.uRimBias.value = P.iRimB;
      ui.uBaseWidth.value = P.iW;
      ui.uGain.value = P.iGain * Math.min(1, Math.max(0.05, P.iR / 1.3));
      // 树突从胞体表面发出：内圈极角取光纤版的 0.42 倍（胞体半径 ≈ 内圈半径）
      ui.uDome.value.set(P.iTh0 * 0.42, P.iTh1, P.iTwist, P.iR);
      ui.uSpin.value = tm * 0.03;
      ui.uBranchScale.value = P.iBr * P.iR * 0.36;
      ui.uSpineLen.value = 0.012 * P.iR;
      ui.uSpineGlow.value = P.iSpine;
      ui.uSpikeSpeed.value = 0.85; ui.uSpikeFrac.value = 0.3; ui.uSpikeGain.value = 1.0; ui.uSpikeOrigin.value = 0;
      I.setSpikes(pulse);
      I.group.position.set(P.iPX, P.iPY, P.iPZ);
      I.group.rotation.set(P.iRX, 0, 0);
      const squash = Math.max(0.2, Math.cos(P.iRX));
      this.irisGhost.uniforms.uSquash.value = Math.min(1, squash + 0.25);
      this.irisHalo.mesh.position.set(P.iPX, P.iPY, P.iPZ - 0.5);
      this.irisHalo.uniforms.uScale.value = P.iR * 1.25;
      this.irisHalo.uniforms.uOpacity.value = P.iHalo * P.iOp;
      this.irisGhost.mesh.visible = P.iGhost > 0.003;
      this.irisGhost.mesh.position.set(P.iPX, P.iPY - P.iR * 0.15, P.iPZ - 0.2);
      this.irisGhost.uniforms.uScale.value = P.iR * P.iGhostR;
      this.irisGhost.uniforms.uOpacity.value = P.iGhost * P.iOp;
    }
    const is = this.irisSoma, iOp = P.irisSoma * P.iOp * (1 - 0.45 * smooth(1.0, 2.6, P.iR));
    is.mesh.visible = iOp > 0.003;
    if (is.mesh.visible) {
      // 胞体放在树突内圈的圆心（穹顶顶点一侧），大小与内圈相当，树突即从胞体表面长出
      const th0 = P.iTh0 * 0.42;
      I.group.updateMatrixWorld();
      is.mesh.position.set(0, 0, Math.cos(th0) * P.iR).applyMatrix4(I.group.matrixWorld);
      is.uniforms.uOpacity.value = iOp;
      is.uniforms.uScale.value = Math.max(0.16, Math.sin(th0) * P.iR * 2.3) * (1 + 0.03 * Math.sin(tm * 1.9));
      is.uniforms.uFlash.value = flash(pulse, 0, 6);
    }
    const nd = this.domeNet, ndOp = P.ndOp * P.iOp;
    nd.group.visible = ndOp > 0.003;
    nd.group.position.set(P.iPX, P.iPY, P.iPZ);
    nd.group.rotation.set(P.iRX, 0, 0);
    nd.group.scale.setScalar(Math.max(0.05, P.iR));
    if (nd.group.visible) {
      const u = nd.sys.uniforms;
      common(u, tm, au, ndOp, focusBase, P.dof * 0.6, P.maxCoc);
      u.uGain.value = 0.34; u.uBaseWidth.value = 1.25;
      const su = nd.somaUniforms;
      su.uTime.value = tm; su.uOpacity.value = ndOp; su.uFocus.value = focusBase; su.uDof.value = P.dof * 0.6; su.uSize.value = 7;
      nd.sys.setSpikes(pulse);
    }
    this._grow(nd, 'dome', P.ndGrow, nd.group.visible);

    // ── 首屏背景网络
    const nb = this.bgNet, nbOp = P.nbOp * Math.min(1, intro * 2);
    nb.group.visible = nbOp > 0.003;
    nb.group.position.set(P.nbX, P.nbY, P.nbZ);
    nb.group.scale.set(0.78 * this.Weff * P.nbS, 1.15 * this.Heff * P.nbS, 1);
    if (nb.group.visible) {
      const u = nb.sys.uniforms;
      common(u, tm, au, nbOp, focusBase, P.dof, P.maxCoc);
      u.uGain.value = 0.3; u.uBaseWidth.value = 1.15;
      const su = nb.somaUniforms;
      su.uTime.value = tm; su.uOpacity.value = nbOp; su.uFocus.value = focusBase; su.uDof.value = P.dof; su.uSize.value = 7.5;
      nb.sys.setSpikes(pulse);
    }
    this._grow(nb, 'bg', P.nbGrow, nb.group.visible);

    // ── 粒子
    const du = this.dust.uniforms;
    this.dust.points.visible = P.dustOp > 0.003;
    du.uTime.value = tm; du.uOpacity.value = P.dustOp * Math.min(1, intro * 2); du.uFocus.value = focusBase; du.uDof.value = P.dof;
    du.uSize.value = 2.6; du.uAudio.value = au; du.uMaxCoc.value = 22;
    this.dust.points.position.set(P.dustX, 0, 0);
    const bu = this.bokeh.uniforms;
    this.bokeh.points.visible = P.bokehOp > 0.003;
    bu.uTime.value = tm; bu.uOpacity.value = P.bokehOp; bu.uFocus.value = 10; bu.uDof.value = 0.9;
    bu.uScrollOff.value.set(-T * 1.1, T * 2.2, 0);
    bu.uDrift.value.set(-0.03, 0.05, 0);

    // ── 后期
    let kick = 0;
    for (const k of this.kicks) { const a = tm - k.t; if (a >= 0 && a < 3) kick += k.amt * Math.exp(-a * 3.2); }
    this.kickLevel = kick;
    this.bloom.strength = P.bloom * (1 + au * 0.25 + kick);
    this.bloom.radius = P.bloomR;
    this.bloom.threshold = P.bloomT;
    const fu = this.finalPass.uniforms;
    fu.uExposure.value = P.exposure;
    fu.uFade.value = Math.max(P.fade, 1 - Math.min(1, intro * 4 + 0.15));
    fu.uTime.value = tm;
    fu.uCA.value = P.ca;
    fu.uVignette.value = 0.4;

    this.composer.render(dt);
  }
}

function clonePalette(p) {
  const o = {};
  for (const k in p) {
    if (p[k].isColor) o[k] = p[k].clone();
    else o[k] = Object.fromEntries(Object.entries(p[k]).map(([kk, v]) => [kk, v.clone()]));
  }
  return o;
}

function mixPalette(a, b, t) {
  const o = {};
  for (const k in a) {
    if (a[k].isColor) o[k] = a[k].clone().lerp(b[k], t);
    else o[k] = Object.fromEntries(Object.entries(a[k]).map(([kk, v]) => [kk, v.clone().lerp(b[k][kk], t)]));
  }
  return o;
}
