// 《双星 BINARY STARS》—— 逐帧确定性渲染入口
// 页面参数：?w=1920&h=1080（输出尺寸）&T=秒（定格预览）&grain=颗粒强度
import * as THREE from 'three';
import { makeNoise3D } from './glsl.js';
import { Post } from './post.js';
import { Dust, Glows, Storm, Burst, Star, Thread, Helix } from './systems3d.js';
import { Sky } from './sky2d.js';
import { Text, CN_FONT, EN_FONT } from './text2d.js';
import { Music } from './music.js';
import * as D from './director.js';
import { clamp, lerp, sstep, win, easeIn, easeOut, easeInOut, prog, noise1, v3 } from './util.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920;
const H = +qs.get('h') || 1080;
const portrait = H > W;
const GRAIN = qs.has('grain') ? +qs.get('grain') : portrait ? 0.006 : 0.011;
const BOX = portrait ? 0 : 0.1215;

let R, post, music, camera, G, dust, starA, starB, thread, glows, storm, b0, b1, b2, b3, helix, sky, text;
let world, ashScene, lateScene, windInt, stormInt;
const tmp = new THREE.Vector3();

async function init() {
  await Promise.all([
    document.fonts.load(`500 40px ${CN_FONT}`, '看见'), document.fonts.load(`900 40px ${CN_FONT}`, '留下'),
    document.fonts.load(`400 20px ${EN_FONT}`, 'LOVE'), document.fonts.load(`700 20px ${EN_FONT}`, 'LOVE'),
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
    uNoise: { value: noise }, uTime: { value: 0 }, uPx: { value: 1 }, uFocus: { value: 10 }, uCoc: { value: 0.05 },
    uBeamO: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uBeamD: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
    uBeamP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uBeamQ: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(5, 0, 0, 0)) },
  };
  post = new Post(R, W, H, noise);
  for (const k of ['uBeamO', 'uBeamD', 'uBeamP', 'uBeamQ', 'uTime']) post.beamUniforms[k] = G[k];
  camera = new THREE.PerspectiveCamera(40, W / H, 0.05, 600);

  world = new THREE.Scene();
  ashScene = new THREE.Scene();
  lateScene = new THREE.Scene();
  dust = new Dust(G, portrait ? 60000 : 70000);
  dust.u.uBox.value.set(portrait ? 15 : 22, portrait ? 22 : 15, 22);
  starA = new Star(G, 61);
  starB = new Star(G, 63);
  thread = new Thread(G);
  glows = new Glows(G, 32);
  storm = new Storm(G);
  b0 = new Burst(G, 40, 9000);
  b1 = new Burst(G, 41, 20000);
  b2 = new Burst(G, 42, 60000);
  b3 = new Burst(G, 43, 40000);
  helix = new Helix(G, 160000);
  world.add(dust.points, dust.lines, helix.points, thread.points, b0.points, b0.lines, b1.points, b1.lines, b2.points, b2.lines,
    storm.debris, starA.corona, starA.sparks, starB.corona, starB.sparks, glows.obj);
  ashScene.add(storm.ash);
  lateScene.add(b3.points, b3.lines);
  sky = new Sky(G, W, H, music);
  text = new Text(G, W, H, BOX);
  windInt = new D.Integrator(D.windVel);
  stormInt = new D.Integrator((t) => { const v = D.windVel(t); return v3(v.x * 1.9, v.y * 1.5, v.z * 1.5); });
  // 预编译
  renderAt(0.5, 0);
  return { W, H };
}

