import * as THREE from 'three';
import { NeuronSystem } from './NeuronSystem.js';
import { NEURO_NET } from './neuroFormations.js';
import { mulberry32 } from '../scene/FiberSystem.js';

// 网络里的胞体：点精灵（带核），按放电事件闪亮
const SOMA_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute float aId;
uniform float uTime;
uniform vec2 uRes;
uniform float uPR;
uniform float uFocus;
uniform float uDof;
uniform float uMaxCoc;
uniform float uSize;
uniform float uOpacity;
uniform float uReveal;      // 0..1：胞体逐个出现
uniform float uSpikeAge[SPIKE_N];
uniform float uSpikeAmp[SPIKE_N];
uniform float uSpikeId[SPIKE_N];
uniform float uSpikeFrac;
uniform vec3 uColA;
uniform vec3 uColB;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vFlash;
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR);
  float base = uSize * uPR * (0.7 + 0.7 * aSeed.x) / max(depth, 0.5) * 10.0;
  float size = base + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / base, 0.0, 1.0);
  float f = 0.0;
  for (int k = 0; k < SPIKE_N; k++) {
    float age = uSpikeAge[k];
    if (age > 2.0) continue;
    if (hash11(aId + uSpikeId[k] * 3.17) > uSpikeFrac) continue;
    f += uSpikeAmp[k] * exp(-age * 5.5);
  }
  vFlash = f;
  float reveal = smoothstep(aSeed.y * 0.85, aSeed.y * 0.85 + 0.15, uReveal);
  vAlpha = uOpacity * reveal * pow(base / size, 1.3);
  vColor = mix(uColA, uColB, aSeed.z);
}
`;
const SOMA_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vFlash;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float body = smoothstep(0.62, 0.48, r);
  float rim = exp(-pow((r - 0.56) / 0.07, 2.0)) * 0.5;
  float nuc = smoothstep(0.3, 0.2, length(q - vec2(0.06, 0.04)));
  float halo = exp(-r * 3.5) * 0.5;
  float sharp = body * (0.75 - nuc * 0.35) + rim + halo;
  float soft = smoothstep(1.0, 0.7, r) * 0.5;
  float prof = mix(sharp, soft, vSoft);
  vec3 c = vColor * prof * (0.6 + vFlash * 2.2) + vec3(1.0) * vFlash * halo * 0.35;
  gl_FragColor = vec4(c * vAlpha, 1.0);
}
`;

/**
 * 神经网络：nodes（单位坐标）+ 近邻连接。连接用 NeuronSystem（NEURO_NET 形态）绘制，
 * 胞体用点精灵。update() 返回“本帧刚完成的连接”，供页面在节拍上播放钟琴并让该突触闪光。
 */
