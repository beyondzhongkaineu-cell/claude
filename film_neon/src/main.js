// 《不燃之光 · GEMINI 4 NEON》（粉丝自制概念宣传片）—— 逐帧确定性渲染入口
// 页面参数：?w=1920&h=1080（输出尺寸）&T=秒（定格预览）&grain=颗粒强度
import * as THREE from 'three';
import { makeNoise3D } from './glsl.js';
import { Post } from './post.js';
import { Dust, Flame, Tube, Arcs, Micro, Burst, Plasma, Glows } from './systems3d.js';
import { Spectrum, City, Sign } from './overlay2d.js';
import { Text, CN_FONT, EN_FONT } from './text2d.js';
import { Music } from './music.js';
import { EL, ELECTRON, mul3, mix3 } from './colors.js';
import * as D from './director.js';
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3 } from './util.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920;
const H = +qs.get('h') || 1080;
const portrait = H > W;
const GRAIN = qs.has('grain') ? +qs.get('grain') : portrait ? 0.008 : 0.012;
const BOX = portrait ? 0 : 0.1215;

let R, post, music, camera, mcam, G;
let dust, flC, flH, tubeAr, tubeNe, arcs, glows, micro, mglows, burst, plasma, parcs, wglows, spectrum, city, sign, text;
let benchScene, world, microScene, windInt;
const tmp = new THREE.Vector3();
const NE = D.P.Ne;
const rgb = (a) => a;

async function init() {
  await Promise.all([
    document.fonts.load(`500 40px ${CN_FONT}`, '光'), document.fonts.load(`900 40px ${CN_FONT}`, '发光'),
    document.fonts.load(`400 20px ${EN_FONT}`, 'NEON'), document.fonts.load(`700 20px ${EN_FONT}`, 'NEON'),
  ]);
  music = new Music(await (await fetch('events.json')).json());
  const canvas = document.getElementById('c');
  canvas.width = W;
  canvas.height = H;
  R = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  R.setPixelRatio(1);
  R.setSize(W, H, false);
  R.autoClear = false;
  R.outputColorSpace = THREE.LinearSRGBColorSpace;
  const noise = makeNoise3D();
  G = {
    uNoise: { value: noise }, uTime: { value: 0 }, uPx: { value: 1 }, uFocus: { value: 6 }, uCoc: { value: 0.04 },
    uRefl: { value: 0 }, uFloorY: { value: D.FLOOR_Y },
    uBeamO: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uBeamD: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
    uBeamP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uBeamQ: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(5, 0, 0, 0)) },
    uBeamC: { value: new THREE.Vector3(1.0, 0.97, 0.94) },
    uL: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    uLC: { value: Array.from({ length: 6 }, () => new THREE.Vector3(1, 1, 1)) },
  };
  post = new Post(R, W, H, noise);
  for (const k of ['uBeamO', 'uBeamD', 'uBeamP', 'uBeamQ', 'uTime', 'uBeamC']) post.beamUniforms[k] = G[k];
  camera = new THREE.PerspectiveCamera(40, W / H, 0.02, 600);
  mcam = new THREE.PerspectiveCamera(46, W / H, 0.05, 200);

  benchScene = new THREE.Scene();
  world = new THREE.Scene();
  microScene = new THREE.Scene();

  flC = new Flame(G, 21, 7000);
  flC.setColors(EL.C.body, EL.C.cone, [1.0, 0.28, 0.06]);
  flH = new Flame(G, 23, 6000);
  flH.setColors(mul3(EL.H.body, 0.55), [0.55, 0.72, 1.0], [0.42, 0.4, 0.95]);
  tubeAr = new Tube(G, 61);
  tubeNe = new Tube(G, 63);
  for (const [t, p] of [[tubeAr, D.P.Ar], [tubeNe, NE]]) {
    t.u.uPos.value.set(p.x, p.y, p.z);
    t.u.uLen.value = D.TUBE_LEN;
  }
  tubeAr.u.uPlasmaC.value.set(...EL.Ar.body);
  tubeNe.u.uPlasmaC.value.set(...EL.Ne.body);
  arcs = new Arcs(G, 12);
  glows = new Glows(G);
  benchScene.add(flC.flame, flC.sparks, flH.flame, flH.sparks, tubeAr.points, tubeNe.points, arcs.points, glows.obj);

  dust = new Dust(G, portrait ? 50000 : 60000);
  burst = new Burst(G, 41, 60000);
  burst.u.uCol.value.set(...EL.Ne.body);
  burst.u.uCol2.value.set(1.0, 0.62, 0.35);
  plasma = new Plasma(G, portrait ? 52 : 60);
  plasma.u.uCol.value.set(...EL.Ne.body);
  parcs = new Arcs(G, 8, 160, 40);
  wglows = new Glows(G);
  world.add(dust.points, dust.lines, plasma.points, burst.points, burst.lines, parcs.points, wglows.obj);

  micro = new Micro(G);
  micro.u.uNeC.value.set(...EL.Ne.body);
  mglows = new Glows(G);
  microScene.add(micro.atoms, micro.electrons, mglows.obj);

  spectrum = new Spectrum(G, W, H);
  city = new City(G, W, H, music);
  sign = new Sign(G, W, H);
  text = new Text(G, W, H, BOX);
  windInt = new D.Integrator(D.windVel);
  renderAt(0.5, 0);
  return { W, H };
}