function setCamera(T) {
  const c = D.camera(T, portrait);
  camera.fov = c.fov;
  camera.aspect = W / H;
  camera.position.set(c.pos.x, c.pos.y, c.pos.z);
  camera.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
  camera.lookAt(c.tgt.x, c.tgt.y, c.tgt.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  G.uPx.value = H / (2 * Math.tan((c.fov * Math.PI) / 360));
  return c;
}

function project(p) {
  tmp.set(p.x, p.y, p.z).project(camera);
  const behind = tmp.z > 1;
  return { x: tmp.x * 0.5 + 0.5, y: tmp.y * 0.5 + 0.5, behind };
}

export function renderAt(T, frame = 0) {
  G.uTime.value = T;
  const c = setCamera(T);
  const cPrev = D.camera(T - 1 / 30, portrait);
  const camVel = v3((c.pos.x - cPrev.pos.x) * 30, (c.pos.y - cPrev.pos.y) * 30, (c.pos.z - cPrev.pos.z) * 30);
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const ST = D.stars(Math.min(T, 31.999), portrait);
  const SL = D.starLight(T, music);
  const storm01 = win(T, 16, 18, 23.5, 25.5);
  const pre = T < 32;
  const heads = D.helixHeads(T);
  const posA = pre ? ST.A : heads[0], posB = pre ? ST.B : heads[1];

  // ---------- 光束
  const B = D.beams(T, music);
  for (let i = 0; i < 4; i++) {
    const b = B[i];
    if (!b) { G.uBeamP.value[i].set(0, 0, 0, 0); continue; }
    G.uBeamO.value[i].set(b.o.x, b.o.y, b.o.z);
    G.uBeamD.value[i].set(b.d.x, b.d.y, b.d.z);
    G.uBeamP.value[i].set(b.r, Math.max(0, b.I), b.sh, b.rot);
    G.uBeamQ.value[i].set(b.blades, b.bars, T * 0.05 + i, 0);
  }

  // ---------- 尘埃
  const du = dust.u;
  du.uCenter.value.copy(camera.position).addScaledVector(fwd, 14);
  const wi = windInt.at(T);
  du.uDrift.value.set(wi.x, wi.y, wi.z);
  du.uTurb.value = 1.2 + 1.6 * storm01;
  du.uAmb.value = 0.06 + 0.03 * sstep(32, 34, T);
  du.uSize.value = 0.045;
  if (pre) {
    du.uEmber.value.set(ST.A.x, ST.A.y, ST.A.z, 0.5 * SL.IA);
    du.uEmber2.value.set(ST.B.x, ST.B.y, ST.B.z, 0.5 * SL.IB);
  } else {
    du.uEmber.value.set(heads[0].x, heads[0].y, heads[0].z, 3.0 * sstep(32, 33, T));
    du.uEmber2.value.set(heads[1].x, heads[1].y, heads[1].z, 3.0 * sstep(32, 33, T));
  }
  const impK = pre ? Math.pow(prog(T, 31.0, 31.97), 2.0) : 0;
  du.uImplode.value = impK;
  du.uImpC.value.set(D.MEET.x, D.MEET.y, D.MEET.z);
  const wv = D.windVel(T);
  const rel = v3((wv.x - camVel.x) * 0.045, (wv.y - camVel.y) * 0.045, (wv.z - camVel.z) * 0.045);
  du.uStreak.value.set(rel.x, rel.y, rel.z);
  const relL = Math.hypot(rel.x, rel.y, rel.z);
  du.uStreakGain.value = 0.45 * clamp(relL * 3 - 0.35) * (T > 30.9 && T < 32.2 ? 0.3 : 1) + impK * 0.5;
  du.uGain.value = 1.6 * (1 - sstep(48.0, 49.4, T)) * (1 - 0.45 * impK);
  G.uFocus.value = pre ? Math.max(1.5, camera.position.distanceTo(tmp.set(ST.C.x, ST.C.y, ST.C.z))) : Math.max(4, camera.position.distanceTo(tmp.set(0, heads[0].y, 0)));
  G.uCoc.value = pre ? 0.07 : 0.045;
  dust.visible = T < 49.5;

  // ---------- 两颗星（32 s 后成为双螺旋顶端的两颗星）
  const setStar = (st, p, I, other, vel) => {
    st.u.uPos.value.set(p.x, p.y, p.z);
    st.u.uI.value = I;
    st.u.uScale.value = pre ? SL.scale : 1.25;
    st.u.uWind.value.set(SL.wind * 1.2, 0.1 * SL.wind, 0);
    st.u.uSparkI.value = pre ? SL.spark : 0.5 * win(T, 32.5, 34, 47, 48);
    st.u.uVel.value.set(vel.x, vel.y, vel.z);
  };
  const hv = (k) => {
    const h1 = D.helixHeads(T + 0.02)[k], h0 = heads[k];
    return v3((h1.x - h0.x) * 50, (h1.y - h0.y) * 50, (h1.z - h0.z) * 50);
  };
  const helixI = sstep(32.0, 32.8, T) * (1 - sstep(47.6, 48.6, T));
  const headI = 1.1 * helixI * (1 + 0.4 * music.pulse(['hit', 'big'], T, 0.2));
  setStar(starA, posA, pre ? SL.IA : headI, posB, pre ? v3() : hv(0));
  setStar(starB, posB, pre ? SL.IB : headI, posA, pre ? v3() : hv(1));
  starA.visible = (T > 3.5 && T < 32.02) || (T > 32 && T < 48.8);
  starB.visible = (T > 3.5 && T < 32.02) || (T > 32 && T < 48.8);

  // ---------- 引力线
  const TL = D.threadLook(T, music);
  const tu = thread.u;
  tu.uA.value.set(ST.A.x, ST.A.y, ST.A.z);
  tu.uB.value.set(ST.B.x, ST.B.y, ST.B.z);
  tu.uI.value = TL.I;
  tu.uW.value = TL.W;
  tu.uWig.value = T > 24 ? 0.18 : 0.1;
  tu.uRush.value = TL.rush;
  const lastA = [...music.list('heart')].filter((h) => h.t <= T && (h.who === 'a' || h.who === 'both')).pop();
  const lastB = [...music.list('heart')].filter((h) => h.t <= T && (h.who === 'b' || h.who === 'both')).pop();
  tu.uHA.value = lastA && T > 12 ? lastA.t : -99;
  tu.uHB.value = lastB && T > 12 ? lastB.t : -99;
  thread.visible = T > 11.9 && T < 32.02;

  // ---------- 风暴
  const su = storm.u;
  su.uCenter.value.copy(camera.position).addScaledVector(fwd, 9);
  const si = stormInt.at(T);
  su.uDrift.value.set(si.x, si.y, si.z);
  su.uVel.value.set(wv.x * 1.9 - camVel.x, wv.y * 1.5 - camVel.y, wv.z * 1.5 - camVel.z);
  su.uAsh.value = 0.8 * win(T, 16, 20, 23.4, 26.5);
  su.uDebris.value = 1.2 * win(T, 16, 18, 23.6, 26);
  su.uTurb.value = 2.0;
  storm.visible = T > 15.8 && T < 27;

  // ---------- 爆发
  const setBurst = (b, t0, C, I, ring, speed, vis) => {
    b.u.uT0.value = t0;
    b.u.uC.value.set(C.x, C.y, C.z);
    b.u.uI.value = I;
    b.u.uRingI.value = ring;
    b.u.uSpeed.value = speed;
    b.u.uRight.value.copy(right);
    b.u.uUp.value.copy(up);
    b.visible = vis;
  };
  setBurst(b0, 14.0, D.stars(14.0, portrait).C, 0.12, 0.1, 0.3, T > 13.95 && T < 16.5);
  setBurst(b1, 24.0, D.stars(24.0, portrait).C, 0.32, 0.45, 0.7, T > 23.95 && T < 28);
  setBurst(b2, 32.0, D.MEET, 3.0, 2.3, 1.0, T > 31.95 && T < 40);
  setBurst(b3, 64.0, v3(0, 0, 0), 2.2, 1.6, 0.75, T > 63.95 && T < 70.5);
  if (T > 63.9) b3.u.uC.value.copy(camera.position).addScaledVector(fwd, 14).addScaledVector(up, 0.02 * 14);

  // ---------- 双螺旋
  const hu = helix.u;
  hu.uC.value.set(D.MEET.x, D.MEET.y, D.MEET.z);
  hu.uH.value = D.MEET.y + D.helixH(T);
  hu.uR.value = D.helixR(T);
  hu.uTh.value = D.helixTheta(T);
  hu.uTwist.value = 0.82;
  hu.uI.value = 0.42 * helixI;
  hu.uAxis.value = 0.55 * sstep(39.9, 41.2, T) * (1 - sstep(47.6, 48.8, T)) * (1 + 0.6 * Math.exp(-Math.max(0, T - 40) / 0.5));
  hu.uBurst.value = easeOut(prog(T, 47.6, 49.2));
  const hits = music.recent(['hit', 'big', 'drop', 'crash'], T, 6, 3.5);
  for (let i = 0; i < 6; i++) {
    const h = hits[i];
    hu.uHits.value[i].set(h ? h.t : -99, h ? h.v * (h.kind === 'hit' ? 0.8 : 1.3) : 0);
  }
  helix.visible = T > 31.9 && T < 49.4;

  // ---------- 光晕
  glows.begin();
  if (T > 3.5 && T < 32.02) {
    const sc = SL.scale;
    glows.add(ST.A, 0.26 * sc, 2.4 * SL.IA);
    glows.add(ST.A, 1.9 * sc, 0.26 * SL.IA);
    glows.add(ST.B, 0.26 * sc, 2.4 * SL.IB);
    glows.add(ST.B, 1.9 * sc, 0.26 * SL.IB);
  }
  if (T >= 7.95 && T < 9) glows.add(ST.A, 2.6, 2.0 * Math.exp(-(T - 7.95) / 0.25));
  if (T >= 9.95 && T < 11) glows.add(ST.B, 2.6, 1.8 * Math.exp(-(T - 9.95) / 0.25));
  if (T >= 14.0 && T < 15.2) glows.add(D.stars(14.0, portrait).C, 1.3, 0.8 * Math.exp(-(T - 14.0) / 0.2));
  if (T >= 24.0 && T < 25.2) glows.add(D.stars(24.0, portrait).C, 3.0, 2.0 * Math.exp(-(T - 24.0) / 0.2));
  if (T >= 32 && T < 36) glows.add(D.MEET, 4.0, 2.6 * Math.exp(-(T - 32) / 0.22));
  if (T >= 47.5 && T < 49.5) glows.add(v3(0, D.MEET.y + D.helixH(47.6) + 4, 0), 22, 1.3 * win(T, 47.5, 47.8, 48.2, 49.2));
  if (helixI > 0) {
    glows.add(heads[0], 0.4, 2.6 * headI);
    glows.add(heads[0], 3.0, 0.18 * headI);
    glows.add(heads[1], 0.4, 2.6 * headI);
    glows.add(heads[1], 3.0, 0.18 * headI);
    glows.add(D.MEET, 5.0, 0.5 * helixI * (1 - sstep(36, 42, T)));
  }
  glows.end();

  // ---------- 星空
  const skyOn = T > 47.8;
  const su2 = sky.u;
  let skyShift = 0;
  if (skyOn) {
    su2.uSkyI.value = sstep(47.9, 48.9, T) * (T > 64 ? lerp(0.3, 0.7, sstep(64.2, 66.5, T)) : 1);
    su2.uBand.value = sstep(54, 58.5, T) * (T > 64 ? 0.55 : 1);
    su2.uNetI.value = T < 64 ? 1 : lerp(0.0, 0.35, sstep(64.5, 67, T));
    su2.uPulse.value = music.pulse('big', T, 0.3);
    const lb = music.last('big', T);
    su2.uWaveT.value = lb ? lb.t : -99;
    su2.uWaveI.value = T >= 60 && T < 64 ? 1 : 0;
    su2.uImp.value = T >= 63.25 && T < 64 ? easeIn(prog(T, 63.25, 64.0)) : 0;
    skyShift = 0.3 * (1 - easeOut(prog(T, 48.0, 49.6))) + 0.05 * easeInOut(prog(T, 64.0, 67.0));
    sky.silU.uSil.value = sstep(47.9, 48.6, T);
    sky.silU.uShift.value = skyShift;
    // 人手中的光
    const L = [];
    const figs = sky.figures;
    const hero = figs[sky.heroIdx];
    const pulse = music.pulse('big', T, 0.3) + 0.35 * music.pulse('hit', T, 0.15);
    const yOff = -skyShift * 2;
    if (T < 49.4) {
      const u = easeInOut(prog(T, 48.2, 49.4));
      for (const sd of [-1, 1]) {
        const x = lerp(sd * (portrait ? 0.22 : 0.42), hero.x, u) + sd * Math.sin(u * Math.PI) * 0.12;
        const y = lerp(1.15, hero.y, u) + Math.sin(u * Math.PI) * 0.12;
        if (T > 48.2) L.push({ x, y: y + yOff, size: 56, I: 2.0 });
      }
    }
    figs.forEach((fg, i) => {
      const t0 = sky.figT[i];
      if (T < t0) return;
      const fl = Math.exp(-(T - t0) / 0.28);
      const flick = 0.85 + 0.15 * Math.sin(T * 13 + i * 3) * Math.sin(T * 5.1 + i);
      const I = (fg.hero ? 1.6 : 1.15) * flick * (1 + 0.8 * pulse) + 3.0 * fl;
      L.push({ x: fg.x, y: fg.y + yOff, size: (fg.hero ? 44 : 34) + 90 * fl, I });
    });
    sky.setGlows(L);
    sky.rimU.uRim.value = 0.3 * sstep(48.6, 50, T) * (1 + pulse * 0.6);
    const lit = sky.figT.filter((t) => t <= T).length / sky.figT.length;
    sky.hzU.uHz.value = (0.07 * sstep(48.4, 50, T) + 0.16 * lit + 0.12 * sstep(55, 60, T) + 0.1 * music.pulse('big', T, 0.25)) * (T > 64 ? lerp(0.4, 0.85, sstep(64, 66, T)) : 1);
    sky.hzU.uHero.value.set(hero.x, hero.y + yOff);
    sky.hzU.uHzY.value = (portrait ? -0.56 : -0.6) - skyShift * 2;
    sky.hzU.uHeroG.value = 0.1 * sstep(49.2, 50, T);
    sky.rimU.uRimC.value.set((hero.x / sky.A) * 0.5 + 0.5, (hero.y + yOff) * 0.5 + 0.5);
  }

  // ---------- 文字
  const tGlow = text.draw(T);

  // ---------- 渲染
  const lk = D.look(T, music, portrait);
  const hasBeams = post.renderBeams(camera, T, 1.0);
  R.setRenderTarget(post.scene);
  R.setClearColor(0x000000, 1);
  R.clear();
  if (hasBeams) post.addBeamsToScene(0.22);
  if (T < 49.5) {
    R.setRenderTarget(post.scene);
    R.render(world, camera);
    if (storm.ash.visible) R.render(ashScene, camera);
  }
  if (skyOn) {
    R.setRenderTarget(post.scene);
    R.render(sky.back, sky.cam);
    R.render(sky.sil, sky.cam);
    R.render(sky.front, sky.cam);
  }
  if (T > 63.9) {
    R.setRenderTarget(post.scene);
    R.render(lateScene, camera);
  }
  R.setRenderTarget(post.scene);
  R.render(text.scene, text.cam);
  post.addTextGlow(text.tex, tGlow * 0.4);

  // 体积光源
  let god = 0, sun = [0.5, 0.5];
  if (T >= 8 && T < 32) {
    const M = v3((ST.A.x * SL.IA + ST.B.x * SL.IB) / (SL.IA + SL.IB + 1e-4), (ST.A.y * SL.IA + ST.B.y * SL.IB) / (SL.IA + SL.IB + 1e-4), (ST.A.z * SL.IA + ST.B.z * SL.IB) / (SL.IA + SL.IB + 1e-4));
    const p = project(M);
    if (!p.behind) { sun = [p.x, p.y]; god = 0.16 * Math.max(SL.IA, SL.IB) * (ST.r < 1.2 ? 1 : 0.3); }
  } else if (T >= 32 && T < 49) {
    const p = project(T < 36 ? D.MEET : v3(0, heads[0].y, 0));
    if (!p.behind) { sun = [p.x, p.y]; god = 0.55 * Math.exp(-(T - 32) / 1.0) * sstep(32.15, 32.4, T) + 0.16 * helixI; }
  } else if (T >= 49) {
    const hero = sky.figures[sky.heroIdx];
    sun = [(hero.x / sky.A) * 0.5 + 0.5, (hero.y - skyShift * 2) * 0.5 + 0.5];
    god = 0.35 * sstep(49, 50, T) * (T > 63.5 ? 0.4 : 1);
    if (T >= 63.3 && T < 64) { sun = [0.5, 0.56]; god = 0.6 * prog(T, 63.3, 64); }
    if (T >= 64) { sun = [0.5, 0.51]; god = 0.25 + 1.0 * Math.exp(-(T - 64) / 0.6); }
  }
  post.finish({
    threshold: lk.threshold, bloom: lk.bloom, exposure: lk.exposure, flash: lk.flash, fade: lk.fade,
    god, sun, godDensity: 0.95, godDecay: 0.962, grain: GRAIN, box: BOX, frame, text: text.tex, vig: 0.65, gamma: 1.0,
  });
}

let gl, buf, rgb;
function grab() {
  gl = gl || R.getContext();
  buf = buf || new Uint8Array(W * H * 4);
  rgb = rgb || new Uint8Array(W * H * 3);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  for (let i = 0, j = 0; i < buf.length; i += 4, j += 3) {
    rgb[j] = buf[i]; rgb[j + 1] = buf[i + 1]; rgb[j + 2] = buf[i + 2];
  }
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result.slice(fr.result.indexOf(',') + 1));
    fr.readAsDataURL(new Blob([rgb]));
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