export class Network {
  constructor({ nodes, k = 2, maxLen = 1.2, seed = 1, spikeN = 8, segments = 36, bulge = 0.12, delayFn = null }) {
    const rand = mulberry32(seed);
    this.group = new THREE.Group();
    this.nodes = nodes;
    // 近邻连接（去重）
    const edges = [];
    const seen = new Set();
    for (let i = 0; i < nodes.length; i++) {
      const d = nodes.map((p, j) => [j, Math.hypot(p[0] - nodes[i][0], p[1] - nodes[i][1], p[2] - nodes[i][2])])
        .filter(([j, dd]) => j !== i && dd < maxLen).sort((a, b) => a[1] - b[1]).slice(0, k);
      for (const [j] of d) {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push(rand() < 0.5 ? [i, j] : [j, i]);
      }
    }
    this.edges = edges;
    const m = edges.length;
    const aA = new Float32Array(m * 3), aB = new Float32Array(m * 3);
    const delay = new Float32Array(m);
    edges.forEach(([i, j], e) => {
      aA.set(nodes[i], e * 3); aB.set(nodes[j], e * 3);
      delay[e] = delayFn ? delayFn(nodes[i], nodes[j], rand) : rand() * 0.75;
    });
    this.delay = delay;
    // 每条连接作为一根“主干”纤维（不分支）；aExtra.x = 延迟，aExtra.y = 来源胞体编号 + 1（放电参与一致）
    this.sys = new NeuronSystem({
      primaries: m, children: 0, grand: 0, segments, formationGLSL: NEURO_NET, seed: seed + 7, spikeN,
      primaryLen: [1, 1], renderOrder: 3,
      fiberAttribs: { aA: { size: 3, values: aA }, aB: { size: 3, values: aB } },
      extraFn: (f, i) => [delay[i], edges[i][0] + 1, 0, 0],
      extraUniforms: { uBulge: { value: bulge } },
    });
    const u = this.sys.uniforms;
    u.uGrowSpan.value = 0.25;
    u.uTermFlash.value = 0.8;
    u.uSpikeOrigin.value = 0;
    this.group.add(this.sys.group);

    // 胞体
    const n = nodes.length;
    const pos = new Float32Array(n * 3), sd = new Float32Array(n * 4), id = new Float32Array(n);
    nodes.forEach((p, i) => {
      pos.set(p, i * 3);
      sd.set([rand(), rand(), rand(), rand()], i * 4);
      id[i] = i + 1;
    });
    // 胞体按“最早连接的延迟”出现
    for (let i = 0; i < n; i++) {
      let dmin = 1;
      edges.forEach(([a, b], e) => { if (a === i || b === i) dmin = Math.min(dmin, delay[e]); });
      sd[i * 4 + 1] = dmin;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
    g.setAttribute('aId', new THREE.BufferAttribute(id, 1));
    this.somaUniforms = {
      uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uPR: { value: 1 },
      uFocus: { value: 10 }, uDof: { value: 0.6 }, uMaxCoc: { value: 40 }, uSize: { value: 2.2 },
      uOpacity: { value: 1 }, uReveal: { value: 0 },
      uSpikeAge: u.uSpikeAge, uSpikeAmp: u.uSpikeAmp, uSpikeId: u.uSpikeId, uSpikeFrac: u.uSpikeFrac,
      uColA: { value: new THREE.Color('#ffffff') }, uColB: { value: new THREE.Color('#ffffff') },
    };
    this.somata = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.somaUniforms, defines: { SPIKE_N: spikeN }, vertexShader: SOMA_VERT, fragmentShader: SOMA_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    this.somata.frustumCulled = false;
    this.somata.renderOrder = 4;
    this.group.add(this.somata);
    this.done = new Uint8Array(m);
  }

  setPalette(fiberPal, spike, somaA, somaB) {
    this.sys.setPalette(fiberPal, spike);
    this.somaUniforms.uColA.value.copy(somaA);
    this.somaUniforms.uColB.value.copy(somaB);
  }

  setRes(res, pr) {
    this.sys.uniforms.uRes.value.copy(res);
    this.sys.uniforms.uPR.value = pr;
    this.somaUniforms.uRes.value.copy(res);
    this.somaUniforms.uPR.value = pr;
  }

  /** grow：网络生长进度（uTEnd）。返回本帧新完成的连接编号；回滚时重置。 */
  update(grow) {
    const u = this.sys.uniforms;
    u.uTEnd.value = grow;
    this.somaUniforms.uReveal.value = Math.min(1, grow / 0.85);
    const span = u.uGrowSpan.value;
    const completed = [];
    for (let e = 0; e < this.edges.length; e++) {
      const te = (grow - this.delay[e]) / span;
      if (te >= 1 && !this.done[e]) { this.done[e] = 1; completed.push(e); }
      else if (te < 0.9 && this.done[e]) { this.done[e] = 0; this.sys.flashT[e] = -1; this.sys.flashAttr.needsUpdate = true; }
    }
    return completed;
  }

  /** 让第 e 条连接的突触在场景时间 t 闪光（与钟琴同拍） */
  flashAt(e, t) {
    this.sys.flashT[e] = t;
    this.sys.flashAttr.needsUpdate = true;
  }
}

// 节点生成：平板（首屏背景）与穹顶（尾声）
export function slabNodes(n, seed, { w = 6, h = 3.5, z0 = -2.5, dz = 1.6 } = {}) {
  const r = mulberry32(seed);
  const out = [];
  for (let i = 0; i < n; i++) out.push([(r() * 2 - 1) * w, (r() * 2 - 1) * h, z0 + (r() - 0.5) * dz]);
  return out;
}

export function domeNodes(n, seed) {
  const r = mulberry32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    // 单位球壳上（偏上半球、朝向镜头），半径 1.05–1.55
    const u = r() * 2 - 1;
    const th = Math.acos(Math.min(1, Math.max(-1, 0.15 + 0.85 * Math.abs(u)))) * (u < 0 ? -1 : 1);
    const ps = r() * Math.PI * 2;
    const rr = 1.05 + r() * 0.5;
    const x = Math.sin(th) * Math.cos(ps), y = Math.sin(th) * Math.sin(ps), z = Math.cos(th);
    out.push([x * rr, Math.abs(y) * rr * (r() < 0.82 ? 1 : -0.6), z * rr * 0.6 + 0.2]);
  }
  return out;
}