function setCam(cam, c) {
  cam.fov = c.fov;
  cam.aspect = W / H;
  cam.position.set(c.pos.x, c.pos.y, c.pos.z);
  cam.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
  cam.lookAt(c.tgt.x, c.tgt.y, c.tgt.z);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  G.uPx.value = H / (2 * Math.tan((c.fov * Math.PI) / 360));
}

function project(cam, p) {
  tmp.set(p.x, p.y, p.z).project(cam);
  return { x: tmp.x * 0.5 + 0.5, y: tmp.y * 0.5 + 0.5, behind: tmp.z > 1 };
}

const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const setL = (i, p, I, c) => {
  G.uL.value[i].set(p.x, p.y, p.z, Math.max(0, I));
  G.uLC.value[i].set(c[0], c[1], c[2]);
};

export function renderAt(T, frame = 0) {
  G.uTime.value = T;
  const c = D.camera(T, portrait);
  setCam(camera, c);
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const e = D.elements(T, music);
  const benchOn = T < D.T_MICRO1;
  const plasmaOn = T >= 31.98 && T < 48.6;
  const microOn = T >= D.T_MICRO0 && T < 32.05;

  // ---------- 光源（照亮尘埃与玻璃）
  let plasmaI = 0;
  if (plasmaOn) plasmaI = sstep(31.98, 32.5, T) * (1 - 0.7 * win(T, 43.6, 44.4, 47.2, 47.6)) * (1 - sstep(47.6, 48.5, T));
  const hitP = music.pulse(['hit', 'big', 'drop', 'crash'], T, 0.2);
  setL(0, add(D.P.C, v3(0, 0.45, 0)), e.C.light * 0.9, EL.C.body);
  setL(1, add(D.P.H, v3(0, 0.45, 0)), e.H.light * 0.45, EL.H.body);
  setL(2, D.P.Ar, e.Ar.light * 0.55, EL.Ar.body);
  setL(3, NE, benchOn ? e.Ne.light * 0.8 : plasmaI * (2.4 + 1.2 * hitP), EL.Ne.body);
  setL(4, NE, benchOn ? 0.25 * e.Ne.charge * (0.3 + e.Ne.snare) + 0.45 * Math.exp(-Math.max(0, T - 24) / 0.2) * (T >= 24 ? 1 : 0) : 0, ELECTRON);
  setL(5, v3(0, 0, 0), 0, [1, 1, 1]);

  // ---------- 开场光束
  const B = D.beams(T);
  for (let i = 0; i < 4; i++) {
    const b = B[i];
    if (!b || b.I <= 0) { G.uBeamP.value[i].set(0, 0, 0, 0); continue; }
    G.uBeamO.value[i].set(b.o.x, b.o.y, b.o.z);
    G.uBeamD.value[i].set(b.d.x, b.d.y, b.d.z);
    G.uBeamP.value[i].set(b.r, b.I, b.sh, b.rot);
    G.uBeamQ.value[i].set(b.blades, b.bars, 0, 0);
  }

  // ---------- 尘埃
  const du = dust.u;
  const big = T >= 31.98;
  du.uBox.value.set(big ? 16 : 5.5, big ? 10 : 3.5, big ? 16 : 5.5);
  du.uCenter.value.copy(camera.position).addScaledVector(fwd, big ? 12 : 4.5);
  const wi = windInt.at(T);
  du.uDrift.value.set(wi.x * (big ? 3 : 1), wi.y, wi.z);
  du.uTurb.value = big ? 1.8 : 0.5;
  du.uAmb.value = big ? 0.03 : 0.012;
  du.uAmbC.value.set(...(big ? [1.0, 0.5, 0.35] : [0.7, 0.72, 0.8]));
  du.uSize.value = big ? 0.045 : 0.011;
  du.uFall.value = big ? 0.025 : 0.9;
  du.uGain.value = big ? 1.2 : 1.6;
  const wv = D.windVel(T);
  du.uStreak.value.set(wv.x * 0.04, wv.y * 0.04, 0);
  du.uStreakGain.value = T > 24 && T < 26 ? 0.3 * Math.exp(-(T - 24) / 0.6) : 0;
  G.uFocus.value = big ? 14 : Math.max(0.6, camera.position.distanceTo(tmp.set(T < 12 ? D.P.C.x : T < 16 ? -1.0 : NE.x, 0.2, 0)));
  G.uCoc.value = big ? 0.05 : 0.03;
  dust.visible = T < D.T_MICRO1 || (T >= 31.98 && T < 48.4);

  // ---------- 火焰
  const setFlame = (fl, p, s, opt) => {
    const u = fl.u;
    u.uPos.value.set(p.x, p.y, p.z);
    u.uFlameI.value = s.I;
    u.uScale.value = s.scale;
    u.uWind.value = s.wind;
    u.uSparkI.value = s.spark;
    u.uConeI.value = opt.cone;
    u.uH.value = opt.h;
    u.uW.value = opt.w;
    u.uRate.value = opt.rate;
    fl.visible = benchOn && s.I > 0;
  };
  setFlame(flC, D.P.C, e.C, { cone: 1.1, h: 1.15, w: 1.0, rate: 1.0 });
  setFlame(flH, D.P.H, e.H, { cone: 0.9, h: 1.05, w: 0.75, rate: 1.15 });

  // ---------- 放电管
  const glassTint = [0.06, 0.06, 0.07];
  for (const [t, s, k] of [[tubeAr, e.Ar, 'Ar'], [tubeNe, e.Ne, 'Ne']]) {
    const u = t.u;
    u.uPlasmaI.value = s.I * (k === 'Ar' ? 0.85 : 1.1);
    u.uElecI.value = k === 'Ne' && T > 24 ? Math.max(s.elec, 0.16 * (1 - sstep(26.4, 27.2, T))) : s.elec;
    u.uGlassC.value.set(...glassTint);
    u.uGlassI.value = k === 'Ne' ? 2.4 : 1.0;
    t.visible = benchOn;
  }

  // ---------- 电弧（氖管充电、电涌）
  arcs.begin();
  if (benchOn) {
    const ch = e.Ne.charge;
    const q = Math.floor(T * 15);
    const bot = add(NE, v3(0, -D.TUBE_LEN * 0.42, 0)), top = add(NE, v3(0, D.TUBE_LEN * 0.42, 0));
    if (ch > 0.01 && T < 24) {
      const I = (0.08 + 0.9 * e.Ne.snare) * ch;
      arcs.add(bot, top, I, q * 0.137 + 0.1, 0.035, 0.007, ELECTRON);
      if (e.Ne.snare > 0.3) arcs.add(bot, top, I * 0.6, q * 0.291 + 0.6, 0.05, 0.006, ELECTRON);
    }
    if (T >= 24 && T < 24.6) {
      const I = 3.2 * Math.exp(-(T - 24) / 0.14);
      const q2 = Math.floor(T * 24);
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + 0.3, el = (k % 3) * 0.5 - 0.3;
        const L = 0.75 + 0.3 * Math.sin(k * 2.1);
        const tip = add(NE, v3(Math.cos(a) * Math.cos(el) * L, Math.sin(el) * L * 0.9, Math.sin(a) * Math.cos(el) * L * 0.6));
        arcs.add(add(NE, v3(0, (k % 2 ? 0.5 : -0.5), 0)), tip, I * (0.6 + 0.4 * ((k * 7) % 3) / 2), q2 * 0.173 + k * 0.31, 0.09, 0.011, k % 3 === 0 ? [1.0, 0.45, 0.25] : ELECTRON);
      }
      arcs.add(bot, top, I * 1.2, q2 * 0.11, 0.04, 0.012, [1.0, 0.5, 0.3]);
    }
  }
  arcs.end();

  // ---------- 台面光晕
  glows.begin();
  if (benchOn) {
    const cI = e.C.I, hI = e.H.I;
    if (cI > 0) {
      glows.add(add(D.P.C, v3(0, 0.38, 0)), 1.6 * e.C.scale, 0.16 * cI, EL.C.body);
      glows.add(add(D.P.C, v3(0, 0.05, 0)), 0.28, 0.5 * cI, EL.C.cone);
    }
    if (T >= 7.98 && T < 9) glows.add(add(D.P.C, v3(0, 0.1, 0)), 2.6, 2.0 * Math.exp(-(T - 7.98) / 0.22), [1.0, 0.7, 0.4]);
    if (hI > 0) glows.add(add(D.P.H, v3(0, 0.35, 0)), 1.4, 0.12 * hI, EL.H.body);
    if (T >= 9.98 && T < 11) glows.add(add(D.P.H, v3(0, 0.1, 0)), 2.0, 1.4 * Math.exp(-(T - 9.98) / 0.2), [0.6, 0.75, 1.0]);
    for (const [p, s, col] of [[D.P.Ar, e.Ar, EL.Ar.body], [NE, e.Ne, EL.Ne.body]]) {
      if (s.I > 0) for (const dy of [-0.5, 0, 0.5]) glows.add(add(p, v3(0, dy, 0)), 1.3, 0.12 * s.I, col);
      if (s.elec > 0.01) {
        glows.add(add(p, v3(0, -D.TUBE_LEN * 0.44, 0)), 0.35, 0.6 * s.elec, ELECTRON);
        glows.add(add(p, v3(0, D.TUBE_LEN * 0.44, 0)), 0.35, 0.6 * s.elec, ELECTRON);
      }
    }
  }
  glows.end();

  // ---------- 管内微观世界
  if (microOn) {
    const m = D.micro(T, music);
    const mc = D.microCamera(T, portrait);
    setCam(mcam, mc);
    const mu = micro.u;
    mu.uCenter.value.set(mc.pos.x, mc.pos.y, mc.pos.z - 7);
    mu.uAtomI.value = m.atomI;
    mu.uExcite.value = m.exc;
    mu.uFlow.value = m.flow;
    mu.uSpeed.value = m.speed;
    mu.uConv.value = m.conv;
    mu.uConvC.value.set(0, 0, 0);
    micro.visible = true;
    mglows.begin();
    // 静默中的“第一颗光子”：一个电子撞上一个原子
    const tH = 30.55;
    if (T > 30.2 && T < tH + 1.3) {
      const u = clamp((T - 30.2) / (tH - 30.2));
      const ex = lerp(-6.5, 0.35, u);
      if (T < tH) mglows.add(v3(ex, 1.0, 0), 0.25, 1.4, ELECTRON);
      mglows.add(v3(0.35, 1.0, 0), 0.12, 0.6, [0.35, 0.38, 0.45]);
      if (T >= tH) {
        const d = T - tH;
        mglows.add(v3(0.35, 1.0, 0), 0.9 + d * 0.8, 3.2 * Math.exp(-d / 0.45), EL.Ne.body);
        mglows.add(v3(0.35, 1.0, 0), 0.18, 2.5 * Math.exp(-d / 0.3), [1.0, 0.7, 0.5]);
      }
    }
    if (T > 31.3) mglows.add(v3(0, 0, 0), 0.5 + 2.2 * m.conv, 0.4 + 1.2 * Math.pow(m.conv, 2), mix3(EL.Ne.body, [1, 0.6, 0.4], m.conv));
    mglows.end();
  } else micro.visible = false;

  // ---------- 爆发
  const bu = burst.u;
  bu.uT0.value = 32.0;
  bu.uC.value.set(NE.x, NE.y, NE.z);
  bu.uI.value = 0.85;
  bu.uRingI.value = 1.6;
  bu.uSpeed.value = 0.55;
  bu.uRight.value.copy(right);
  bu.uUp.value.copy(up);
  burst.visible = T > 31.97 && T < 40;

  // ---------- 等离子球
  const pu = plasma.u;
  pu.uC.value.set(NE.x, NE.y, NE.z);
  pu.uI.value = plasmaI * 1.05;
  pu.uR.value = 6.2;
  pu.uReach.value = easeOut(prog(T, 32.0, 33.6)) * (1 + 0.06 * music.pulse(['hit', 'big'], T, 0.25));
  pu.uBurst.value = easeIn(prog(T, 47.4, 48.6));
  pu.uWiggle.value = 1 + 0.8 * music.pulse('snare', T, 0.12);
  const hits = music.recent(['hit', 'drop', 'crash', 'spec'], T, 6, 3.0);
  for (let i = 0; i < 6; i++) {
    const h = hits[i];
    pu.uHits.value[i].set(h ? h.t : -99, h ? h.v * (h.kind === 'hit' ? 0.7 : h.kind === 'spec' ? 0.35 : 1.2) : 0);
  }
  plasma.visible = plasmaOn;

  // 等离子球上的电弧：每记军鼓两道
  parcs.begin();
  if (plasmaOn && T < 47.5) {
    for (const s of music.recent('snare', T, 2, 0.14)) {
      const age = T - s.t;
      const q = Math.round(s.t * 8);
      for (let k = 0; k < 2; k++) {
        const a = q * 1.7 + k * 2.4, b = q * 0.9 + k;
        const dir = v3(Math.cos(a) * Math.cos(Math.sin(b)), Math.sin(Math.sin(b) * 1.2), Math.sin(a) * Math.cos(Math.sin(b)));
        parcs.add(NE, add(NE, v3(dir.x * 6.5, dir.y * 6.5, dir.z * 6.5)), 1.6 * Math.exp(-age / 0.06) * plasmaI, q * 0.31 + k * 0.7 + Math.floor(T * 30) * 0.013, 0.12, 0.035, [1.0, 0.55, 0.4]);
      }
    }
  }
  parcs.end();

  wglows.begin();
  if (plasmaOn) {
    wglows.add(NE, 3.2, 0.9 * plasmaI * (1 + 0.6 * hitP), [1.0, 0.45, 0.25]);
    wglows.add(NE, 0.9, 1.6 * plasmaI, [1.0, 0.8, 0.7]);
    if (T < 34) wglows.add(NE, 3.2, 0.9 * Math.exp(-(T - 32) / 0.3), [1.0, 0.5, 0.3]);
  }
  wglows.end();

  // ---------- 光谱
  const specOn = T > 43.7 && T < 48.6;
  if (specOn) {
    const su = spectrum.u;
    const ev = music.list('spec');
    for (let i = 0; i < su.uOn.value.length; i++) su.uOn.value[i] = ev[i] ? ev[i].t : 99;
    su.uI.value = sstep(43.8, 44.1, T) * 2.2;
    su.uRain.value = sstep(43.7, 44.4, T) * (1 - sstep(47.4, 48.0, T));
    su.uUp.value = easeIn(prog(T, 47.4, 48.5));
  }

  // ---------- 城市
  const cityOn = T > 47.6;
  if (cityOn) {
    const cu = city.u;
    const shift = 0.35 * (1 - easeOut(prog(T, 47.8, 49.6)));
    cu.uShift.value = shift;
    city.silU.uSil.value = sstep(47.8, 48.6, T);
    const litFrac = city.signs.filter((s) => s.t0 <= T).length / city.signs.length;
    cu.uHz.value = (0.14 * sstep(48.6, 49.6, T) + 0.34 * litFrac + 0.1 * sstep(56, 60, T)) * (T > 63.1 ? lerp(1, 0.25, sstep(63.1, 63.9, T)) * (T > 64 ? 0 : 1) + (T > 64 ? lerp(0.25, 0.55, sstep(64, 66, T)) : 0) : 1);
    cu.uWin.value = sstep(48.3, 57, T) * 0.9 * (T > 63.1 ? (T > 64 ? lerp(0.1, 0.6, sstep(64.2, 66, T)) : lerp(1, 0.1, sstep(63.1, 63.8, T))) : 1);
    cu.uSignG.value = T < 63.1 ? 1 : T < 64 ? lerp(1, 0.06, sstep(63.1, 63.8, T)) : lerp(0.06, portrait ? 0.18 : 0.3, sstep(64.0, 65.0, T));
    cu.uNet.value = T < 63.1 ? 1 : T < 64 ? lerp(1, 0, sstep(63.1, 63.7, T)) : lerp(0, 0.25, sstep(64.5, 66, T));
    cu.uPulse.value = music.pulse('big', T, 0.3) + 0.3 * music.pulse('hit', T, 0.15) * sstep(48, 56, T) * (1 - sstep(59, 60, T));
    const lb = music.last('big', T);
    const tc = [EL.C.body, EL.H.body, EL.Ar.body, EL.Ne.body];
    if (lb && T < 63.8) {
      cu.uTint.value.set(...tc[lb.idx]);
      cu.uTintI.value = 1.5 * Math.exp(-(T - lb.t) / 0.45);
    } else cu.uTintI.value = 0;
  }

  // ---------- 片尾灯牌
  const signOn = T > 62.9;
  if (signOn) {
    const tOn = [];
    for (let i = 0; i < sign.nLetters; i++) tOn.push(sign.letterRow[i] === 0 ? 64.0 + 0.045 * i : 64.0);
    const L = sign.u.uLet.value;
    const fl = music.pulse('flick', T, 0.06);
    for (let i = 0; i < 16; i++) {
      if (i >= sign.nLetters) { L[i] = 0; continue; }
      const dt = T - tOn[i];
      if (dt >= 0) L[i] = 1 + 1.4 * Math.exp(-dt / 0.2);
      else L[i] = sign.letterRow[i] === 1 ? 1.4 * fl : 0;
    }
    sign.u.uGlass.value = sstep(62.9, 63.4, T);
    sign.u.uG.value = 1.0 * (1 - 0.15 * sstep(70, 71.5, T));
  }

  // ---------- 文字
  const tGlow = text.draw(T);

  // ================================================================ 渲染
  const lk = D.look(T, music, portrait);
  const hasBeams = T < 8.2 ? post.renderBeams(camera, T, 1.0) : false;
  R.setRenderTarget(post.scene);
  R.setClearColor(0x000000, 1);
  R.clear();
  if (hasBeams) post.addBeamsToScene(0.22);
  if (benchOn) {
    // 台面倒影（镜像渲染，强度随离台面的高度衰减）
    if (T > 7.9) {
      benchScene.scale.set(1, -1, 1);
      benchScene.position.set(0, 2 * D.FLOOR_Y, 0);
      benchScene.updateMatrixWorld(true);
      G.uRefl.value = 1;
      R.render(benchScene, camera);
      G.uRefl.value = 0;
      benchScene.scale.set(1, 1, 1);
      benchScene.position.set(0, 0, 0);
      benchScene.updateMatrixWorld(true);
    }
    R.render(benchScene, camera);
  }
  if (dust.points.visible || plasmaOn) R.render(world, camera);
  if (microOn) {
    post.dim(sstep(D.T_MICRO0, D.T_MICRO1, T));
    R.setRenderTarget(post.scene);
    R.render(microScene, mcam);
  }
  if (specOn) {
    R.setRenderTarget(post.scene);
    R.render(spectrum.scene, spectrum.cam);
  }
  if (cityOn) {
    R.setRenderTarget(post.scene);
    R.render(city.back, city.cam);
    R.render(city.sil, city.cam);
    R.render(city.front, city.cam);
  }
  if (signOn) {
    R.setRenderTarget(post.scene);
    R.render(sign.scene, sign.cam);
  }
  R.setRenderTarget(post.scene);
  R.render(text.scene, text.cam);
  post.addTextGlow(text.tex, tGlow * 0.5);

  // 体积光源
  let god = 0, sun = [0.5, 0.5];
  if (T >= 8 && T < 24) {
    const p = project(camera, add(D.P.C, v3(0, 0.3, 0)));
    if (!p.behind) { sun = [p.x, p.y]; god = 0.12 * e.C.I; }
  } else if (T >= 24 && T < 26.6) {
    const p = project(camera, NE);
    if (!p.behind) { sun = [p.x, p.y]; god = 0.5 * Math.exp(-(T - 24) / 0.3); }
  } else if (T >= 32 && T < 48.5) {
    const p = project(camera, NE);
    if (!p.behind) { sun = [p.x, p.y]; god = (0.5 * Math.exp(-(T - 32) / 0.9) + 0.22) * plasmaI; }
  } else if (T >= 48.5) {
    sun = [0.5 + city.hero.x / city.A * 0.5, 0.5 + city.hero.y * 0.5];
    god = 0.18 * sstep(48.6, 49.5, T) * (T > 63 ? 0 : 1);
    if (T >= 63.2) { sun = [0.5, portrait ? 0.6 : 0.56]; god = 0.25 * sstep(63.2, 64, T) + 0.6 * Math.exp(-Math.max(0, T - 64) / 0.7) * (T >= 64 ? 1 : 0); }
  }
  post.finish({
    threshold: lk.threshold, bloom: lk.bloom, exposure: lk.exposure, flash: lk.flash, flashC: lk.flashC, fade: lk.fade,
    god, sun, godDensity: 0.95, godDecay: 0.962, grain: GRAIN, box: BOX, frame, text: text.tex, vig: 0.6, gamma: 1.0, sat: 1.08,
  });
}

let gl, buf, rgbBuf;
function grab() {
  gl = gl || R.getContext();
  buf = buf || new Uint8Array(W * H * 4);
  rgbBuf = rgbBuf || new Uint8Array(W * H * 3);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  for (let i = 0, j = 0; i < buf.length; i += 4, j += 3) {
    rgbBuf[j] = buf[i]; rgbBuf[j + 1] = buf[i + 1]; rgbBuf[j + 2] = buf[i + 2];
  }
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result.slice(fr.result.indexOf(',') + 1));
    fr.readAsDataURL(new Blob([rgbBuf]));
  });
}

window.film = { init, renderAt, grab };
window.filmReady = init().then((r) => {
  if (qs.has('T')) renderAt(+qs.get('T'), 0);
  window.filmDone = true;
  return r;
}).catch((err) => {
  window.filmError = String(err && err.stack || err);
  console.error(err);
});
