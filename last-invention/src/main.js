import { Engine } from './gl/engine.js';
import { metrChart, computeChart, growthChart, timelineChart, rulerChart, loopChart, loopModel, tween, easeInOut } from './ui/charts.js';

// ———————————————————————— 每一页的镜头与粒子 ————————————————————————
// form：粒子形态；cam：镜头（dist 距离、theta 方位、phi 仰角、fov、fx/fy 主体在画面中的偏移比例）；camP：竖屏覆盖值
const CONFIG = {
  title: { form: 'disk', fo: { mode: 2, spread: 0.7, impulse: 38, spin: { axis: [0, 1, 0], speed: 0.14 } },
    cam: { dist: 36, theta: 0, phi: 0.17, fov: 36, fx: 0, fy: 0.24 }, camP: { dist: 62, fy: 0.25 },
    p: { bright: 1, size: 0.05, bloom: 1.05, focus: 36, dof: 0.012, noise: 0.04, pulse: 0, glow: 0.1, hot: 0, stiff: 6.5, damp: 0.925 } },
  quote: { form: 'starfield', fo: { mode: 0, spread: 1.4, spin: { axis: [0.2, 1, 0], speed: 0.012 } },
    cam: { dist: 11, theta: 0.4, phi: 0.05, fov: 50, fx: 0.25, fy: 0 }, camP: { dist: 14, fx: 0, fy: 0.24 },
    p: { bright: 0.9, size: 0.045, bloom: 1.0, focus: 11, dof: 0.03, noise: 0.03, pulse: 0, hot: 0.6 } },
  doubling: { form: 'grid', fo: { mode: 0, spread: 1.0 },
    cam: { dist: 27, theta: 0.55, phi: 0.92, fov: 38, fx: 0.21, fy: 0.02 }, camP: { dist: 40, fx: 0, fy: 0.24 },
    p: { bright: 0.55, size: 0.042, bloom: 0.75, focus: 27, dof: 0.01, noise: 0, pulse: 0.5, pulseFreq: 1, pulseSpeed: 0.12, hot: 0 } },
  compute: { form: 'wafer', fo: { mode: 2, spread: 1.4, spin: { axis: [0, 1, 0], speed: 0.05 } },
    cam: { dist: 35, theta: -0.3, phi: 0.85, fov: 38, fx: 0.25, fy: 0 }, camP: { dist: 50, fx: 0, fy: 0.27 },
    p: { bright: 0.62, size: 0.04, bloom: 0.85, focus: 35, dof: 0.01, noise: 0.02, pulse: 0.3, pulseFreq: 1, pulseSpeed: 0.18 } },
  engines: { form: 'streams', fo: { mode: 1, spread: 1.5 },
    cam: { dist: 27, theta: 0.25, phi: 0.1, fov: 42, fx: 0, fy: 0.18 }, camP: { dist: 46, fy: 0.3, theta: 0.5 },
    p: { bright: 0.85, size: 0.045, bloom: 1.0, focus: 27, dof: 0.02, noise: 0.06, pulse: 1, pulseFreq: 5, pulseSpeed: 0.6 } },
  metr: { form: 'spiral', fo: { mode: 2, spread: 1.4, spin: { axis: [0, 0, 1], speed: -0.08 } },
    cam: { dist: 26, theta: 0.2, phi: 0.5, fov: 40, fx: 0.3, fy: -0.05 }, camP: { dist: 34, fx: 0, fy: 0.3 },
    p: { bright: 0.45, size: 0.045, bloom: 0.8, focus: 26, dof: 0.02, noise: 0.03, pulse: 0.8, pulseFreq: 3, pulseSpeed: 0.25, glow: 0.15 } },
  exams: { form: 'tiles', fo: { mode: 0, spread: 1.2, impulse: 6, spin: { axis: [0, 1, 0], speed: 0.03 } },
    cam: { dist: 26, theta: 0, phi: 0.05, fov: 44, fx: 0, fy: 0.12 }, camP: { dist: 30, fy: 0.26 },
    p: { bright: 0.75, size: 0.045, bloom: 0.9, focus: 22, dof: 0.05, noise: 0.03, pulse: 0.8, pulseFreq: 1, pulseSpeed: 0.15 } },
  loop: { form: 'knot', fo: { mode: 0, spread: 1.4, spin: { axis: [0.3, 1, 0.2], speed: 0.1 } },
    cam: { dist: 30, theta: 0, phi: 0.15, fov: 40, fx: 0.27, fy: 0 }, camP: { dist: 42, fx: 0, fy: 0.3 },
    p: { bright: 0.85, size: 0.045, bloom: 1.0, focus: 30, dof: 0.02, noise: 0.04, pulse: 1.1, pulseFreq: 4, pulseSpeed: 0.3 } },
  geniuses: { form: 'city', fo: { mode: 1, spread: 1.6, spin: { axis: [0, 1, 0], speed: 0.025 } },
    cam: { dist: 30, theta: 0.6, phi: 0.62, fov: 44, fx: 0.16, fy: 0.02, ty: -1 }, camP: { dist: 38, fx: 0, fy: 0.24 },
    p: { bright: 0.9, size: 0.04, bloom: 1.0, focus: 30, dof: 0.01, noise: 0.03, pulse: 0.9, pulseFreq: 7, pulseSpeed: 0.3 } },
  century: { form: 'tunnel', fo: { mode: 2, spread: 1.2 },
    cam: { dist: 14, theta: 0, phi: 0, fov: 62, fx: 0.18, fy: 0, ty: 0 }, camP: { fx: 0, fy: 0.16 },
    p: { bright: 0.85, size: 0.05, bloom: 1.1, focus: 20, dof: 0.012, noise: 0, pulse: 0, warp: 1, warpSpeed: 16 } },
  pharma: { form: 'protein', fo: { mode: 0, spread: 1.3, spin: { axis: [0, 1, 0], speed: 0.12 } },
    cam: { dist: 24, theta: 0, phi: 0.2, fov: 40, fx: 0.25, fy: 0 }, camP: { dist: 32, fx: 0, fy: 0.27 },
    p: { bright: 0.5, size: 0.042, bloom: 0.8, focus: 24, dof: 0.02, noise: 0.02, pulse: 0.9, pulseFreq: 9, pulseSpeed: 0.12 } },
  growth: { form: 'planet', fo: { mode: 2, spread: 1.3, spin: { axis: [0.1, 1, 0], speed: 0.08 } },
    cam: { dist: 27, theta: 0, phi: 0.3, fov: 40, fx: 0.27, fy: 0 }, camP: { dist: 36, fx: 0, fy: 0.3 },
    p: { bright: 0.62, size: 0.042, bloom: 0.85, focus: 27, dof: 0.015, noise: 0.02, pulse: 0.5, pulseFreq: 2, pulseSpeed: 0.1 } },
  physics: { form: 'dyson', fo: { mode: 2, spread: 1.4, spin: { axis: [0.2, 1, 0.1], speed: 0.07 } },
    cam: { dist: 30, theta: 0.3, phi: 0.35, fov: 40, fx: 0.25, fy: 0 }, camP: { dist: 40, fx: 0, fy: 0.28 },
    p: { bright: 0.5, size: 0.042, bloom: 0.95, focus: 30, dof: 0.015, noise: 0.02, pulse: 0.6, pulseFreq: 2, pulseSpeed: 0.2 } },
  fork: { form: 'fork', fo: { mode: 1, spread: 1.4 },
    cam: { dist: 31, theta: 0.12, phi: 0.05, fov: 40, fx: -0.13, fy: -0.09 }, camP: { dist: 46, fx: 0, fy: 0.24 },
    p: { bright: 0.85, size: 0.045, bloom: 1.0, focus: 31, dof: 0.015, noise: 0.04, pulse: 1, pulseFreq: 3, pulseSpeed: 0.4 } },
  timeline: { form: 'dial', fo: { mode: 2, spread: 1.3 },
    cam: { dist: 28, theta: 0, phi: 0, fov: 40, fx: 0, fy: -0.02 }, camP: { dist: 40, fy: 0.2 },
    p: { bright: 0.32, size: 0.045, bloom: 0.8, focus: 28, dof: 0.02, noise: 0.02, pulse: 1.4, pulseFreq: 1, pulseSpeed: -0.12 } },
  finale: { form: 'text', fo: { mode: 1, spread: 1.0, text: '最后的发明' },
    cam: { dist: 28, theta: 0, phi: 0, fov: 40, fx: 0, fy: 0.04 }, camP: { dist: 70, fy: 0.08 },
    p: { bright: 1.05, size: 0.042, bloom: 1.0, focus: 28, dof: 0.012, noise: 0.02, pulse: 0.35, pulseFreq: 1, pulseSpeed: 0.2, hot: 0, stiff: 5.5, damp: 0.925 } },
  sources: { form: 'starfield', fo: { mode: 0, spread: 1.2, spin: { axis: [0.2, 1, 0], speed: 0.01 } },
    cam: { dist: 11, theta: 2.0, phi: 0.2, fov: 50, fx: 0, fy: 0 }, camP: {},
    p: { bright: 0.35, size: 0.045, bloom: 0.6, focus: 11, dof: 0.03, noise: 0.02, pulse: 0, hot: 0 } },
};
const BASE_PARAMS = { warp: 0, hot: 0, glow: 0.05, turb: 0.35, stiff: 3.2, damp: 0.94, exposure: 1.15, pulseFreq: 3, warpSpeed: 18 };
const BASE_CAM = { tx: 0, ty: 0, tz: 0 };

