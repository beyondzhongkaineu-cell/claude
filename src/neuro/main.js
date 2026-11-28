import Lenis from 'lenis';
import { Tour } from '../ui/tour.js';
import { initDesktopApp } from '../ui/desktopApp.js';
import { NeuroScene } from './NeuroScene.js';
import { THEMES, THEME_ORDER } from '../themes.js';
import { Scramble } from '../ui/scramble.js';
import { Dashboard } from '../ui/dashboard.js';
import { AdaptiveMusic, EventClock } from './audio.js';
import EVENTS from './events.json';

const params = new URLSearchParams(location.search);
const DEBUG_T = params.has('T') ? parseFloat(params.get('T')) : null;
const SKIP_GATE = params.has('nogate') || DEBUG_T !== null;
const MT_FIX = params.has('mtfix') ? parseFloat(params.get('mtfix')) : null;   // 调试：把音乐时钟固定在某一时刻（截图核对卡点）
const root = document.documentElement;

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// ?q=high 强制高画质（录制演示视频用）；?q=low 强制低画质
const lowPower = params.get('q') !== 'high' && (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
  || (navigator.hardwareConcurrency || 8) <= 4
  || Math.min(innerWidth, innerHeight) < 620
  || params.get('q') === 'low');

// ───────── 场景
const canvas = document.getElementById('gl');
let scene = null;
try {
  scene = new NeuroScene(canvas, { quality: lowPower ? 'low' : 'high' });
} catch (err) {
  console.warn('WebGL 不可用，使用静态背景', err);
  root.classList.add('no-webgl');
  canvas.style.display = 'none';
}

// ───────── 色系（与光纤版共用三套主题与存储键）
const STORE_KEY = 'lumora-theme';
let themeId = params.get('theme') || safeGet(STORE_KEY) || 'violet';
if (!THEMES[themeId]) themeId = 'violet';
const dockThemes = document.querySelector('.dock-themes');
for (const id of THEME_ORDER) {
  const t = THEMES[id];
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.dataset.palette = id;
  b.title = `${t.name} · ${t.en}`;
  b.setAttribute('aria-label', `${t.name} ${t.en}`);
  b.style.setProperty('--sw1', t.swatch[0]);
  b.style.setProperty('--sw2', t.swatch[1]);
  b.style.setProperty('--sw3', t.swatch[2]);
  b.addEventListener('click', () => setTheme(id));
  dockThemes.appendChild(b);
}
const tip = document.getElementById('dockTip');
let tipTimer = 0;
function showTip(html) {
  tip.innerHTML = html;
  tip.classList.add('show');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => tip.classList.remove('show'), 1800);
}
let desktopCtl = { refresh() {} };   // 桌面应用模式：菜单勾选状态刷新
function setTheme(id, instant = false) {
  themeId = id;
  const t = THEMES[id];
  root.dataset.palette = id;
  for (const [k, v] of Object.entries(t.css)) root.style.setProperty(k, v);
  if (scene) scene.setTheme(t, instant);
  dockThemes.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.palette === id)));
  safeSet(STORE_KEY, id);
  if (!instant) showTip(`${t.name}<small>${t.en}</small>`);
  desktopCtl.refresh();
}
setTheme(themeId, true);

// ───────── 文案动效
const scrambles = new Map();
document.querySelectorAll('[data-scramble]').forEach((el) => scrambles.set(el, new Scramble(el)));
let entered = SKIP_GATE;
const blocks = [...document.querySelectorAll('[data-reveal]:not([data-pin]), .end')];
const pinBlocks = [...document.querySelectorAll('[data-pin]')].map((el) => ({ el, sec: el.closest('.sec') }));
function updatePinBlocks() {
  if (!entered) return;
  for (const b of pinBlocks) {
    const r = b.sec.getBoundingClientRect();
    const stuck = r.top <= 2;
    if (stuck && r.bottom > 0 && !b.el.classList.contains('is-in')) reveal(b.el);
    else if (!stuck && b.el.classList.contains('is-in')) b.el.classList.remove('is-in');
  }
}
const io = new IntersectionObserver((entries) => {
  for (const en of entries) {
    const el = en.target;
    if (en.isIntersecting && en.intersectionRatio > 0.2) {
      if (!entered || el.classList.contains('is-in')) continue;
      reveal(el);
    } else if (!en.isIntersecting) {
      el.classList.remove('is-in');
    }
  }
}, { threshold: [0, 0.2, 0.5] });
blocks.forEach((b) => io.observe(b));
function reveal(el, delay = 0) {
  el.classList.add('is-in');
  const h = el.querySelector('[data-scramble]');
  if (h && scrambles.has(h)) scrambles.get(h).play({ duration: h.classList.contains('h-xl') ? 1100 : 950, delay });
}

