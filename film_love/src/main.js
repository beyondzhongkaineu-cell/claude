// 《相干 COHERENCE》—— 逐帧确定性渲染入口
// 页面参数：?w=1920&h=1080（输出尺寸）&T=秒（定格预览）&grain=颗粒强度
import * as THREE from 'three';
import { makeNoise3D } from './glsl.js';
import { Post } from './post.js';
import { Dust, Glows, Storm, Burst } from './systems3d.js';
import { Sea, SeaFilm, Orb, Trail, Occluder } from './systemsLove.js';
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

let R, post, music, camera, G, seaFilm, dust, glows, storm, b1, b2a, b2b, b3, sky, text, seaSys, orbA, orbB, trailA, trailB, glowA, glowB, occ;
let world, ashScene, lateScene, sceneA, sceneB, occScene, windInt, stormInt, phases;
const tmp = new THREE.Vector3();

function windVel(T) {
  const storm = win(T, 15.5, 18.0, 23.5, 26.5);
  const gust = 1 + 0.5 * noise1(T * 0.9, 9);
  return v3(0.06 + 2.2 * storm * gust, 0.03 + 0.3 * storm * noise1(T * 0.7, 4), 0.02 + 0.6 * storm * noise1(T * 0.5, 5));
}
class Integrator {
  constructor(fn, T1 = 73, dt = 1 / 240) {
    this.dt = dt;
    this.tab = [v3()];
    let acc = v3();
    for (let t = 0; t < T1; t += dt) {
      const v = fn(t + dt / 2);
      acc = v3(acc.x + v.x * dt, acc.y + v.y * dt, acc.z + v.z * dt);
      this.tab.push(acc);
    }
  }
  at(T) {
    const x = Math.max(0, T / this.dt);
    const i = Math.min(this.tab.length - 2, Math.floor(x));
    const a = this.tab[i], b = this.tab[i + 1], f = x - i;
    return v3(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f));
  }
}