const ACTS = [
  null,
  { num: '第一章', title: '引信', en: 'The Fuse' },
  { num: '第二章', title: '链式反应', en: 'Chain Reaction' },
  { num: '第三章', title: '冲击波', en: 'Shockwave' },
  { num: '第四章', title: '岔路口', en: 'The Fork' },
  null,
];
const ACT_LABEL = ['序章 · Prologue', '第一章 · The Fuse', '第二章 · Chain Reaction', '第三章 · Shockwave', '第四章 · The Fork', '附录 · Sources'];
const SERIF = '"Noto Serif SC", "Songti SC", "STSong", "SimSun", serif';

// ———————————————————————— 启动 ————————————————————————
const params = new URLSearchParams(location.search);
const coarse = window.matchMedia('(pointer: coarse)').matches;
const mobile = coarse || Math.min(screen.width, screen.height) < 700;
// ?capture：录视频模式（虚拟时钟逐帧驱动，隐藏操作按钮）
const capture = params.has('capture');
if (capture) document.body.classList.add('capture');
const count = params.get('n') === '17' ? 131072 : params.get('n') === '15' ? 32768 : (mobile && !capture) ? 32768 : 65536;
const portraitMQ = window.matchMedia('(max-aspect-ratio: 1/1)');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let engine = null;
try {
  engine = new Engine(document.getElementById('gl'), { mobile: mobile && !capture, count, prMax: capture ? 2 : 0 });
} catch (e) {
  document.body.classList.add('no-gl');
  console.warn('WebGL 不可用，使用静态背景：', e);
}

