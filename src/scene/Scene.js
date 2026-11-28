import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FiberSystem, mulberry32 } from './FiberSystem.js';
import { FORMATION_A, FORMATION_B, FORMATION_I, FORMATION_L } from './formations.js';
import { Particles, GlowSprite } from './Particles.js';
import { Tube } from './Tube.js';
import { buildStates, DEFAULTS } from './timeline.js';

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
      // 色调映射：以保色相的映射为主（光纤保持饱和的丁香紫），少量按通道映射让最密处泛白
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
function ease(t) { return t * t * t * (t * (t * 6 - 15) + 10); } // smootherstep

export class Scene {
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
    this.intro = 0;          // 开场生长 0..1
    this.audio = 0;
    this.params = { ...DEFAULTS };

    const lite = quality === 'low';
    this.A = new FiberSystem({
      count: lite ? 300 : 480, segments: lite ? 56 : 80, formationGLSL: FORMATION_A, seed: 11,
      extraUniforms: {
        uFan: { value: new THREE.Vector4(3.2, 1.1, 0.22, 12) },
        uFan2: { value: new THREE.Vector4(0.55, 1, 1, 0) },
        uFan3: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });
    const rB = mulberry32(5);
    this.B = new FiberSystem({
      count: lite ? 380 : 640, segments: lite ? 80 : 120, formationGLSL: FORMATION_B, seed: 23,
      extraUniforms: {
        uForm: { value: 0 },
        uNode: { value: new THREE.Vector3() },
        uTrunk: { value: new THREE.Vector3(-12, 0, 0) },
        uSplit: { value: new THREE.Vector4(0.34, 0.62, 1, 1) },
        uBeam: { value: new THREE.Vector4(1.6, 9, 1.8, 0.0) },
        uHyper: { value: new THREE.Vector4(7, 3.8, 2.8, 0.45) },
        uLines: { value: 84 },
        uXCol: { value: 0 },
        uPath: { value: Array.from({ length: 64 }, () => new THREE.Vector3()) },
      },
      renderOrder: 2,
    });
    this.I = new FiberSystem({
      count: lite ? 900 : 1900, segments: lite ? 26 : 36, formationGLSL: FORMATION_I, seed: 37,
      extraUniforms: {
        uDome: { value: new THREE.Vector4(0.34, 1.32, 0.6, 1) },
        uSpin: { value: 0 },
        uRimBias: { value: 0 },
      },
      renderOrder: 3,
    });
    this.I.uniforms.uTipMode.value = 1;

    // L：激光粒子墙（平行激光束 + 立面光点 + 飞向观众的光珠）
    this.L = new FiberSystem({
      count: lite ? 170 : 300, segments: lite ? 22 : 36, formationGLSL: FORMATION_L, seed: 51, beads: 3,
      extraUniforms: {
        uLW: { value: new THREE.Vector4(4, 0.2, 0, 6) },
        uLW2: { value: new THREE.Vector4(0.6, 3, 0.5, 0.16) },
      },
      renderOrder: 1,
    });
    this.L.uniforms.uTipMode.value = 1;

    // G：上一屏的分叉光纤扇的“残影”（Problem 屏留在左上方失焦）
    this.G = new FiberSystem({
      count: lite ? 240 : 420, segments: lite ? 60 : 90, formationGLSL: FORMATION_B, seed: 23,
      extraUniforms: {
        uForm: { value: 0 },
        uNode: { value: new THREE.Vector3() },
        uTrunk: { value: new THREE.Vector3() },
        uSplit: { value: new THREE.Vector4(0.34, 0.7, 1, 1) },
        uBeam: { value: new THREE.Vector4(1.6, 9, 1.8, 0.0) },
        uHyper: { value: new THREE.Vector4(7, 3.8, 2.8, 0.45) },
        uLines: { value: 84 },
        uXCol: { value: 0 },
        uPath: { value: Array.from({ length: 64 }, () => new THREE.Vector3()) },
      },
      renderOrder: 2,
    });

    // 尘埃：集中在“断面墙”附近 + 少量均匀分布
    this.dust = new Particles({
      count: lite ? 700 : 1500, box: new THREE.Vector3(9, 6, 5), seed: 3,
      distribution: (i, r) => {
        if (r() < 0.55) return [(r() - 0.5) * 0.9 + (r() - 0.5) * 0.6, (r() * 2 - 1) * 4.2, (r() * 2 - 1) * 2.2];
        return [(r() * 2 - 1) * 9, (r() * 2 - 1) * 6, (r() * 2 - 1) * 5];
      },
    });
    // 散景：贴着相机的前景大光斑
    // 散景：首屏右半边飘过的大光斑（贴着相机，位于画面右侧）
    this.bokeh = new Particles({ count: lite ? 18 : 28, box: new THREE.Vector3(1.45, 1.75, 0.8), seed: 9, sizeRange: 1.3 });
    this.bokeh.points.position.set(1.3, 0, -4.4);
    this.bokeh.uniforms.uSize.value = 46;
    this.bokeh.uniforms.uTwinkle.value = 0.15;

    this.bead = new GlowSprite({ mode: 0, size: 0.32 });
    this.irisRing = new GlowSprite({ mode: 1, size: 1, ring: 0.78, width: 0.035 });
    this.irisHalo = new GlowSprite({ mode: 2, size: 1 });
    this.irisGhost = new GlowSprite({ mode: 3, size: 1, ring: 0.9, width: 0.06 });
    this.tube = new Tube();

    this.scene.add(this.A.group, this.L.group, this.G.group, this.B.group, this.I.group, this.dust.points, this.bead.mesh,
      this.irisGhost.mesh, this.irisHalo.mesh, this.irisRing.mesh, this.tube.mesh);
    this.camera.add(this.bokeh.points);
    this.scene.add(this.camera);

    // 后期：泛光 + 最终调色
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

  // ───────── 主题 ─────────
  static toGLPalette(theme) {
    const c = (h) => new THREE.Color(h);
    const g = theme.gl;
    const mk = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, c(v)]));
    return { bg: c(g.bg), fiber: mk(g.fiber), iris: mk(g.iris), tube: mk(g.tube), dust: mk(g.dust), bead: mk(g.bead) };
  }

  setTheme(theme, instant = false) {
    const target = Scene.toGLPalette(theme);
    if (!this.palette || instant) {
      this.palette = target;
      this.paletteFrom = Scene.toGLPalette(theme);
      this.paletteTarget = target;
      this.paletteMix = 1;
      this.applyPalette();
      return;
    }
    // 从当前色出发过渡
    this.paletteFrom = clonePalette(this.palette);
    this.paletteTarget = target;
    this.paletteMix = 0;
  }

  applyPalette() {
    const p = this.palette;
    this.A.setPalette(p.fiber);
    this.B.setPalette(p.fiber);
    this.G.setPalette(p.fiber);
    this.L.setPalette(p.fiber);
    const ir = p.iris;
    this.I.setPalette({ core: ir.core, main: ir.main, deep: ir.deep, cool: ir.cool, accA: ir.main, accB: ir.cool });
    this.tube.setPalette(p.tube);
    const du = this.dust.uniforms, bu = this.bokeh.uniforms;
    du.uColA.value.copy(p.dust.a); du.uColB.value.copy(p.dust.b); du.uColC.value.copy(p.dust.c);
    bu.uColA.value.copy(p.dust.a); bu.uColB.value.copy(p.dust.b); bu.uColC.value.copy(p.dust.c);
    this.bead.uniforms.uColor.value.copy(p.bead.core);
    this.bead.uniforms.uColor2.value.copy(p.bead.halo);
    this.irisRing.uniforms.uColor.value.copy(ir.cool);
    this.irisRing.uniforms.uColor2.value.copy(ir.deep);
    this.irisHalo.uniforms.uColor.value.copy(ir.main).multiplyScalar(0.3);
    this.irisGhost.uniforms.uColor.value.copy(ir.main);
    this.irisGhost.uniforms.uColor2.value.copy(ir.deep);
    this.finalPass.uniforms.uBg.value.copy(p.bg);
  }

  // ───────── 自适应画质 ─────────
  degrade() {
    if (this.degraded) return false;
    this.degraded = true;
    this.maxDpr = 1;
    this.resize();
    return true;
  }

  // ───────── 尺寸 ─────────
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
    // 视平面 z=0 处的半高/半宽（基准相机距离 10）
    this.H = 10 * Math.tan(THREE.MathUtils.degToRad(35 / 2));
    this.W = this.H * this.aspect;
    // 竖屏：拉远相机，保证构图横向至少 ~3.3 单位
    this.portrait = this.aspect < 0.9;
    this.camScale = this.portrait ? Math.min(2.1, 3.3 / this.W) : 1;
    const res = new THREE.Vector2(w * dpr, h * dpr);
    for (const s of [this.A, this.B, this.I, this.L, this.G]) { s.uniforms.uRes.value.copy(res); s.uniforms.uPR.value = dpr; }
    for (const p of [this.dust, this.bokeh]) { p.uniforms.uRes.value.copy(res); p.uniforms.uPR.value = dpr; }
    this.finalPass.uniforms.uRes.value.copy(res);
    // 用于构图的有效半宽（竖屏时按拉远后的视野计算）
    const Weff = this.W * this.camScale, Heff = this.H * this.camScale;
    this.Weff = Weff; this.Heff = Heff;
    const curve = this.tube.rebuild(Math.max(Weff, 4.2), Heff);
    const pts = this.tube.samplePath(64);
    this.B.uniforms.uPath.value.forEach((v, i) => v.copy(pts[i]));
    this.states = buildStates(Weff, Heff, this.aspect, this.portrait);
  }

  // ───────── 时间线 ─────────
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

  update(T, dt) {
    this.time += dt;
    this.T = T;
    // 主题渐变
    if (this.paletteMix < 1) {
      this.paletteMix = Math.min(1, this.paletteMix + dt / 1.1);
      const e = ease(this.paletteMix);
      this.palette = mixPalette(this.paletteFrom, this.paletteTarget, e);
      this.applyPalette();
    }
    const P = this.sample(T);
    this.params = P;
    const intro = this.intro;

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
    // ── A
    const A = this.A, ua = A.uniforms;
    const aOp = P.aOp * Math.min(1, intro * 3);
    A.setVisible(aOp > 0.003);
    if (A.group.visible) {
      ua.uTime.value = tm; ua.uAudio.value = au;
      ua.uOpacity.value = aOp;
      ua.uTEnd.value = P.aTEnd * introEase(intro);
      ua.uEndJitter.value = P.aJit;
      ua.uTipGlow.value = Math.max(P.aTip, intro < 1 ? 1.2 * (1 - intro) : 0);
      ua.uPulse.value = P.aPulse;
      ua.uBaseWidth.value = P.aW;
      ua.uGain.value = P.aGain * (this.portrait ? 0.68 : 1);
      ua.uHaloI.value = P.aHalo;
      ua.uMaxCoc.value = P.maxCoc;
      ua.uFocus.value = focusBase; ua.uDof.value = P.dof;
      ua.uFan.value.set(P.aFA, P.aFK, P.aFB, P.aLen);
      ua.uFan2.value.set(P.aZS, P.aSway, P.aSqY, P.aFlat);
      ua.uFan3.value.set(P.aCurlU, P.aCurlD, P.aTwist, P.aPlug);
      ua.uTipSize.value = 4.5;
      A.group.position.set(P.aPX, P.aPY, P.aPZ);
      A.group.rotation.set(P.aRX, P.aRY, P.aRZ);
    }
    // ── B
    const B = this.B, ub = B.uniforms;
    B.setVisible(P.bOp > 0.003);
    if (B.group.visible) {
      ub.uTime.value = tm; ub.uAudio.value = au;
      ub.uOpacity.value = P.bOp;
      ub.uTEnd.value = P.bTEnd;
      ub.uEndJitter.value = P.bJit;
      ub.uTipGlow.value = P.bTip;
      ub.uPulse.value = P.bPulse;
      ub.uBaseWidth.value = P.bW;
      ub.uGain.value = P.bGain * (this.portrait ? 0.75 : 1);
      ub.uHaloI.value = P.bHalo;
      ub.uMaxCoc.value = P.maxCoc;
      ub.uFocus.value = focusBase; ub.uDof.value = P.dof * P.bDof;
      ub.uForm.value = P.bForm;
      ub.uNode.value.set(P.bNX, P.bNY, P.bNZ);
      ub.uTrunk.value.set(P.bTX, P.bNY, P.bNZ - 0.4);
      ub.uSplit.value.set(P.bTs, P.bDown, P.bK, P.bUpK);
      ub.uBeam.value.set(P.bBR, P.bBL, P.bBE, P.bBMin);
      ub.uHyper.value.set(P.bHL, P.bHR, P.bHTau, P.bHZ);
      ub.uLines.value = Math.round(P.bLines);
      ub.uXCol.value = P.bXCol;
      ub.uTipSize.value = 4.0;
      B.group.position.set(P.bPX, P.bPY, P.bPZ);
      B.group.rotation.set(P.bRX, P.bRY, P.bRZ);
    }
    // ── L 激光粒子墙
    const L = this.L, ul = L.uniforms;
    const lOp = P.lOp * Math.min(1, intro * 2);
    L.setVisible(lOp > 0.003);
    if (L.group.visible) {
      ul.uTime.value = tm; ul.uAudio.value = au;
      ul.uOpacity.value = lOp;
      ul.uTEnd.value = 1;
      ul.uEndJitter.value = 0;
      ul.uTipGlow.value = P.lTip;
      ul.uTipSize.value = P.lTipSize;
      ul.uPulse.value = 0;
      ul.uBaseWidth.value = P.lW;
      ul.uGain.value = P.lGain * (this.portrait ? 0.8 : 1);
      ul.uHaloI.value = P.lHalo;
      ul.uMaxCoc.value = P.maxCoc;
      ul.uNearFade.value = 1.35;
      ul.uFocus.value = focusBase; ul.uDof.value = P.dof * P.lDof;
      ul.uLW.value.set(P.lHalf, P.lThick, 0, P.lLen);
      ul.uLW2.value.set(P.lZJ, 3, 0.55, 0.22);
      ul.uBeadGlow.value = P.lBead;
      ul.uBeadSpeed.value = P.lBeadSpd;
      ul.uBeadSize.value = P.lBeadSize;
      ul.uBeadMaxCoc.value = 110;
      L.group.position.set(P.lX, P.lY, P.lZ);
      L.group.rotation.set(0, P.lRY, 0);
    }
    // ── G 光纤扇残影
    const G = this.G, ug = G.uniforms;
    G.setVisible(P.gOp > 0.003);
    if (G.group.visible) {
      ug.uTime.value = tm; ug.uAudio.value = au;
      ug.uOpacity.value = P.gOp;
      ug.uTEnd.value = 1;
      ug.uEndJitter.value = 0.04;
      ug.uTipGlow.value = 0.25;
      ug.uPulse.value = 0.1;
      ug.uBaseWidth.value = P.bW;
      ug.uGain.value = P.gGain * (this.portrait ? 0.75 : 1);
      ug.uHaloI.value = 0.12;
      ug.uMaxCoc.value = P.maxCoc * 1.6;
      ug.uFocus.value = focusBase; ug.uDof.value = P.dof * 1.3;
      ug.uForm.value = 0;
      ug.uNode.value.set(P.gNX, P.gNY, P.gNZ);
      ug.uTrunk.value.set(P.gNX, P.gNY, P.gNZ);
      ug.uSplit.value.set(0.34, P.bDown, P.gK, P.bUpK);
      ug.uXCol.value = 0;
      G.group.position.set(P.gPX, P.gPY, P.gPZ);
      G.group.rotation.set(0, 0, P.gRZ);
    }
    // ── 节点珠
    this.bead.uniforms.uOpacity.value = P.beadOp;
    this.bead.mesh.visible = P.beadOp > 0.003;
    if (this.bead.mesh.visible) {
      B.group.updateMatrixWorld();
      this.bead.mesh.position.set(P.bNX, P.bNY, P.bNZ).applyMatrix4(B.group.matrixWorld);
      this.bead.uniforms.uScale.value = 0.2 + 0.02 * Math.sin(tm * 2.2);
    }
    // ── 管
    const tu = this.tube.uniforms;
    this.tube.mesh.visible = P.tubeOp > 0.003;
    if (this.tube.mesh.visible) this.tube.setMorph(P.tubeMorph);
    tu.uOpacity.value = P.tubeOp;
    tu.uProgress.value = 1;
    tu.uStart.value = P.tubeStart;
    tu.uThick.value = P.tubeThick;
    tu.uHide.value = P.tubeHide;
    tu.uTime.value = tm;
    // ── 虹膜
    const I = this.I, ui = I.uniforms;
    I.setVisible(P.iOp > 0.003);
    this.irisRing.mesh.visible = this.irisHalo.mesh.visible = P.iOp > 0.003;
    if (!(P.iOp > 0.003)) this.irisGhost.mesh.visible = false;
    if (I.group.visible) {
      ui.uTime.value = tm; ui.uAudio.value = au;
      ui.uOpacity.value = P.iOp;
      ui.uTEnd.value = P.iTEnd;
      ui.uTipGlow.value = P.iTip;
      ui.uTipSize.value = 3.2;
      ui.uTipMode.value = P.iRimB > 0.5 ? 0 : 1;
      ui.uRimBias.value = P.iRimB;
      ui.uBaseWidth.value = P.iW;
      // 密度补偿：光环很小时上千根光纤挤在一起，按半径压低亮度，避免叠加成白
      ui.uGain.value = P.iGain * Math.min(1, Math.max(0.05, P.iR / 1.3));
      ui.uFocus.value = focusBase; ui.uDof.value = P.dof * 0.5;
      ui.uDome.value.set(P.iTh0, P.iTh1, P.iTwist, P.iR);
      ui.uSpin.value = tm * 0.03;
      I.group.position.set(P.iPX, P.iPY, P.iPZ);
      I.group.rotation.set(P.iRX, 0, 0);
      const squash = Math.max(0.2, Math.cos(P.iRX));
      this.irisRing.uniforms.uSquash.value = squash;
      this.irisGhost.uniforms.uSquash.value = Math.min(1, squash + 0.25);
      this.irisRing.mesh.position.set(P.iPX, P.iPY, P.iPZ);
      this.irisRing.uniforms.uScale.value = P.iR * 1.55;
      this.irisRing.uniforms.uOpacity.value = P.iRing * P.iOp;
      this.irisHalo.mesh.position.set(P.iPX, P.iPY, P.iPZ - 0.5);
      this.irisHalo.uniforms.uScale.value = P.iR * 1.25;
      this.irisHalo.uniforms.uOpacity.value = P.iHalo * P.iOp;
      this.irisGhost.mesh.visible = P.iGhost > 0.003;
      this.irisGhost.mesh.position.set(P.iPX, P.iPY - P.iR * 0.15, P.iPZ - 0.2);
      this.irisGhost.uniforms.uScale.value = P.iR * P.iGhostR;
      this.irisGhost.uniforms.uOpacity.value = P.iGhost * P.iOp;
    }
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
    this.bloom.strength = P.bloom * (1 + au * 0.25);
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

function introEase(x) {
  const t = Math.min(1, Math.max(0, x));
  return 1 - Math.pow(1 - t, 3);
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