async function init() {
  await Promise.all([
    document.fonts.load(`500 40px ${CN_FONT}`, '爱'), document.fonts.load(`900 40px ${CN_FONT}`, '选择'),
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
  camera = new THREE.PerspectiveCamera(40, W / H, 0.05, 800);

  world = new THREE.Scene();
  ashScene = new THREE.Scene();
  lateScene = new THREE.Scene();
  sceneA = new THREE.Scene();
  sceneB = new THREE.Scene();
  occScene = new THREE.Scene();
  seaSys = new Sea(G, portrait ? 230000 : 260000);
  seaFilm = new SeaFilm(seaSys.u);
  dust = new Dust(G, portrait ? 50000 : 60000);
  dust.u.uBox.value.set(portrait ? 14 : 20, portrait ? 18 : 13, 20);
  glows = new Glows(G);
  storm = new Storm(G);
  b1 = new Burst(G, 41, 22000);
  b2a = new Burst(G, 42, 34000);
  b2b = new Burst(G, 44, 34000);
  b3 = new Burst(G, 43, 40000);
  orbA = new Orb(G, 1);
  orbB = new Orb(G, 2);
  trailA = new Trail(G, 1);
  trailB = new Trail(G, 2);
  glowA = new Glows(G, 6);
  glowB = new Glows(G, 6);
  occ = new Occluder(G);
  world.add(seaFilm.mesh, seaSys.points, dust.points, dust.lines, b1.points, b1.lines, b2a.points, b2a.lines, b2b.points, b2b.lines, storm.debris, glows.obj);
  ashScene.add(storm.ash);
  sceneA.add(trailA.points, orbA.points, glowA.obj);
  sceneB.add(trailB.points, orbB.points, glowB.obj);
  occScene.add(occ.points);
  lateScene.add(b3.points, b3.lines);
  sky = new Sky(G, W, H, music);
  text = new Text(G, W, H, BOX);
  windInt = new Integrator(windVel);
  stormInt = new Integrator((t) => { const v = windVel(t); return v3(v.x * 1.9, v.y * 1.5, v.z * 1.5); });
  phases = new D.PhaseTable();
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
  return { x: tmp.x * 0.5 + 0.5, y: tmp.y * 0.5 + 0.5, behind: tmp.z > 1 };
}

function ringList(kinds, T, n = 8) {
  const out = music.recent(kinds, T, n, 6.0);
  return out;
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
  const L = D.lights(T);
  const gl = D.glow(T, music);
  const storm01 = win(T, 16, 18, 23.5, 25.5);
  const worldOn = T < 49.6;

  // ---------- 光束（开头两盏各自的聚光灯）
  const B = D.beams(T, music);
  for (let i = 0; i < 4; i++) {
    const b = B[i];
    if (!b) { G.uBeamP.value[i].set(0, 0, 0, 0); continue; }
    G.uBeamO.value[i].set(b.o.x, b.o.y, b.o.z);
    G.uBeamD.value[i].set(b.d.x, b.d.y, b.d.z);
    G.uBeamP.value[i].set(b.r, Math.max(0, b.I), b.sh, b.rot);
    G.uBeamQ.value[i].set(b.blades, b.bars, T * 0.05 + i, 0);
  }

  // ---------- 光海
  const sp = D.sea(T);
  const ph = phases.at(T);
  const su = seaSys.u;
  su.uA.value.set(L.A.x, 0, L.A.z);
  su.uB.value.set(L.B.x, 0, L.B.z);
  su.uAmp.value.set(sp.ampA, sp.ampB);
  su.uPh.value.set(ph.pa, ph.pb);
  su.uK.value.set(ph.ka, ph.kb);
  su.uCont.value = sp.cont;
  su.uI.value = sp.I * sp.fade;
  su.uHeight.value = sp.height;
  su.uAvgW.value = T < 32 ? 0.35 : 0.55;
  su.uCam.value.copy(camera.position);
  su.uFogD.value = T < 32 ? 34 : 46 + 30 * sstep(44, 47, T);
  su.uLight.value.set(gl.IA * (T > 44 ? 1 - sstep(44, 45.5, T) : 1), gl.IB * (T > 44 ? 1 - sstep(44, 45.5, T) : 1));
  const rA = ringList(T < 32 ? ['wa'] : ['wab'], T), rB = ringList(T < 32 ? ['wb'] : ['wab'], T);
  for (let i = 0; i < 8; i++) {
    const a = rA[i], b = rB[i];
    su.uRA.value[i].set(a ? a.t : -99, a ? a.v * (T < 32 ? 0.9 : 0.75) : 0);
    su.uRB.value[i].set(b ? b.t : -99, b ? b.v * (T < 32 ? 0.9 : 0.75) : 0);
  }
  su.uRingC.value = T < 32 ? 7.0 : 9.5;
  seaSys.visible = worldOn && sp.vis;
  seaFilm.u.uGain.value = sp.film;
  seaFilm.u.uAvgF.value = T < 32 ? 0.5 : 0.82;
  seaFilm.visible = worldOn && sp.vis;

  // ---------- 尘埃
  const du = dust.u;
  du.uCenter.value.copy(camera.position).addScaledVector(fwd, 12);
  const wi = windInt.at(T);
  du.uDrift.value.set(wi.x, wi.y, wi.z);
  du.uTurb.value = 1.2 + 1.4 * storm01;
  du.uAmb.value = 0.05 + 0.03 * sstep(32, 34, T);
  du.uSize.value = 0.042;
  du.uEmber.value.set(L.A.x, L.A.y, L.A.z, 0.55 * gl.IA);
  du.uEmber2.value.set(L.B.x, L.B.y, L.B.z, 0.55 * gl.IB);
  const impK = T < 32 ? Math.pow(prog(T, 31.0, 31.97), 2.0) : 0;
  du.uImplode.value = impK;
  du.uImpC.value.set(L.A.x, L.A.y, L.A.z);
  du.uImpC2.value.set(L.B.x, L.B.y, L.B.z);
  const wv = windVel(T);
  const rel = v3((wv.x - camVel.x) * 0.045, (wv.y - camVel.y) * 0.045, (wv.z - camVel.z) * 0.045);
  du.uStreak.value.set(rel.x, rel.y, rel.z);
  du.uStreakGain.value = (T > 43.5 && T < 48.5 ? 0.25 : T > 31.98 && T < 33.3 ? 0.15 : 0.45) * clamp(Math.hypot(rel.x, rel.y, rel.z) * 3 - 0.35) + impK * 0.8;
  du.uGain.value = 1.3 * (1 - sstep(47.5, 49.0, T));
  const dA = camera.position.distanceTo(tmp.set(L.A.x, L.A.y, L.A.z));
  const dB = camera.position.distanceTo(tmp.set(L.B.x, L.B.y, L.B.z));
  const focusTo = T < 8 ? dA : T < 32 ? camera.position.distanceTo(tmp.set(L.M.x, L.M.y, L.M.z)) : Math.min(dA, dB) * 0.5 + 0.5 * Math.max(dA, dB);
  G.uFocus.value = Math.max(1.5, focusTo);
  G.uCoc.value = T < 32 ? 0.07 : 0.04;
  dust.visible = worldOn;

  // ---------- 两束光：日冕、轨迹、光晕
  const scaleK = 1.0 + 0.15 * sstep(32, 33, T);
  orbA.u.uPos.value.set(L.A.x, L.A.y, L.A.z);
  orbA.u.uI.value = gl.IA * 0.9;
  orbA.u.uPulse.value = gl.pulseA;
  orbA.u.uScale.value = scaleK;
  orbB.u.uPos.value.set(L.B.x, L.B.y, L.B.z);
  orbB.u.uI.value = gl.IB * 0.9;
  orbB.u.uPulse.value = gl.pulseB;
  orbB.u.uScale.value = scaleK;
  orbA.visible = worldOn;
  orbB.visible = worldOn && T > 7.9;
  // 轨迹：环绕（14.5–24 s）与相干之后（32–48 s）
  const trailOn = win(T, 14.3, 15.5, 23.9, 24.4) + win(T, 33.5, 36, 47.6, 48.2);
  const span = T < 30 ? 0.9 : T < 44 ? 1.6 : 1.1;
  if (trailOn > 0.001 && worldOn) {
    trailA.update((t) => D.lights(t).A, T, span);
    trailB.update((t) => D.lights(t).B, T, span);
  }
  trailA.u.uI.value = 0.55 * trailOn * gl.IA;
  trailB.u.uI.value = 0.55 * trailOn * gl.IB;
  trailA.visible = worldOn;
  trailB.visible = worldOn;
  const setGlow = (g, p, I, pulse) => {
    g.begin();
    if (I > 0) {
      g.add(p, 0.26 * scaleK, 2.4 * I);
      g.add(p, 2.0 * scaleK * (1 + 0.25 * pulse), 0.26 * Math.min(I, 1.25));
    }
    g.end();
  };
  setGlow(glowA, L.A, worldOn ? gl.IA : 0, gl.pulseA);
  setGlow(glowB, L.B, worldOn && T > 7.9 ? gl.IB : 0, gl.pulseB);

  // ---------- 遮挡：两束光在画面上重叠时，前面那束的本体挡住后面那束
  const pa = project(L.A), pb = project(L.B);
  const dxy = Math.hypot((pa.x - pb.x) * W, (pa.y - pb.y) * H);
  const front = dA < dB ? 'A' : 'B';
  const pF = front === 'A' ? L.A : L.B;
  const dF = Math.min(dA, dB);
  const bodyR = 0.32;
  const bodyPx = bodyR * G.uPx.value / Math.max(dF, 0.1);
  const ecl = T > 8 && T < 32 ? 1 - sstep(bodyPx * 1.6, bodyPx * 4.5, dxy) : 0;
  occ.u.uPos.value.set(pF.x, pF.y, pF.z);
  occ.u.uR.value = bodyR;
  occ.u.uA.value = 0.92 * ecl;
  occ.visible = worldOn && ecl > 0.001;

  // ---------- 风暴（误解与刺痛：灰烬遮光、碎光横飞）
  const stu = storm.u;
  stu.uCenter.value.copy(camera.position).addScaledVector(fwd, 9);
  const si = stormInt.at(T);
  stu.uDrift.value.set(si.x, si.y, si.z);
  stu.uVel.value.set(wv.x * 1.9 - camVel.x, wv.y * 1.5 - camVel.y, wv.z * 1.5 - camVel.z);
  stu.uAsh.value = 0.7 * win(T, 16, 19, 23.6, 27.5);
  stu.uDebris.value = 0.9 * win(T, 16.5, 18.5, 24, 26.5);
  stu.uTurb.value = 2.0;
  storm.visible = T > 15.8 && T < 28;

  // ---------- 爆发
  const setBurst = (b, t0, Cp, I, ring, speed, vis) => {
    b.u.uT0.value = t0;
    b.u.uC.value.set(Cp.x, Cp.y, Cp.z);
    b.u.uI.value = I;
    b.u.uRingI.value = ring;
    b.u.uSpeed.value = speed;
    b.u.uRight.value.copy(right);
    b.u.uUp.value.copy(up);
    b.visible = vis;
  };
  if (T < 40) setBurst(b1, 24.0, D.lights(24.0).M, 0.3, 0.45, 0.65, T > 23.95 && T < 28.5);
  else setBurst(b1, 47.65, D.lights(47.65).M, 0.9, 0.9, 0.9, T > 47.6 && T < 49.6);
  const L32 = D.lights(32.0);
  setBurst(b2a, 32.0, L32.A, 0.42, 0.8, 0.8, T > 31.95 && T < 39);
  setBurst(b2b, 32.0, L32.B, 0.42, 0.8, 0.8, T > 31.95 && T < 39);
  setBurst(b3, 64.0, v3(0, 0, 0), 0.55, 0.8, 0.75, T > 63.95 && T < 70.5);
  if (T > 63.9) b3.u.uC.value.copy(camera.position).addScaledVector(fwd, 14).addScaledVector(up, 0.02 * 14);

  // ---------- 通用光晕（点亮、爆发、升空）
  glows.begin();
  if (T >= 7.95 && T < 9) glows.add(L.B, 2.2, 1.2 * Math.exp(-(T - 7.95) / 0.22));
  if (T >= 24 && T < 25.5) glows.add(D.lights(24).M, 2.6, 1.6 * Math.exp(-(T - 24) / 0.18));
  if (T >= 32 && T < 35) {
    glows.add(L32.A, 1.6, 0.5 * Math.exp(-(T - 32) / 0.15));
    glows.add(L32.B, 1.6, 0.5 * Math.exp(-(T - 32) / 0.15));
  }
  if (T >= 47.4 && T < 49.5) glows.add(D.lights(47.65).M, 16, 1.3 * win(T, 47.5, 47.75, 48.1, 49.2));
  glows.end();

  // ---------- 星空、山脊、人影
  const skyOn = T > 47.8;
  const su2 = sky.u;
  let skyShift = 0;
  if (skyOn) {
    su2.uSkyI.value = sstep(47.7, 48.5, T) * (T > 64 ? lerp(0.3, 0.7, sstep(64.2, 66.5, T)) : 1);
    su2.uBand.value = sstep(54, 58.5, T) * (T > 64 ? 0.55 : 1);
    su2.uNetI.value = T < 64 ? 1 : lerp(0.0, 0.35, sstep(64.5, 67, T));
    su2.uPulse.value = music.pulse('big', T, 0.3);
    const lb = music.last('big', T);
    su2.uWaveT.value = lb ? lb.t : -99;
    su2.uWaveI.value = T >= 60 && T < 64 ? 1 : 0;
    su2.uImp.value = T >= 63.25 && T < 64 ? easeIn(prog(T, 63.25, 64.0)) : 0;
    skyShift = 0.3 * (1 - easeOut(prog(T, 48.0, 49.6)));
    sky.silU.uSil.value = sstep(47.75, 48.35, T);
    sky.silU.uShift.value = skyShift;
    const Lg = [];
    const figs = sky.figures;
    const [hA, hB] = sky.heroIdxs.map((k) => figs[k]);
    const pulse = music.pulse('big', T, 0.3) + 0.35 * music.pulse('hit', T, 0.15);
    const yOff = -skyShift * 2;
    // 升空炸开的两束光落回两个人手中
    if (T < 49.4 && T > 47.8) {
      const u = easeInOut(prog(T, 47.8, 49.4));
      const a = sstep(47.8, 48.1, T);
      for (const [hf, x0] of [[hA, -0.05], [hB, 0.05]]) {
        const x = lerp(x0, hf.x, u), y = lerp(0.82, hf.y, u) + Math.sin(u * Math.PI) * 0.1;
        Lg.push({ x, y: y + yOff, size: 64, I: 2.3 * a });
      }
    }
    figs.forEach((fg, i) => {
      const t0 = sky.figT[i];
      if (T < t0) return;
      const fl = Math.exp(-(T - t0) / 0.28);
      const flick = 0.85 + 0.15 * Math.sin(T * 13 + i * 3) * Math.sin(T * 5.1 + i);
      const I = (fg.hero ? 1.6 : 1.15) * flick * (1 + 0.8 * pulse) + 3.0 * fl;
      Lg.push({ x: fg.x, y: fg.y + yOff, size: (fg.hero ? 44 : 34) + 90 * fl, I });
    });
    // 相握的手：49.5 s 亮起，随鼓点呼吸
    if (T > 49.3) {
      const jf = Math.exp(-(T - 49.5) / 0.35) * (T >= 49.5 ? 1 : 0);
      Lg.push({ x: sky.joinPt.x, y: sky.joinPt.y + yOff, size: 22 + 80 * jf, I: (0.55 + 0.45 * pulse) * sstep(49.3, 49.6, T) + 2.4 * jf });
    }
    sky.setGlows(Lg);
    sky.rimU.uRim.value = 0.3 * sstep(48.6, 50, T) * (1 + pulse * 0.6);
    const lit = sky.figT.filter((t) => t <= T).length / sky.figT.length;
    sky.hzU.uHz.value = (0.07 * sstep(48.4, 50, T) + 0.16 * lit + 0.12 * sstep(55, 60, T) + 0.1 * music.pulse('big', T, 0.25)) * (T > 64 ? lerp(0.4, 0.85, sstep(64, 66, T)) : 1);
    sky.hzU.uHero.value.set(sky.joinPt.x, sky.joinPt.y + 0.12 + yOff);
    sky.hzU.uHeroG.value = 0.1 * sstep(49.2, 50, T);
    sky.rimU.uRimC.value.set((sky.joinPt.x / sky.A) * 0.5 + 0.5, (sky.joinPt.y + yOff) * 0.5 + 0.5);
  }

  // ---------- 文字
  const tGlow = text.draw(T);

  // ---------- 渲染
  const lk = D.look(T, music, portrait);
  const hasBeams = post.renderBeams(camera, T, 1.0);
  R.setRenderTarget(post.scene);
  R.setClearColor(0x000000, 1);
  R.clear();
  if (hasBeams) post.addBeamsToScene(0.2);
  if (worldOn) {
    R.setRenderTarget(post.scene);
    R.render(world, camera);
    if (storm.ash.visible) R.render(ashScene, camera);
    const back = front === 'A' ? sceneB : sceneA, fr = front === 'A' ? sceneA : sceneB;
    R.render(back, camera);
    if (occ.points.visible) R.render(occScene, camera);
    R.render(fr, camera);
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

  // 体积光源：两束光中更亮的一侧 / 中点
  let god = 0, sun = [0.5, 0.5];
  if (T >= 1 && T < 32) {
    const p = T < 8 ? pa : project(L.M);
    if (!p.behind) { sun = [p.x, p.y]; god = 0.16 * (T < 8 ? gl.IA : 0.5 * (gl.IA + gl.IB)); }
  } else if (T >= 32 && T < 48) {
    const p = project(L.M);
    if (!p.behind) { sun = [p.x, p.y]; god = 0.5 * Math.exp(-(T - 32) / 1.0) * sstep(32.1, 32.35, T) + 0.12; }
  } else if (T >= 48) {
    sun = [(sky.joinPt.x / sky.A) * 0.5 + 0.5, (sky.joinPt.y + 0.15 - skyShift * 2) * 0.5 + 0.5];
    god = 0.3 * sstep(49, 50, T) * (T > 63.5 ? 0.4 : 1);
    if (T >= 63.3 && T < 64) { sun = [0.5, 0.56]; god = 0.6 * prog(T, 63.3, 64); }
    if (T >= 64) { sun = [0.5, 0.51]; god = 0.22 + 0.25 * Math.exp(-(T - 64) / 0.5); }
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