// 标题逐字拆分（英文单词整体动画，避免词中断行）
for (const h of document.querySelectorAll('.chars')) {
  let i = 0;
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const frag = document.createDocumentFragment();
        const tokens = child.textContent.match(/\s+|[“‘「『（《]*(?:[A-Za-z0-9.\-–]+|.)[，。、：；！？”’」』）》,.!?:;]*/gu) || [];
        for (const t of tokens) {
          if (/^\s+$/.test(t)) { frag.appendChild(document.createTextNode(t)); continue; }
          const s = document.createElement('span');
          s.className = 'ch'; s.style.setProperty('--i', i++); s.textContent = t;
          if ([...t].length > 1) { const w = document.createElement('span'); w.className = 'w'; w.appendChild(s); frag.appendChild(w); } else frag.appendChild(s);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === 1) walk(child);
    }
  };
  walk(h);
}

const slides = [...document.querySelectorAll('.slide')];
const counterEl = document.getElementById('counter');
const actLabel = document.getElementById('actLabel');
const chapterEl = document.getElementById('chapter');
const rail = document.getElementById('rail');
slides.forEach((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', `第 ${i + 1} 页：${s.getAttribute('aria-label')}`);
  b.title = s.getAttribute('aria-label');
  if (i > 0 && s.dataset.act !== slides[i - 1].dataset.act) b.classList.add('act-start');
  b.addEventListener('click', (e) => { e.stopPropagation(); go(i, { dir: i > cur ? 1 : -1 }); });
  rail.appendChild(b);
});