const dashboard = new Dashboard();

// ───────── 滚动 → 场景时间 T
let anchors = [];
let dashY = 0;
function measure() {
  anchors = [...document.querySelectorAll('[data-t]')]
    .map((el) => ({ t: +el.dataset.t, y: el.getBoundingClientRect().top + window.scrollY }))
    .sort((a, b) => a.y - b.y);
  const d = document.querySelector('.sec-dash');
  dashY = d ? d.getBoundingClientRect().top + window.scrollY : 0;
}
function tFromY(y) {
  if (!anchors.length) return 0;
  if (y <= anchors[0].y) return anchors[0].t;
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (y <= b.y) return a.t + ((y - a.y) / Math.max(1, b.y - a.y)) * (b.t - a.t);
  }
  return anchors[anchors.length - 1].t;
}
function yFromT(T) {
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (T <= b.t) return a.y + ((T - a.t) / (b.t - a.t)) * (b.y - a.y);
  }
  return anchors[anchors.length - 1].y;
}
measure();

const lenis = new Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.95, touchMultiplier: 1.35 });
window.scrollTo(0, 0);

// ───────── 自动巡航（按演示视频的节奏自动滚完全程并循环；滚轮、触摸或按键即停）
const tourBtn = document.getElementById('tourBtn');
const tour = new Tour({
  onChange(on) {
    tourBtn.setAttribute('aria-pressed', String(on));
    tourBtn.querySelector('.lbl').textContent = on ? 'TOUR ON' : 'TOUR';
    showTip(on ? '自动巡航 开<small>滚动或按任意键停止</small>' : '自动巡航 关<small>Auto tour off</small>');
    desktopCtl.refresh();
  },
});
tourBtn.addEventListener('click', () => tour.toggle(Ts));
const stopTour = () => tour.stop();
window.addEventListener('wheel', stopTour, { passive: true });
window.addEventListener('touchstart', stopTour, { passive: true });
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || ['1', '2', '3', 'm', 'M', 't', 'T', 'Shift'].includes(e.key)) return;
  stopTour();
});

// ───────── 自适应配乐 + 事件时钟
// 分轨需要较多内存（四条 103 s 立体声解码后约 145 MB）：手机或内存 < 4 GB 时只解码一条完整混音
const mobileUA = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
const useStems = params.get('stems') === '1' || (!mobileUA && (navigator.deviceMemory || 8) >= 4 && params.get('stems') !== '0');
const music = new AdaptiveMusic({ base: new URL('audio/', document.baseURI).href, events: EVENTS, stems: useStems });
const clock = new EventClock(EVENTS);
if (params.has('mt')) music.clock0 = performance.now() - parseFloat(params.get('mt')) * 1000;
const soundBtn = document.getElementById('soundBtn');
const eqBars = [...soundBtn.querySelectorAll('.eq i')];
music.onChange((on) => {
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('.lbl').textContent = on ? 'BGM ON' : 'BGM';
  desktopCtl.refresh();
});
soundBtn.addEventListener('click', () => {
  if (!music.ready) { wantSound = !wantSound; showTip(wantSound ? '配乐加载中…<small>Loading score</small>' : '背景音乐 关<small>Muted</small>'); return; }
  const on = music.toggle();
  showTip(on ? '自适应配乐 开<small>Adaptive score · VSCO 2 CE</small>' : '背景音乐 关<small>Muted · 画面仍按节拍放电</small>');
});
document.getElementById('endSound').addEventListener('click', () => soundBtn.click());
let wantSound = false;

