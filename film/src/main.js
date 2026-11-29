// 《蓝焰 BLUE FLAME》—— 逐帧确定性渲染入口
// 页面参数：?w=1920&h=1080（输出尺寸）&T=秒（定格预览）&grain=颗粒强度
import * as THREE from 'three';
import { makeNoise3D } from './glsl.js';
import { Post } from './post.js';
import { Dust, Ember, Glows, Storm, Burst, Vortex } from './systems3d.js';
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

let R, post, music, camera, G, dust, ember, bigFlame, glows, storm, b1, b2, b3, vortex, sky, text;
let world, ashScene, lateScene, windInt, stormInt;
const tmp = new THREE.Vector3();

async function init() {
  await Promise.all([
    document.fonts.load(`500 40px ${CN_FONT}`, '人生'), document.fonts.load(`900 40px ${CN_FONT}`, '燃烧'),
    document.fonts.load(`400 20px ${EN_FONT}`, 'LIFE'), document.fonts.load(`700 20px ${EN_FONT}`, 'LIFE'),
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
  ember = new Ember(G);
  glows = new Glows(G);
  storm = new Storm(G);
  b1 = new Burst(G, 41, 20000);
  b2 = new Burst(G, 42, 60000);
  b3 = new Burst(G, 43, 40000);
  vortex = new Vortex(G, 150000);
  bigFlame = new Ember(G);
  world.add(bigFlame.flame, bigFlame.sparks, dust.points, dust.lines, vortex.points, vortex.sparks, b1.points, b1.lines, b2.points, b2.lines,
    storm.debris, ember.flame, ember.sparks, glows.obj);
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
  const e = D.emberPos(T);
  const f = D.flame(T, music);
  const storm01 = win(T, 16, 18, 23.5, 25.5);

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
  if (T < 32) du.uEmber.value.set(e.x, e.y, e.z, 0.6 * f.I);
  else du.uEmber.value.set(0, clamp(camera.position.y + 2, D.BASE_Y + 2, D.BASE_Y + 55), 0, 4.0 * sstep(32, 33, T));
  const impK = T < 32 ? Math.pow(prog(T, 31.0, 31.97), 2.0) : 0;
  du.uImplode.value = impK;
  du.uImpC.value.set(e.x, e.y, e.z);
  const wv = D.windVel(T);
  const rel = v3((wv.x - camVel.x) * 0.045, (wv.y - camVel.y) * 0.045, (wv.z - camVel.z) * 0.045);
  du.uStreak.value.set(rel.x, rel.y, rel.z);
  const relL = Math.hypot(rel.x, rel.y, rel.z);
  du.uStreakGain.value = 0.45 * clamp(relL * 3 - 0.35) + impK * 0.8;
  du.uGain.value = 1.6 * (1 - sstep(48.0, 49.4, T));
  G.uFocus.value = T < 32 ? Math.max(1.5, camera.position.distanceTo(tmp.set(e.x, e.y, e.z))) : 12;
  G.uCoc.value = T < 32 ? 0.075 : 0.045;
  dust.visible = T < 49.5;

  // ---------- 火种
  const eu = ember.u;
  eu.uPos.value.set(e.x, e.y, e.z);
  eu.uFlameI.value = f.I;
  eu.uScale.value = f.scale;
  eu.uWind.value = f.wind;
  eu.uSparkI.value = f.spark;
  ember.visible = T > 7.9 && T < 32.05;

  // ---------- 风暴
  const su = storm.u;
  su.uCenter.value.copy(camera.position).addScaledVector(fwd, 9);
  const si = stormInt.at(T);
  su.uDrift.value.set(si.x, si.y, si.z);
  su.uVel.value.set(wv.x * 1.9 - camVel.x, wv.y * 1.5 - camVel.y, wv.z * 1.5 - camVel.z);
  su.uAsh.value = 0.85 * win(T, 16, 20, 23.6, 27.5);
  su.uDebris.value = 1.3 * win(T, 16, 18, 24, 27);
  su.uTurb.value = 2.0;
  storm.visible = T > 15.8 && T < 28;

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
  setBurst(b1, 24.0, D.emberPos(24.0), 0.32, 0.45, 0.7, T > 23.95 && T < 28);
  setBurst(b2, 32.0, D.emberPos(32.0), 3.2, 2.4, 1.0, T > 31.95 && T < 40);
  const c64 = D.camera(64, portrait);
  setBurst(b3, 64.0, v3(0, 0, 0), 2.2, 1.6, 0.75, T > 63.95 && T < 70.5);
  if (T > 63.9) {
    // 终章爆发：放在镜头正前方，和屏幕中心对齐
    b3.u.uC.value.copy(camera.position).addScaledVector(fwd, 14).addScaledVector(up, 0.02 * 14);
  }

  // ---------- 旋涡
  const vu = vortex.u;
  vu.uC.value.set(0, D.BASE_Y, 0);
  vu.uH.value = 62 * easeOut(prog(T, 32, 40));
  vu.uR.value = 3.6 + 1.8 * prog(T, 32, 46);
  vu.uSpin.value = 1.3;
  vu.uTwist.value = 4.0;
  const vI = sstep(32.0, 33.0, T) * (1 - sstep(48.0, 49.0, T)) * 0.62;
  vu.uI.value = vI;
  vu.uBurst.value = easeOut(prog(T, 47.6, 49.2));
  vu.uSparkI.value = 0.6 * win(T, 33, 35, 47.5, 48.6);
  const hits = music.recent(['hit', 'big', 'drop', 'crash'], T, 6, 3.5);
  for (let i = 0; i < 6; i++) {
    const h = hits[i];
    vu.uHits.value[i].set(h ? h.t : -99, h ? h.v * (h.kind === 'hit' ? 0.8 : 1.3) : 0);
  }
  vortex.visible = T > 31.9 && T < 49.4;
  const bf = bigFlame.u;
  bf.uPos.value.set(0, D.BASE_Y - 0.5, 0);
  bf.uScale.value = lerp(2, 11, easeOut(prog(T, 32, 36))) * (1 + 0.12 * music.pulse(['hit', 'big'], T, 0.2));
  bf.uFlameI.value = 0.55 * vI / 0.62 * (1 + 0.5 * music.pulse(['hit', 'big'], T, 0.2));
  bf.uRate.value = 0.55;
  bf.uWind.value = 0.15 * Math.sin(T * 0.7);
  bf.uSparkI.value = 0.35 * vI;
  bigFlame.visible = T > 31.95 && T < 49.2;

  // ---------- 光晕
  glows.begin();
  if (T > 7.9 && T < 32.05) {
    glows.add(e, 0.32 * f.scale, 2.6 * f.I);
    glows.add(e, 2.4 * f.scale, 0.28 * f.I);
  }
  if (T >= 7.95 && T < 9) glows.add(e, 3.0, 2.2 * Math.exp(-(T - 7.95) / 0.25));
  if (T >= 32 && T < 36) glows.add(D.emberPos(32), 4.0, 2.6 * Math.exp(-(T - 32) / 0.22));
  if (T >= 47.5 && T < 49.5) glows.add(v3(0, D.BASE_Y + 60, 0), 22, 1.4 * win(T, 47.5, 47.8, 48.2, 49.2));
  if (vI > 0) {
    glows.add(v3(0, D.BASE_Y + 0.6, 0), 9.0, 0.9 * vI * (1 + music.pulse(['hit', 'big'], T, 0.2)));
    glows.add(v3(0, D.BASE_Y + 0.4, 0), 1.6, 2.5 * vI);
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
    skyShift = 0.3 * (1 - easeOut(prog(T, 48.0, 49.6)));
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
      const x = lerp(0, hero.x, u), y = lerp(1.15, hero.y, u) + Math.sin(u * Math.PI) * 0.15;
      if (T > 48.2) L.push({ x, y: y + yOff, size: 70, I: 2.4 });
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
    const p = project(e);
    if (!p.behind) { sun = [p.x, p.y]; god = 0.22 * f.I; }
  } else if (T >= 32 && T < 49) {
    const p = project(T < 36 ? D.emberPos(32) : v3(0, clamp(camera.position.y + 6, D.BASE_Y, D.BASE_Y + 60), 0));
    if (!p.behind) { sun = [p.x, p.y]; god = 0.55 * Math.exp(-(T - 32) / 1.0) * sstep(32.15, 32.4, T) + 0.35 * vI; }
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