// ———————————————————————— 图表与交互 ————————————————————————
const charts = {
  metr: metrChart(document.getElementById('chartMetr')),
  compute: computeChart(document.getElementById('chartCompute')),
  growth: growthChart(document.getElementById('chartGrowth')),
  timeline: timelineChart(document.getElementById('chartTimeline')),
  century: rulerChart(document.getElementById('chartRuler')),
  loop: loopChart(document.getElementById('chartLoop')),
};

const rSlider = document.getElementById('rSlider');
function updateLoop() {
  const r = parseFloat(rSlider.value);
  const m = loopModel(r);
  document.getElementById('rOut').textContent = r.toFixed(2);
  const pct = (m.q - 1) * 100;
  document.getElementById('roQ').textContent = Math.abs(pct) < 0.5 ? '和上一次一样快' : pct > 0 ? `比上一次快 ${pct.toFixed(0)}%` : `比上一次慢 ${((1 / m.q - 1) * 100).toFixed(0)}%`;
  const t = m.total;
  document.getElementById('roT').textContent = !m.reached || t > 100 ? '超过一个世纪' : t < 1 ? `${(t * 12).toFixed(1)} 个月` : `${t.toFixed(1)} 年`;
  document.getElementById('roS').textContent = r < 0.97 ? '放缓：越来越慢' : r <= 1.03 ? '稳定的指数增长' : '爆炸：直到撞上物理上限';
  charts.loop.setR(r);
  if (engine && slides[cur]?.dataset.key === 'loop') engine.set({ pulseSpeed: 0.3 * Math.pow(2, (r - 1) * 1.6) });
}
rSlider.addEventListener('input', updateLoop);
updateLoop();

// 倍增演示
const dbl = { timer: null, start: null };
const maxK = Math.round(Math.log2(engine ? engine.N : 65536));
function setDbl(k) {
  const n = Math.pow(2, k), N = Math.pow(2, maxK);
  document.getElementById('dblK').textContent = k;
  document.getElementById('dblN').textContent = n.toLocaleString('en-US');
  const pct = (n / N) * 100;
  document.getElementById('dblPct').textContent = (pct < 0.1 ? pct.toFixed(3) : pct < 10 ? pct.toFixed(1) : pct.toFixed(0)) + '%';
  document.getElementById('dblBar').style.width = pct + '%';
  document.getElementById('dblNote').classList.toggle('shown', k === maxK);
  if (engine) engine.setVisible(n, true);
}
function runDoubling(delay = 2000) {
  stopDoubling();
  if (engine) engine.setVisible(1);
  setDbl(0);
  document.getElementById('dblNote').classList.remove('shown');
  let k = 0;
  dbl.start = setTimeout(() => {
    setDbl(0);
    dbl.timer = setInterval(() => {
      k++;
      setDbl(k);
      if (k >= maxK) { clearInterval(dbl.timer); dbl.timer = null; if (engine) { engine.shock(0.6, 0.65, 0.5); engine.doFlash(0.12); } }
    }, reduced ? 120 : 430);
  }, reduced ? 300 : delay);
}
function stopDoubling() { clearTimeout(dbl.start); clearInterval(dbl.timer); dbl.timer = null; }
document.getElementById('dblReplay').addEventListener('click', (e) => { e.stopPropagation(); runDoubling(900); });

function countUp(slide) {
  for (const el of slide.querySelectorAll('[data-count]')) {
    const target = +el.dataset.count;
    tween(2.2, (k) => { el.textContent = Math.round(target * k).toLocaleString('en-US'); }, { delay: 1.5, ease: easeInOut });
  }
}