// 场景音效：沿滚动方向越过阈值时，在下一个拍点播放（并让泛光同拍重击一次）
const STINGERS = [
  { T: 1.95, name: 'grow', grid: 'beat', kick: 0.35 },     // 胞体长出分支
  { T: 5.95, name: 'surge', grid: 'beat', kick: 0.8 },     // 交叉通路（高潮）
  { T: 7.9, name: 'dive', grid: '16th', kick: 0.0 },       // 冲入轴突、黑场
  { T: 8.4, name: 'awaken', grid: 'beat', kick: 0.5 },     // 新神经元苏醒
];
const lastStinger = {};
let jumping = false;
if (scene) {
  // 网络里每形成一个新连接：钟琴单音量化到下一个十六分音符，突触在同一时刻闪光
  scene.onConnect = () => (entered && !jumping ? music.ping() : 0);
}

// ───────── 入场门
const gate = document.getElementById('gate');
const gateBar = document.getElementById('gateBar');
const gatePct = document.getElementById('gatePct');
let prog = { font: 0, audio: 0, gl: 0 };
function setProg() {
  const p = prog.font * 0.15 + prog.audio * 0.7 + prog.gl * 0.15;
  gateBar.style.width = `${(p * 100).toFixed(1)}%`;
  gatePct.textContent = `${Math.round(p * 100)}%`;
}
let intro = SKIP_GATE ? 1 : 0.04;
let introTarget = intro;
let introStart = 0;
const dock = document.getElementById('dock');

(async function boot() {
  if (!SKIP_GATE) lenis.stop();
  const fontP = (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => { prog.font = 1; setProg(); });
  const audioP = music.load((f) => { prog.audio = f; setProg(); })
    .then(() => { if (wantSound && !music.playing) music.play(); })
    .catch(() => { prog.audio = 1; setProg(); });
  if (scene) {
    try { scene.renderer.compile(scene.scene, scene.camera); } catch (e) { /* ignore */ }
  }
  prog.gl = 1; setProg();
  await Promise.race([Promise.all([fontP, audioP]), wait(10000)]);
  prog = { font: 1, audio: 1, gl: 1 }; setProg();
  if (SKIP_GATE) {
    gate.classList.add('out');
    dock.classList.add('on');
    if (DEBUG_T !== null) {
      requestAnimationFrame(() => { measure(); lenis.scrollTo(yFromT(DEBUG_T), { immediate: true, force: true }); });
    }
    blocks.forEach((b) => { const r = b.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) reveal(b); });
    return;
  }
  gate.classList.add('ready');
  gate.querySelectorAll('.gate-go').forEach((btn) => btn.addEventListener('click', () => enter(btn.dataset.sound === '1'), { once: true }));
})();

function enter(withSound) {
  if (entered) return;
  entered = true;
  gate.classList.add('out');
  lenis.start();
  introTarget = 1;
  introStart = performance.now();
  if (withSound) {
    if (music.ready) music.play(); else wantSound = true;
  }
  // 开场：树突生长的同时，竖琴 + 钟琴滑奏从下一个十六分音符起奏
  setTimeout(() => { const d = music.stinger('grow', '16th'); if (scene) scene.kick(d, 0.25); }, 160);
  setTimeout(() => dock.classList.add('on'), 1400);
  const hero = document.querySelector('.copy-hero');
  setTimeout(() => reveal(hero), 380);
  document.querySelectorAll('.r-nav').forEach((n, i) => {
    n.style.opacity = '0';
    n.style.transition = 'opacity .9s ease';
    setTimeout(() => { n.style.opacity = ''; }, 300 + i * 90);
  });
}

