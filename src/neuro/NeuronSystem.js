import * as THREE from 'three';
import {
  NEURO_COMMON_GLSL, NEURO_FUNCS_GLSL, NEURO_RIBBON_VERT, NEURO_RIBBON_FRAG,
  NEURO_TIP_VERT, NEURO_TIP_FRAG, NEURO_SPINE_VERT, NEURO_BEAD_VERT,
} from './neuronShader.js';
import { mulberry32 } from '../scene/FiberSystem.js';

/**
 * 一组神经突（树突 / 轴突）：
 *   primaries 根主干，每根生成 children 个一级分支、每个一级分支再生成 grand 个二级分支。
 *   子枝共享主干的 aSeed（沿主干路径），用 aBr1/aBr2 描述在何处分叉、朝哪个方向发散。
 * 可选：spines（每根纤维的树突棘/膨体数）、beads（沿纤维飞行的光点）、fiberAttribs（每根纤维的额外属性，例如网络连接端点）。
 */
export class NeuronSystem {
  constructor({
    primaries, children = 0, grand = 0, segments, formationGLSL, extraUniforms = {}, seed = 1,
    renderOrder = 0, spines = 0, beads = 0, spikeN = 8, fiberAttribs = null, extraFn = null, planar = 0,
    branchTb = [0.06, 0.55], childLen = [0.25, 0.65], grandLen = [0.12, 0.4], primaryLen = [0.75, 1.0],
  }) {
    const rand = mulberry32(seed);
    this.group = new THREE.Group();
    // planar：分支方向偏向画面平面（ang≈0/π），避免一半分支朝镜头方向发散而看不出分叉
    const spread = Math.PI * 2 * (1 - planar) + 0.9 * planar;
    const pickAng = (base) => base + (rand() < 0.5 ? 0 : Math.PI) * (planar > 0 ? 1 : 0) + (rand() - 0.5) * spread;

    // ── 生成纤维列表
    const fibers = [];
    for (let i = 0; i < primaries; i++) {
      const s = [rand(), rand(), rand(), rand()];
      const pLen = primaryLen[0] + rand() * (primaryLen[1] - primaryLen[0]);
      const root = { seed: s, br1: [2, 0, 0, 0], br2: [2, 0, 0, 0], span: [0, pLen], idx: i };
      fibers.push(root);
      for (let c = 0; c < children; c++) {
        const tb1 = branchTb[0] + rand() * (branchTb[1] - branchTb[0]) * pLen;
        const len1 = Math.min(1 - tb1, childLen[0] + rand() * (childLen[1] - childLen[0]));
        const ang1 = pickAng(0);
        const amp1 = 0.35 + rand() * 0.75;
        fibers.push({ seed: s, br1: [tb1, ang1, amp1, 0], br2: [2, rand() * 6.283, 0, 1], span: [tb1, tb1 + len1], idx: i });
        for (let g = 0; g < grand; g++) {
          const tb2 = tb1 + (0.12 + rand() * 0.7) * len1;
          if (tb2 > 0.97) continue;
          const len2 = Math.min(1 - tb2, grandLen[0] + rand() * (grandLen[1] - grandLen[0]));
          const ang2 = planar > 0 ? pickAng(0) : ang1 + (rand() - 0.5) * 2.4;
          const amp2 = 0.25 + rand() * 0.55;
          fibers.push({ seed: s, br1: [tb1, ang1, amp1, 0], br2: [tb2, ang2, amp2, 2], span: [tb2, tb2 + len2], idx: i });
        }
      }
    }
    this.fibers = fibers;
    const count = fibers.length;
    this.count = count;
    const extra = fibers.map((f, i) => (extraFn ? extraFn(f, i, rand) : [0, 0, 0, 0]));

    // ── 带状网格
    const pts = segments + 1;
    const vCount = count * pts * 2;
    const A = {
      aT: new Float32Array(vCount), aSide: new Float32Array(vCount),
      aSeed: new Float32Array(vCount * 4), aBr1: new Float32Array(vCount * 4), aBr2: new Float32Array(vCount * 4),
      aSpan: new Float32Array(vCount * 2), aExtra: new Float32Array(vCount * 4),
    };
    const fa = {};
    if (fiberAttribs) for (const [k, d] of Object.entries(fiberAttribs)) fa[k] = { size: d.size, arr: new Float32Array(vCount * d.size), src: d.values };
    const index = new Uint32Array(count * segments * 6);
    let v = 0, ii = 0;
    for (let f = 0; f < count; f++) {
      const F = fibers[f];
      const base = v;
      for (let p = 0; p < pts; p++) {
        for (let side = -1; side <= 1; side += 2) {
          A.aT[v] = p / segments;
          A.aSide[v] = side;
          A.aSeed.set(F.seed, v * 4); A.aBr1.set(F.br1, v * 4); A.aBr2.set(F.br2, v * 4);
          A.aSpan.set(F.span, v * 2); A.aExtra.set(extra[f], v * 4);
          for (const k in fa) fa[k].arr.set(fa[k].src.subarray(f * fa[k].size, f * fa[k].size + fa[k].size), v * fa[k].size);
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
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vCount * 3), 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(A.aT, 1));
    geo.setAttribute('aSide', new THREE.BufferAttribute(A.aSide, 1));
    for (const k of ['aSeed', 'aBr1', 'aBr2', 'aExtra']) geo.setAttribute(k, new THREE.BufferAttribute(A[k], 4));
    geo.setAttribute('aSpan', new THREE.BufferAttribute(A.aSpan, 2));
    for (const k in fa) geo.setAttribute(k, new THREE.BufferAttribute(fa[k].arr, fa[k].size));
    geo.setIndex(new THREE.BufferAttribute(index, 1));

    this.uniforms = {
      uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uPR: { value: 1 },
      uBaseWidth: { value: 1.25 }, uFocus: { value: 10 }, uDof: { value: 1 }, uMaxCoc: { value: 46 },
      uOpacity: { value: 1 }, uTEnd: { value: 1 }, uEndJitter: { value: 0 }, uGrowSpan: { value: 1 },
      uTipGlow: { value: 0 }, uTipCone: { value: 1 }, uTermFlash: { value: 0 }, uAudio: { value: 0 },
      uNearFade: { value: 2.2 }, uGain: { value: 0.3 }, uHaloW: { value: 4 }, uHaloI: { value: 0.2 },
      uTaperEnd: { value: 0.45 }, uOrderThin: { value: 0.68 }, uBranchScale: { value: 1 },
      uBranchTau: { value: 0.05 }, uBranchLin: { value: 0.6 }, uTaperStart: { value: 1 }, uTaperLen: { value: 1 },
      uUniqueSeed: { value: 0 }, uMyelin: { value: 0 }, uNodes: { value: 14 },
      uSpikeAge: { value: new Float32Array(spikeN).fill(99) }, uSpikeAmp: { value: new Float32Array(spikeN) },
      uSpikeId: { value: new Float32Array(spikeN) }, uSpikeSpeed: { value: 1.6 }, uSpikeW: { value: 0.035 },
      uSpikeFrac: { value: 0.35 }, uSpikeGain: { value: 1 }, uSpikeOrigin: { value: 0 },
      uColCore: { value: new THREE.Color('#ffffff') }, uColMain: { value: new THREE.Color('#a58bff') },
      uColDeep: { value: new THREE.Color('#6f4bea') }, uColCool: { value: new THREE.Color('#5263f0') },
      uColAccA: { value: new THREE.Color('#e86fb0') }, uColAccB: { value: new THREE.Color('#6aa8f5') },
      uColSpike: { value: new THREE.Color('#ffffff') },
      uTipSize: { value: 5 }, uTipMode: { value: 0 },
      uSpineLen: { value: 0.03 }, uSpineSize: { value: 2.2 }, uSpineGlow: { value: 0.5 }, uSpineFlash: { value: 1.5 },
      uBeadSize: { value: 4 }, uBeadSpeed: { value: 0.08 }, uBeadGlow: { value: 0 }, uBeadMaxCoc: { value: 90 },
      ...extraUniforms,
    };
    const defines = { SPIKE_N: spikeN };
    const head = NEURO_COMMON_GLSL + '\n' + formationGLSL + '\n' + NEURO_FUNCS_GLSL + '\n';
    const mat = (vs, fs) => new THREE.ShaderMaterial({
      uniforms: this.uniforms, defines, vertexShader: head + vs, fragmentShader: fs,
      side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.material = mat(NEURO_RIBBON_VERT, NEURO_RIBBON_FRAG);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.group.add(this.mesh);

    // ── 生长锥 / 终末
    const per = (n, size, fill) => new THREE.BufferAttribute(fill || new Float32Array(n * size), size);
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', per(count, 3));
    const fillPerFiber = (key, size, getter) => {
      const arr = new Float32Array(count * size);
      for (let f = 0; f < count; f++) arr.set(getter(fibers[f], f), f * size);
      return arr;
    };
    const perFiberAttrs = (g, rep = 1, idxOf = (k) => k) => {
      const n = count * rep;
      const mk = (size, getter) => {
        const arr = new Float32Array(n * size);
        for (let k = 0; k < n; k++) arr.set(getter(Math.floor(idxOf(k))), k * size);
        return arr;
      };
      g.setAttribute('aSeed', new THREE.BufferAttribute(mk(4, (f) => fibers[f].seed), 4));
      g.setAttribute('aBr1', new THREE.BufferAttribute(mk(4, (f) => fibers[f].br1), 4));
      g.setAttribute('aBr2', new THREE.BufferAttribute(mk(4, (f) => fibers[f].br2), 4));
      g.setAttribute('aSpan', new THREE.BufferAttribute(mk(2, (f) => fibers[f].span), 2));
      g.setAttribute('aExtra', new THREE.BufferAttribute(mk(4, (f) => extra[f]), 4));
      if (fiberAttribs) for (const [k, d] of Object.entries(fiberAttribs)) g.setAttribute(k, new THREE.BufferAttribute(mk(d.size, (f) => d.values.subarray(f * d.size, f * d.size + d.size)), d.size));
    };
    perFiberAttrs(tGeo);
    this.flashT = new Float32Array(count).fill(-1);
    this.flashAttr = new THREE.BufferAttribute(this.flashT, 1).setUsage(THREE.DynamicDrawUsage);
    tGeo.setAttribute('aFlashT', this.flashAttr);
    this.tips = new THREE.Points(tGeo, mat(NEURO_TIP_VERT, NEURO_TIP_FRAG));
    this.tips.frustumCulled = false;
    this.tips.renderOrder = renderOrder + 1;
    this.group.add(this.tips);

    // ── 树突棘 / 膨体
    if (spines > 0) {
      const n = count * spines;
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', per(n, 3));
      perFiberAttrs(sGeo, spines, (k) => k / spines);
      const sp = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        const F = fibers[Math.floor(k / spines)];
        const t = F.span[0] + (0.04 + 0.94 * rand()) * (F.span[1] - F.span[0]);
        sp.set([t, rand() * Math.PI * 2, 0.6 + rand() * 0.8, 0.6 + rand() * 0.9], k * 4);
      }
      sGeo.setAttribute('aSp', new THREE.BufferAttribute(sp, 4));
      this.spines = new THREE.Points(sGeo, mat(NEURO_SPINE_VERT, NEURO_TIP_FRAG));
      this.spines.frustumCulled = false;
      this.spines.renderOrder = renderOrder + 1;
      this.group.add(this.spines);
    }

    // ── 飞行光点
    if (beads > 0) {
      const n = count * beads;
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', per(n, 3));
      perFiberAttrs(bGeo, beads, (k) => k / beads);
      const ph = new Float32Array(n);
      for (let k = 0; k < n; k++) ph[k] = ((k % beads) + rand() * 0.8) / beads;
      bGeo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
      this.beads = new THREE.Points(bGeo, mat(NEURO_BEAD_VERT, NEURO_TIP_FRAG));
      this.beads.frustumCulled = false;
      this.beads.renderOrder = renderOrder + 2;
      this.group.add(this.beads);
    }
    void fillPerFiber;
  }

  // 由场景每帧写入最近的放电事件（来自音乐时钟）
  setSpikes(events) {
    const u = this.uniforms;
    const N = u.uSpikeAge.value.length;
    for (let k = 0; k < N; k++) {
      const e = events[k];
      u.uSpikeAge.value[k] = e ? e.age : 99;
      u.uSpikeAmp.value[k] = e ? e.amp : 0;
      u.uSpikeId.value[k] = e ? e.id : 0;
    }
  }

  setPalette(p, spike) {
    const u = this.uniforms;
    u.uColCore.value.copy(p.core);
    u.uColMain.value.copy(p.main);
    u.uColDeep.value.copy(p.deep);
    u.uColCool.value.copy(p.cool);
    u.uColAccA.value.copy(p.accA);
    u.uColAccB.value.copy(p.accB);
    u.uColSpike.value.copy(spike || p.core);
  }

  setVisible(v) {
    this.group.visible = v;
  }
}