const HOOKS = {
  quote: {
    step(s, anim) {
      if (!engine) return;
      if (s >= 1) {
        engine.setFormation('burst', { mode: 0, spread: 0.25, impulse: anim ? 5 : 0, spin: CONFIG.quote.fo.spin });
        engine.set({ hot: 0.8, bloom: 1.05 });
        if (anim) { engine.shock(1, portraitMQ.matches ? 0.5 : 0.75, portraitMQ.matches ? 0.28 : 0.5); engine.doFlash(0.22); }
      } else { engine.setFormation('starfield', CONFIG.quote.fo); engine.set({ hot: 0.6, bloom: 1.0 }); }
    },
  },
  doubling: { enter() { runDoubling(); }, leave() { stopDoubling(); if (engine) engine.setVisible(engine.N); } },
  compute: { enter() { charts.compute.play(); } },
  metr: { enter() { charts.metr.reset(); charts.metr.play(); }, step(s) { charts.metr.setStep(s); } },
  loop: { enter() { charts.loop.play(); updateLoop(); } },
  geniuses: { enter(sl) { countUp(sl); } },
  century: { enter() { charts.century.play(); } },
  growth: { enter() { charts.growth.play(); } },
  timeline: { enter() { charts.timeline.play(); } },
  finale: {
    leave() { if (engine) engine.setVisible(engine.N); },
    step(s, anim) {
      if (!engine) return;
      if (s >= 1) {
        engine.setFormation('star', { mode: 3, spread: 1.3 });
        engine.setVisible(Math.min(engine.N, 9000));
        engine.setCamera({ fy: portraitMQ.matches ? 0.3 : 0.27 });
        engine.set({ bright: 0.4, bloom: 0.55, bloomRadius: 0.3, size: 0.045, pulse: 0, hot: 0 });
        if (anim) setTimeout(() => { if (slides[cur].dataset.key === 'finale' && step >= 1) { engine.shock(0.8); engine.doFlash(0.15); } }, 2300);
      } else {
        engine.setFormation('text', { ...CONFIG.finale.fo, font: SERIF });
        engine.setVisible(engine.N);
        engine.set(CONFIG.finale.p);
        engine.setCamera({ fy: portraitMQ.matches ? CONFIG.finale.camP.fy : CONFIG.finale.cam.fy });
      }
    },
  },
};

// ———————————————————————— 翻页 ————————————————————————
let cur = -1, step = 0, chapterTimer = null;

function applyScene(key, dir, firstLoad) {
  if (!engine) return;
  const c = CONFIG[key];
  const fo = { ...c.fo };
  if (key === 'finale') fo.font = SERIF;
  if (firstLoad && key !== 'title') fo.impulse = 0;
  engine.setFormation(c.form, fo);
  // 竖屏时文字压在粒子上，内容多的页把粒子调暗一些
  const dense = portraitMQ.matches && slides[cur].classList.contains('dense');
  // 竖屏镜头拉远时，景深焦点跟着移，否则主体会整体失焦
  const pFocus = portraitMQ.matches && c.camP && c.camP.dist ? { focus: (c.p.focus || 30) + (c.camP.dist - c.cam.dist) } : {};
  engine.set({ ...BASE_PARAMS, ...c.p, ...pFocus, ...(dense ? { bright: (c.p.bright || 1) * 0.55, bloom: (c.p.bloom || 1) * 0.7 } : {}) });
  const cam = { ...BASE_CAM, ...c.cam, ...(portraitMQ.matches ? c.camP : {}) };
  engine.setCamera(cam);
  engine.setOrbit(key === 'title' ? 0.025 : key === 'geniuses' ? 0.02 : 0.008);
  if (key === 'title' && !firstLoad) engine.shock(0.7, 0.5, 0.4);
}

function maxSteps(i) { return +(slides[i].dataset.steps || 0); }

function setStep(s, anim = true) {
  step = s;
  const sl = slides[cur];
  for (const el of sl.querySelectorAll('[data-step]')) el.classList.toggle('shown', +el.dataset.step <= s);
  const h = HOOKS[sl.dataset.key];
  if (h && h.step) h.step(s, anim);
}

