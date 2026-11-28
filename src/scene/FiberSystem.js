import * as THREE from 'three';
import { COMMON_UNIFORMS_GLSL, RIBBON_VERT, RIBBON_FRAG, TIP_VERT, TIP_FRAG, BEAD_VERT } from './fiberShader.js';

/**
 * 一组光纤：N 根 × S 段的带状网格 + 每根一个端点亮点。
 * formationGLSL 需定义：vec3 formation(float t, vec4 s) 与 vec3 fiberColor(float t, vec4 s)
 */
export class FiberSystem {
  constructor({ count, segments, formationGLSL, extraUniforms = {}, seed = 1, seedFn = null, renderOrder = 0, beads = 0 }) {
    this.count = count;
    this.segments = segments;
    this.group = new THREE.Group();

    const rand = mulberry32(seed);
    const pts = segments + 1;
    const vCount = count * pts * 2;
    const aT = new Float32Array(vCount);
    const aSide = new Float32Array(vCount);
    const aSeed = new Float32Array(vCount * 4);
    const position = new Float32Array(vCount * 3);
    const index = new Uint32Array(count * segments * 6);
    const fiberSeeds = new Float32Array(count * 4);

    let v = 0;
    let ii = 0;
    for (let f = 0; f < count; f++) {
      const s = seedFn ? seedFn(f, rand) : [rand(), rand(), rand(), rand()];
      fiberSeeds.set(s, f * 4);
      const base = v;
      for (let p = 0; p < pts; p++) {
        const t = p / segments;
        for (let side = -1; side <= 1; side += 2) {
          aT[v] = t;
          aSide[v] = side;
          aSeed.set(s, v * 4);
          v++;
        }
      }
      for (let p = 0; p < segments; p++) {
        const a = base + p * 2;
        index[ii++] = a; index[ii++] = a + 1; index[ii++] = a + 2;
        index[ii++] = a + 1; index[ii++] = a + 3; index[ii++] = a + 2;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    geo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 4));
    geo.setIndex(new THREE.BufferAttribute(index, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uPR: { value: 1 },
      uBaseWidth: { value: 1.25 },
      uFocus: { value: 10 },
      uDof: { value: 1 },
      uMaxCoc: { value: 46 },
      uOpacity: { value: 1 },
      uTEnd: { value: 1 },
      uEndJitter: { value: 0.0 },
      uTipGlow: { value: 0 },
      uPulse: { value: 0 },
      uAudio: { value: 0 },
      uNearFade: { value: 2.2 },
      uGain: { value: 0.3 },
      uHaloW: { value: 4.0 },
      uHaloI: { value: 0.22 },
      uColCore: { value: new THREE.Color('#ffffff') },
      uColMain: { value: new THREE.Color('#a58bff') },
      uColDeep: { value: new THREE.Color('#6f4bea') },
      uColCool: { value: new THREE.Color('#5263f0') },
      uColAccA: { value: new THREE.Color('#e86fb0') },
      uColAccB: { value: new THREE.Color('#6aa8f5') },
      uTipSize: { value: 5 },
      uTipMode: { value: 0 },
      uBeadSize: { value: 4 },
      uBeadSpeed: { value: 0.1 },
      uBeadGlow: { value: 0 },
      uBeadMaxCoc: { value: 90 },
      ...extraUniforms,
    };

    const header = COMMON_UNIFORMS_GLSL + '\n' + formationGLSL + '\n';
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: header + RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.group.add(this.mesh);

    // 端点亮点
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    tGeo.setAttribute('aSeed', new THREE.BufferAttribute(fiberSeeds, 4));
    this.tipMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: header + TIP_VERT,
      fragmentShader: TIP_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.tips = new THREE.Points(tGeo, this.tipMaterial);
    this.tips.frustumCulled = false;
    this.tips.renderOrder = renderOrder + 1;
    this.group.add(this.tips);

    // 飞行光珠：每根光纤 beads 个
    if (beads > 0) {
      const n = count * beads;
      const bGeo = new THREE.BufferGeometry();
      const bSeed = new Float32Array(n * 4);
      const bPhase = new Float32Array(n);
      for (let f = 0, k = 0; f < count; f++) {
        for (let j = 0; j < beads; j++, k++) {
          bSeed.set(fiberSeeds.subarray(f * 4, f * 4 + 4), k * 4);
          bPhase[k] = (j + rand() * 0.8) / beads;
        }
      }
      bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      bGeo.setAttribute('aSeed', new THREE.BufferAttribute(bSeed, 4));
      bGeo.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
      this.beadMaterial = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: header + BEAD_VERT,
        fragmentShader: TIP_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      });
      this.beads = new THREE.Points(bGeo, this.beadMaterial);
      this.beads.frustumCulled = false;
      this.beads.renderOrder = renderOrder + 2;
      this.group.add(this.beads);
    }
  }

  setPalette(p) {
    const u = this.uniforms;
    u.uColCore.value.copy(p.core);
    u.uColMain.value.copy(p.main);
    u.uColDeep.value.copy(p.deep);
    u.uColCool.value.copy(p.cool);
    u.uColAccA.value.copy(p.accA);
    u.uColAccB.value.copy(p.accB);
  }

  setVisible(v) {
    this.group.visible = v;
  }
}

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