// ───────── 主循环
let lastNow = performance.now();
const perf = { n: 0, sum: 0 };
let Ts = DEBUG_T ?? 0;
const N = scene ? scene.spikeN : 8;
const EMPTY = [];
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  const tourStep = tour.step(dt);
  if (tourStep) {
    lenis.scrollTo(yFromT(tourStep.T), { immediate: true, force: true });
    if (tourStep.jump) Ts = tourStep.T;
  }
  lenis.raf(now);
  const y = lenis.animatedScroll ?? window.scrollY;
  const T = DEBUG_T !== null && !params.has('free') ? DEBUG_T : tFromY(y);
  const prevTs = Ts;
  Ts += (T - Ts) * (1 - Math.exp(-dt * 14));
  if (DEBUG_T !== null && !params.has('free')) Ts = T;
  jumping = Math.abs(Ts - prevTs) > 0.25;

  if (introTarget > intro) {
    const k = Math.min(1, (now - introStart) / 2800);   // 神经元版开场生长放慢，让生长锥穿过画面
    intro = 0.04 + 0.96 * k;
  }
  if (scene && entered && !scene.degraded && intro >= 1) {
    perf.n++; perf.sum += dt;
    if (perf.n === 120) {
      if (perf.sum / perf.n > 0.026) scene.degrade();
      perf.n = 1e9;
    }
  }

  // 场景音效（只在向前滚动、且不是跳转时触发）
  if (entered && !jumping && Ts > prevTs) {
    for (const s of STINGERS) {
      if (prevTs < s.T && Ts >= s.T && now - (lastStinger[s.name] || -1e9) > 4000) {
        lastStinger[s.name] = now;
        const d = music.stinger(s.name, s.grid);
        if (scene && s.kick) scene.kick(d, s.kick);
      }
    }
  }

  // 音乐时钟 → 最近的放电事件
  const mt = MT_FIX ?? music.now();
  const ev = entered || SKIP_GATE ? {
    pulse: clock.recent('pulse', mt, N),
    spark: clock.recent('spark', mt, N),
    bars: clock.recent('bars', mt, N, 26),
    lmix: clock.recent('lmix', mt, N),
  } : { pulse: EMPTY, spark: EMPTY, bars: EMPTY, lmix: EMPTY };

  if (scene) {
    scene.audio = music.level();
    scene.intro = intro;
    scene.update(Ts, dt, ev);
    const P = scene.params;
    music.setMix({ pad: P.mPad, pulse: P.mPulse, melody: P.mMel, spark: P.mSpark });
  }
  dashboard.update(Ts, y, dashY);
  updatePinBlocks();
  if (music.playing) {
    const b = music.bands(4);
    eqBars.forEach((el, i) => { el.style.height = `${3 + Math.min(1, b[i] * 1.6) * 9}px`; });
  } else {
    eqBars.forEach((el, i) => { el.style.height = `${3 + (i % 2) * 1}px`; });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

let rT = 0;
window.addEventListener('resize', () => {
  clearTimeout(rT);
  rT = setTimeout(() => {
    if (scene) scene.resize();
    dashboard.resize();
    lenis.resize();
    measure();
  }, 120);
});
window.addEventListener('load', () => { measure(); dashboard.resize(); });

document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href').slice(1);
    const target = id === 'top' ? 0 : document.getElementById(id);
    if (target === null) return;
    e.preventDefault();
    tour.stop();
    lenis.scrollTo(target === 0 ? 0 : target, { duration: 2.2 });
  });
});

window.addEventListener('keydown', (e) => {
  if (e.target && /input|textarea/i.test(e.target.tagName)) return;
  if (e.key === '1' || e.key === '2' || e.key === '3') setTheme(THEME_ORDER[+e.key - 1]);
  if (e.key === 'm' || e.key === 'M') soundBtn.click();
  if (e.key === 't' || e.key === 'T') tour.toggle(Ts);
});

// ───────── Claude 桌面应用模式（Install as app）
function jumpTo(href) {
  tour.stop();
  const target = href === '#top' ? 0 : document.querySelector(href);
  if (target === null) return;
  lenis.scrollTo(target, { duration: 2.2 });
}
desktopCtl = initDesktopApp({
  kind: 'neuro', themes: THEMES, order: THEME_ORDER,
  getTheme: () => themeId, setTheme: (id) => setTheme(id),
  isMusicOn: () => music.playing, toggleMusic: () => soundBtn.click(),
  tour, getT: () => Ts, jump: jumpTo,
  sections: [{ label: 'Neuron · 神经元', href: '#neuron' }, { label: 'Conduction · 传导', href: '#conduction' }, { label: 'Pathways · 交叉通路', href: '#pathways' }, { label: 'Monitor · 监测面板', href: '#monitor' }],
  otherApp: { label: '打开光纤版 Lumora Filaments', url: 'https://claude.ai/artifact/1YofMaEkEXqeJMpbxuvt18' },
  showTip, dock,
});

// 调试接口（截图、测试用）
window.__lumora = { tour, scene, setTheme, measure, yFromT, tFromY, lenis, music, clock, get T() { return Ts; } };

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