function go(i, { dir = 1, toStep = 0, firstLoad = false } = {}) {
  if (i < 0 || i >= slides.length || i === cur) return;
  const prevIdx = cur;
  const old = slides[prevIdx];
  if (old) {
    old.classList.remove('on');
    old.classList.add('out');
    old.setAttribute('aria-hidden', 'true');
    const h = HOOKS[old.dataset.key];
    if (h && h.leave) h.leave(old);
    setTimeout(() => { if (slides[cur] !== old) { old.classList.remove('out'); for (const el of old.querySelectorAll('[data-step]')) el.classList.remove('shown'); } }, 650);
  }
  cur = i;
  const sl = slides[i];
  const act = +sl.dataset.act;
  const newAct = old && dir > 0 && +old.dataset.act !== act && ACTS[act];
  clearTimeout(chapterTimer);
  chapterEl.classList.remove('show');
  if (newAct && !reduced) {
    chapterEl.querySelector('.chap-num').textContent = newAct.num;
    chapterEl.querySelector('.chap-title').textContent = newAct.title;
    chapterEl.querySelector('.chap-en').textContent = newAct.en;
    void chapterEl.offsetWidth;
    chapterEl.classList.add('show');
    chapterTimer = setTimeout(() => chapterEl.classList.remove('show'), 2200);
  }
  sl.style.setProperty('--base', newAct && !reduced ? '1.55s' : firstLoad ? '0.6s' : '0.3s');
  sl.classList.remove('out');
  sl.removeAttribute('aria-hidden');
  const inner = sl.querySelector('.inner');
  if (inner) inner.scrollTop = 0;
  void sl.offsetWidth;
  sl.classList.add('on');
  applyScene(sl.dataset.key, dir, firstLoad);
  const h = HOOKS[sl.dataset.key];
  if (h && h.enter) h.enter(sl);
  step = 0;
  for (const el of sl.querySelectorAll('[data-step]')) el.classList.remove('shown');
  if (toStep > 0) setStep(toStep, false);

  counterEl.textContent = `${String(i + 1).padStart(2, '0')} / ${slides.length}`;
  actLabel.textContent = ACT_LABEL[act];
  [...rail.children].forEach((b, k) => { b.classList.toggle('cur', k === i); b.classList.toggle('past', k < i); });
  try { history.replaceState(null, '', '#slide-' + (i + 1)); } catch (e) { /* 托管页面可能不允许 */ }
}

function next() {
  if (step < maxSteps(cur)) setStep(step + 1);
  else go(cur + 1, { dir: 1 });
}
function prev() {
  if (step > 0) setStep(step - 1);
  else if (cur > 0) go(cur - 1, { dir: -1, toStep: maxSteps(cur - 1) });
}

// ———————————————————————— 输入 ————————————————————————
const INTERACTIVE = 'button, a, input, label, select, textarea, .table-wrap, .slider-box, .rail, .navbtns, .chrome-top';
document.getElementById('nextBtn').addEventListener('click', (e) => { e.stopPropagation(); next(); });
document.getElementById('prevBtn').addEventListener('click', (e) => { e.stopPropagation(); prev(); });
document.getElementById('fsBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleFS(); });
function toggleFS() {
  const d = document;
  if (d.fullscreenElement) d.exitFullscreen?.().catch(() => {});
  else d.documentElement.requestFullscreen?.().catch(() => {});
}

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return;
  switch (e.key) {
    case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter':
      if (e.key === 'Enter' && tag === 'BUTTON') return;
      e.preventDefault(); next(); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace':
      e.preventDefault(); prev(); break;
    case 'Home': e.preventDefault(); go(0, { dir: -1 }); break;
    case 'End': e.preventDefault(); go(slides.length - 1, { dir: 1 }); break;
    case 'f': case 'F': toggleFS(); break;
    default:
  }
});

