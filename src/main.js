import Lenis from 'lenis';
import { Tour } from './ui/tour.js';
import { initDesktopApp } from './ui/desktopApp.js';
import { Scene } from './scene/Scene.js';
import { THEMES, THEME_ORDER } from './themes.js';
import { Scramble } from './ui/scramble.js';
import { BGM } from './ui/audio.js';
import { Dashboard } from './ui/dashboard.js';

const LOOP_SECONDS = 106.6667;
const params = new URLSearchParams(location.search);
const DEBUG_T = params.has('T') ? parseFloat(params.get('T')) : null;
const SKIP_GATE = params.has('nogate') || DEBUG_T !== null;
const root = document.documentElement;

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// ───────── 设备档位
// ?q=high 强制高画质（录制演示视频用）；?q=low 强制低画质
const lowPower = params.get('q') !== 'high' && (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
  || (navigator.hardwareConcurrency || 8) <= 4
  || Math.min(innerWidth, innerHeight) < 620
  || params.get('q') === 'low');

// ───────── 场景
const canvas = document.getElementById('gl');
let scene = null;
try {
  scene = new Scene(canvas, { quality: lowPower ? 'low' : 'high' });
} catch (err) {
  console.warn('WebGL 不可用，使用静态背景', err);
  root.classList.add('no-webgl');
  canvas.style.display = 'none';
}

// ───────── 色系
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
  scene && scene.setTheme(t, instant);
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
// data-pin：所在区块吸附到视口顶端后才原地乱码出现；回滚到区块之前则隐藏
const pinBlocks = [...document.querySelectorAll('[data-pin]')].map((el) => ({ el, sec: el.closest('.sec') }));
function updatePinBlocks() {
  if (!entered) return;
  for (const b of pinBlocks) {
    const top = b.sec.getBoundingClientRect().top;
    const stuck = top <= 2;
    const visible = b.sec.getBoundingClientRect().bottom > 0;
    if (stuck && visible && !b.el.classList.contains('is-in')) reveal(b.el);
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

// ───────── 仪表盘
const dashboard = new Dashboard();

// ───────── 滚动 → 场景时间 T
let anchors = [];
function measure() {
  anchors = [...document.querySelectorAll('[data-t]')]
    .map((el) => ({ t: +el.dataset.t, y: el.getBoundingClientRect().top + window.scrollY }))
    .sort((a, b) => a.y - b.y);
  const d = document.querySelector('.sec-dash');
  dashY = d ? d.getBoundingClientRect().top + window.scrollY : 0;
}
let dashY = 0;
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

// ───────── 音乐
const bgm = new BGM(new URL('audio/bgm.mp3', document.baseURI).href, LOOP_SECONDS);
const soundBtn = document.getElementById('soundBtn');
const eqBars = [...soundBtn.querySelectorAll('.eq i')];
bgm.onChange((on) => {
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('.lbl').textContent = on ? 'BGM ON' : 'BGM';
  desktopCtl.refresh();
});
soundBtn.addEventListener('click', () => {
  const on = bgm.toggle();
  showTip(on ? '背景音乐 开<small>Real instruments · VSCO 2 CE</small>' : '背景音乐 关<small>Muted</small>');
});
document.getElementById('endSound').addEventListener('click', () => soundBtn.click());

// ───────── 入场门
const gate = document.getElementById('gate');
const gateBar = document.getElementById('gateBar');
const gatePct = document.getElementById('gatePct');
let prog = { font: 0, audio: 0, gl: 0 };
function setProg() {
  const p = prog.font * 0.2 + prog.audio * 0.6 + prog.gl * 0.2;
  gateBar.style.width = `${(p * 100).toFixed(1)}%`;
  gatePct.textContent = `${Math.round(p * 100)}%`;
  return p;
}
let intro = SKIP_GATE ? 1 : 0.04;
let introTarget = intro;
const dock = document.getElementById('dock');

(async function boot() {
  if (!SKIP_GATE) lenis.stop();
  const fontP = (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => { prog.font = 1; setProg(); });
  const audioP = bgm.load((f) => { prog.audio = f; setProg(); }).catch(() => { prog.audio = 1; setProg(); });
  // 预编译着色器
  if (scene) {
    try { scene.renderer.compile(scene.scene, scene.camera); } catch (e) { /* ignore */ }
  }
  prog.gl = 1; setProg();
  await Promise.race([Promise.all([fontP, audioP]), wait(9000)]);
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
  if (withSound) bgm.play();
  setTimeout(() => dock.classList.add('on'), 1400);
  // 首屏文案：等光纤喷出后再解码
  const hero = document.querySelector('.copy-hero');
  setTimeout(() => reveal(hero), 380);
  document.querySelectorAll('.r-nav').forEach((n, i) => {
    n.style.opacity = '0';
    n.style.transition = 'opacity .9s ease';
    setTimeout(() => { n.style.opacity = ''; }, 300 + i * 90);
  });
}
let introStart = 0;

// ───────── 主循环
let lastNow = performance.now();
const perf = { n: 0, sum: 0 };
let Ts = DEBUG_T ?? 0;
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
  Ts += (T - Ts) * (1 - Math.exp(-dt * 14));
  if (DEBUG_T !== null && !params.has('free')) Ts = T;

  if (introTarget > intro) {
    const k = Math.min(1, (now - introStart) / 1900);
    intro = 0.04 + 0.96 * k;
  }
  // 自适应画质：入场 1.5 秒后统计 120 帧，平均超过 26ms（约 38fps）则降像素比
  if (scene && entered && !scene.degraded && intro >= 1) {
    perf.n++; perf.sum += dt;
    if (perf.n === 120) {
      if (perf.sum / perf.n > 0.026) scene.degrade();
      perf.n = 1e9;
    }
  }
  if (scene) {
    scene.audio = bgm.level();
    scene.intro = intro;
    scene.update(Ts, dt);
  }
  dashboard.update(Ts, y, dashY);
  updatePinBlocks();
  if (bgm.playing) {
    const b = bgm.bands(4);
    eqBars.forEach((el, i) => { el.style.height = `${3 + Math.min(1, b[i] * 1.6) * 9}px`; });
  } else {
    eqBars.forEach((el, i) => { el.style.height = `${3 + (i % 2) * 1}px`; });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ───────── 尺寸变化
let rT = 0;
window.addEventListener('resize', () => {
  clearTimeout(rT);
  rT = setTimeout(() => {
    scene && scene.resize();
    dashboard.resize();
    lenis.resize();
    measure();
  }, 120);
});
window.addEventListener('load', () => { measure(); dashboard.resize(); });

// 锚点链接：平滑滚动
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

// 键盘：1/2/3 切换色系，M 开关音乐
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
  kind: 'fiber', themes: THEMES, order: THEME_ORDER,
  getTheme: () => themeId, setTheme: (id) => setTheme(id),
  isMusicOn: () => bgm.playing, toggleMusic: () => soundBtn.click(),
  tour, getT: () => Ts, jump: jumpTo,
  sections: [{ label: 'Product · 平台', href: '#product' }, { label: 'Features · 问题', href: '#features' }, { label: 'Solutions · 方案', href: '#solutions' }, { label: 'Pricing · 未来', href: '#pricing' }, { label: 'Dashboard · 仪表盘', href: '#start' }],
  otherApp: { label: '打开神经元版 Lumora Neural', url: 'https://claude.ai/artifact/6fTcsQaETLPpdJKr6Fr5DF' },
  showTip, dock,
});

// 调试接口（截图用）
window.__lumora = { tour, scene, setTheme, measure, yFromT, tFromY, lenis, bgm, get T() { return Ts; } };

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