document.getElementById('deck').addEventListener('click', (e) => {
  if (e.target.closest(INTERACTIVE)) return;
  const sel = window.getSelection && window.getSelection();
  if (sel && String(sel).length > 0) return;
  next();
});

let wheelAcc = 0, wheelLock = 0;
window.addEventListener('wheel', (e) => {
  const sc = e.target.closest && e.target.closest('.table-wrap, .inner');
  if (sc && sc.scrollHeight > sc.clientHeight + 4) {
    const atTop = sc.scrollTop <= 0, atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
    if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) return;
  }
  const now = performance.now();
  if (now < wheelLock) return;
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) > 60) {
    wheelAcc > 0 ? next() : prev();
    wheelAcc = 0; wheelLock = now + 900;
  }
}, { passive: true });

let touch = null;
window.addEventListener('touchstart', (e) => { const t = e.touches[0]; touch = { x: t.clientX, y: t.clientY, t: performance.now(), target: e.target }; }, { passive: true });
window.addEventListener('touchend', (e) => {
  if (!touch) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  const onUI = touch.target.closest && touch.target.closest('input, .table-wrap');
  if (!onUI && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) { dx < 0 ? next() : prev(); }
  touch = null;
}, { passive: true });

window.addEventListener('pointermove', (e) => {
  if (!engine || e.pointerType !== 'mouse') return;
  engine.pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
  engine.pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
});

let resizeT = null;
window.addEventListener('resize', () => {
  if (engine) engine.resize();
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    for (const k in charts) if (charts[k].state.played) charts[k].render(false);
    if (engine && cur >= 0) {
      const c = CONFIG[slides[cur].dataset.key];
      engine.setCamera({ ...BASE_CAM, ...c.cam, ...(portraitMQ.matches ? c.camP : {}) });
    }
  }, 160);
});

// ———————————————————————— 渲染循环与自动画质 ————————————————————————
let last = performance.now(), frames = 0, acc = 0, quality = 0, running = true;
function frame(now) {
  if (!running) return;
  const dt = (now - last) / 1000;
  last = now;
  if (engine) {
    engine.update(dt);
    frames++;
    if (frames > 45 && frames <= 165) acc += dt;
    if (frames === 165 && quality < 2) {
      const avg = acc / 120;
      if (avg > 0.034) { quality = avg > 0.05 ? 2 : 1; engine.setQuality(quality); }
      if (quality === 1) { frames = 0; acc = 0; }
    }
  }
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) running = false;
  else if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
});

// 首页：从“奇点”炸开成吸积盘
const m = /slide-(\d+)/.exec(location.hash);
const startIdx = m ? Math.min(slides.length - 1, Math.max(0, +m[1] - 1)) : 0;
const T = params.get('T');
if (capture) {
  // 录制接口：由外部脚本推进虚拟时间，再逐帧调用 __tick
  window.__engine = engine;
  if (engine && params.get('b')) engine.brightMul = +params.get('b');
  window.__tick = (dt) => { if (engine) engine.update(dt); };
  window.__go = (i) => go(i, { dir: i > cur ? 1 : -1, firstLoad: cur < 0 });
  window.__next = () => next();
  window.__setR = (v) => { rSlider.value = v; updateLoop(); };
  // CSS 过渡/动画改为按虚拟时间手动定位
  window.__syncAnims = () => {
    const now = performance.now();
    for (const a of document.getAnimations()) {
      if (a.__t0 === undefined) { a.__t0 = now; a.pause(); }
      a.currentTime = now - a.__t0;
    }
  };
} else {
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
  setTimeout(() => {
    go(startIdx, { firstLoad: true, toStep: T ? +T : 0 });
  }, engine ? 250 : 0);
}

window.__ff = (sec) => { if (engine) engine.simulate(sec); };
window.addEventListener('hashchange', () => {
  const mm = /slide-(\d+)/.exec(location.hash);
  if (mm) { const i = Math.min(slides.length - 1, Math.max(0, +mm[1] - 1)); if (i !== cur) go(i, { dir: i > cur ? 1 : -1 }); }
});
portraitMQ.addEventListener?.('change', () => window.dispatchEvent(new Event('resize')));
