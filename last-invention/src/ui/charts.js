// 图表：全部按容器的真实像素尺寸生成 SVG（手机上字号不会被缩小），窗口变化时重画。
const NS = 'http://www.w3.org/2000/svg';
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function tween(dur, fn, { delay = 0, ease = easeOut } = {}) {
  let raf, start;
  const t0 = performance.now() + delay * 1000;
  const loop = (now) => {
    if (now < t0) { raf = requestAnimationFrame(loop); return; }
    if (start === undefined) start = now;
    const t = reduced ? 1 : Math.min(1, (now - start) / (dur * 1000));
    fn(ease(t));
    if (t < 1) raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function svgFor(host) {
  host.innerHTML = '';
  const w = Math.max(200, host.clientWidth), h = Math.max(140, host.clientHeight);
  const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img' }, host);
  return { svg, w, h };
}
const fsz = (w) => (w < 520 ? 11 : w < 900 ? 12 : 13.5);

// 可重画的图表外壳：记住动画进度，重画后直接显示终态
function chart(host, draw) {
  const state = { played: false, step: 0, cancels: [] };
  const api = {
    render(animate = false) {
      state.cancels.forEach((c) => c()); state.cancels = [];
      draw(host, state, animate);
    },
    play() { state.played = true; api.render(true); },
    reset() { state.played = false; state.step = 0; state.cancels.forEach((c) => c()); state.cancels = []; host.innerHTML = ''; },
    setStep(s) { const prev = state.step; state.step = s; if (state.played) { state.anim = s > prev; api.render(false); state.anim = false; } },
    state,
  };
  // 容器尺寸变化（字体加载、窗口缩放、横竖屏）时按新尺寸重画
  if (window.ResizeObserver) {
    let lastW = 0, lastH = 0, raf = 0;
    new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h || (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2)) return;
      const first = lastW === 0;
      lastW = w; lastH = h;
      if (first || !state.played) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => api.render(false));
    }).observe(host);
  }
  return api;
}

// ———————————————————————— METR 任务时间跨度 ————————————————————————
const METR = [
  { name: 'Claude 3.7 Sonnet', t: 2025.15, h: 50 / 60, lab: '约 50 分钟' },
  { name: 'o3', t: 2025.29, h: 110 / 60, lab: '约 110 分钟' },
  { name: 'GPT-5', t: 2025.6, h: 137 / 60, lab: '2 小时 17 分' },
  { name: 'Claude Opus 4.5', t: 2025.9, h: 289 / 60, lab: '4 小时 49 分' },
  { name: 'Claude Mythos', t: 2026.36, h: 16, lab: '≥ 16 小时', lower: true },
];
const MILESTONES = [
  { h: 0.5, lab: '30 分钟' }, { h: 1, lab: '1 小时' }, { h: 8, lab: '1 个工作日' },
  { h: 40, lab: '1 个工作周' }, { h: 167, lab: '1 个工作月' }, { h: 2000, lab: '1 个工作年' },
];
export function metrChart(host) {
  return chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w), compact = w < 560;
    const m = { l: compact ? 64 : 92, r: 14, t: 16, b: 30 };
    const X0 = 2025, X1 = 2029, Y0 = Math.log2(0.38), Y1 = Math.log2(2600);
    const x = (t) => m.l + ((t - X0) / (X1 - X0)) * (w - m.l - m.r);
    const y = (hh) => h - m.b - ((Math.log2(hh) - Y0) / (Y1 - Y0)) * (h - m.t - m.b);
    const defs = el('defs', {}, svg);
    const cp = el('clipPath', { id: 'metr-clip' }, defs);
    el('rect', { x: m.l, y: m.t, width: w - m.l - m.r, height: h - m.t - m.b }, cp);
    const rv = el('clipPath', { id: 'metr-rev' }, defs);
    const revRect = el('rect', { x: m.l, y: 0, width: w, height: h }, rv);
    const rv2 = el('clipPath', { id: 'metr-rev2' }, defs);
    const revRect2 = el('rect', { x: x(2026.36), y: 0, width: w, height: h }, rv2);

    const g = el('g', {}, svg);
    for (const ms of MILESTONES) {
      const yy = y(ms.h);
      el('line', { x1: m.l, x2: w - m.r, y1: yy, y2: yy, class: ms.h >= 40 ? 'c-grid c-grid-strong' : 'c-grid' }, g);
      const t = el('text', { x: m.l - 8, y: yy + fs * 0.35, 'text-anchor': 'end', class: 'c-label', 'font-size': fs }, g);
      t.textContent = compact ? ms.lab.replace('1 个工作', '').replace('1 ', '') : ms.lab;
    }
    for (let yr = X0; yr <= X1; yr++) {
      const xx = x(yr);
      el('line', { x1: xx, x2: xx, y1: h - m.b, y2: h - m.b + 5, class: 'c-axis' }, g);
      const t = el('text', { x: xx, y: h - m.b + fs + 8, 'text-anchor': yr === X0 ? 'start' : yr === X1 ? 'end' : 'middle', class: 'c-label', 'font-size': fs }, g);
      t.textContent = yr;
    }
    el('line', { x1: m.l, x2: w - m.r, y1: h - m.b, y2: h - m.b, class: 'c-axis' }, g);
    // “现在”
    const nowX = x(2026.9);
    el('line', { x1: nowX, x2: nowX, y1: m.t, y2: h - m.b, class: 'c-now' }, g);
    const nt = el('text', { x: nowX + 6, y: m.t + fs + 2, class: 'c-label c-now-label', 'font-size': fs }, g);
    nt.textContent = '现在';

    // 推演锥（倍增 3.6–7 个月）与推演线（4.3 个月）
    const ext = el('g', { 'clip-path': 'url(#metr-clip)', class: 'c-ext' }, svg);
    const extInner = el('g', { 'clip-path': 'url(#metr-rev2)' }, ext);
    const t0 = 2026.36, h0 = 16;
    const path = (dbl) => { let d = ''; for (let t = t0; t <= X1 + 0.01; t += 0.02) { const hh = h0 * Math.pow(2, (t - t0) / dbl); d += (d ? 'L' : 'M') + x(t).toFixed(1) + ',' + y(hh).toFixed(1); } return d; };
    let cone = ''; { const up = []; const lo = []; for (let t = t0; t <= X1 + 0.01; t += 0.02) { up.push([x(t), y(h0 * Math.pow(2, (t - t0) / 0.3))]); lo.push([x(t), y(h0 * Math.pow(2, (t - t0) / (7 / 12)))]); } cone = 'M' + up.map((p) => p.join(',')).join('L') + 'L' + lo.reverse().map((p) => p.join(',')).join('L') + 'Z'; }
    el('path', { d: cone, class: 'c-cone' }, extInner);
    el('path', { d: path(4.3 / 12), class: 'c-extline' }, extInner);
    const extLabels = el('g', {}, extInner);
    const mk = [{ h: 40, lab: '一周', when: '≈ 2026 年底' }, { h: 167, lab: '一个月', when: '≈ 2027 年中' }, { h: 2000, lab: '一年', when: '≈ 2028 年底' }];
    for (const k of mk) {
      const t = t0 + (4.3 / 12) * Math.log2(k.h / h0);
      const cx = x(t), cy = y(k.h);
      el('circle', { cx, cy, r: 4.5, class: 'c-mile' }, extLabels);
      const tx = el('text', { x: cx - 10, y: cy - 10, 'text-anchor': 'end', class: 'c-mile-label', 'font-size': fs + 1 }, extLabels);
      tx.textContent = `${k.lab} · ${k.when}`;
    }
    const extNote = el('text', { x: w - m.r - 4, y: h - m.b - 10, 'text-anchor': 'end', class: 'c-label c-ext-note', 'font-size': fs }, extInner);
    extNote.textContent = compact ? '推演（若趋势延续）' : '推演：倍增 4.3 个月（虚线）· 灰带 3.6–7 个月';
    ext.style.opacity = st.step >= 1 ? 1 : 0;

    // 拟合趋势线 + 数据点
    const n = METR.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const p of METR) { const ly = Math.log2(p.h); sx += p.t; sy += ly; sxx += p.t * p.t; sxy += p.t * ly; }
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
    const data = el('g', { 'clip-path': 'url(#metr-rev)' }, svg);
    const ta = 2025.02, tb = 2026.45;
    el('line', { x1: x(ta), y1: y(Math.pow(2, a + b * ta)), x2: x(tb), y2: y(Math.pow(2, a + b * tb)), class: 'c-trend' }, data);
    METR.forEach((p, i) => {
      const cx = x(p.t), cy = y(p.h);
      el('circle', { cx, cy, r: p.lower ? 7 : 5.5, class: p.lower ? 'c-pt c-pt-lower' : 'c-pt' }, data);
      if (p.lower) el('path', { d: `M${cx - 5},${cy - 11} L${cx},${cy - 17} L${cx + 5},${cy - 11}`, class: 'c-arrow' }, data);
      const nt = el('text', { x: cx + (p.lower ? 12 : 0), y: p.lower ? cy + 4 : cy - 11, 'text-anchor': p.lower ? 'start' : 'middle', class: 'c-pt-num', 'font-size': fs }, data);
      nt.textContent = i + 1;
    });
    // 图例：编号 + 模型 + 数值（放在左上的空白区）
    const lg = el('g', { class: 'c-legend' }, data);
    const lh = fs + 9;
    const lx = m.l + 14, ly = m.t + fs + 6;
    METR.forEach((p, i) => {
      const t = el('text', { x: lx, y: ly + i * lh, 'font-size': fs, class: 'c-leg' }, lg);
      const a1 = el('tspan', { class: 'c-leg-num' }, t); a1.textContent = (i + 1) + '  ';
      const a2 = el('tspan', { class: 'c-leg-name' }, t); a2.textContent = p.name + '  ';
      const a3 = el('tspan', { class: 'c-leg-val' }, t); a3.textContent = p.lab;
    });
    const ft = el('text', { x: lx, y: ly + METR.length * lh + 4, 'font-size': fs, class: 'c-trend-label' }, lg);
    ft.textContent = `—— 拟合：约每 ${(12 / b).toFixed(1)} 个月翻一番`;

    if (animate) {
      revRect.setAttribute('width', 0);
      st.cancels.push(tween(1.8, (k) => revRect.setAttribute('width', (w * k).toFixed(1)), { delay: 0.35, ease: easeInOut }));
    }
    if (st.anim && st.step >= 1) {
      revRect2.setAttribute('width', 0);
      ext.style.opacity = 1;
      st.cancels.push(tween(2.2, (k) => revRect2.setAttribute('width', (w * k).toFixed(1)), { ease: easeInOut }));
    }
  });
}

// ———————————————————————— 算力：按 ×5/年 推算的线性柱 ————————————————————————
export function computeChart(host) {
  return chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w);
    const m = { l: 6, r: 6, t: fs * 2.6, b: fs + 14 };
    const years = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const vals = years.map((_, i) => Math.pow(5, i));
    const bw = (w - m.l - m.r) / years.length;
    const max = vals[vals.length - 1];
    const bars = [];
    years.forEach((yr, i) => {
      const x0 = m.l + i * bw + bw * 0.18, bwid = bw * 0.64;
      const fullH = Math.max(1.5, (vals[i] / max) * (h - m.t - m.b));
      const r = el('rect', { x: x0, width: bwid, y: h - m.b - fullH, height: fullH, class: i === years.length - 1 ? 'c-bar c-bar-hi' : 'c-bar' }, svg);
      const lab = el('text', { x: x0 + bwid / 2, y: h - m.b - fullH - 8, 'text-anchor': 'middle', class: 'c-val', 'font-size': fs }, svg);
      lab.textContent = vals[i] >= 10000 ? '×' + (vals[i] / 10000).toFixed(2) + ' 万' : '×' + vals[i].toLocaleString('en-US');
      const yl = el('text', { x: x0 + bwid / 2, y: h - 4, 'text-anchor': 'middle', class: 'c-label', 'font-size': fs }, svg);
      yl.textContent = yr;
      bars.push({ r, lab, fullH });
    });
    el('line', { x1: m.l, x2: w - m.r, y1: h - m.b, y2: h - m.b, class: 'c-axis' }, svg);
    if (animate) {
      bars.forEach((b, i) => {
        b.r.setAttribute('height', 0); b.r.setAttribute('y', h - m.b); b.lab.style.opacity = 0;
        st.cancels.push(tween(0.9, (k) => { const hh = b.fullH * k; b.r.setAttribute('height', hh); b.r.setAttribute('y', h - m.b - hh); b.lab.style.opacity = k; }, { delay: 0.5 + i * 0.22, ease: i === bars.length - 1 ? easeInOut : easeOut }));
      });
    }
  });
}

// ———————————————————————— 增长模式：倍增时间（对数柱） ————————————————————————
const MODES = [
  { name: '采集社会', val: '22.4 万年', days: 224000 * 365 },
  { name: '农业社会', val: '909 年', days: 909 * 365 },
  { name: '工业社会', val: '6.3 年', days: 6.3 * 365 },
  { name: '下一个模式？', val: '以“天”计？', days: 14, guess: true },
];
export function growthChart(host) {
  return chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w) + 1;
    const labW = w < 520 ? 84 : 118;
    const rowH = h / MODES.length;
    const maxL = Math.log10(MODES[0].days);
    const barMax = w - labW - 8;
    const rows = [];
    MODES.forEach((md, i) => {
      const cy = i * rowH + rowH / 2;
      const name = el('text', { x: 0, y: cy + fs * 0.35, class: md.guess ? 'c-mode-name c-guess' : 'c-mode-name', 'font-size': fs }, svg);
      name.textContent = md.name;
      const L = Math.max(0.6, Math.log10(md.days)) / maxL * barMax;
      const bh = Math.min(rowH * 0.46, 34);
      const r = el('rect', { x: labW, y: cy - bh / 2, width: L, height: bh, rx: 2, class: md.guess ? 'c-mbar c-mbar-guess' : 'c-mbar' }, svg);
      const inside = L > 150;
      const v = el('text', { x: inside ? labW + L - 10 : labW + L + 10, y: cy + fs * 0.36, 'text-anchor': inside ? 'end' : 'start', class: inside ? 'c-mval c-mval-in' : 'c-mval', 'font-size': fs }, svg);
      v.textContent = md.val;
      rows.push({ r, v, L, name });
    });
    if (animate) {
      rows.forEach((row, i) => {
        row.r.setAttribute('width', 0); row.v.style.opacity = 0; row.name.style.opacity = 0;
        st.cancels.push(tween(1.1, (k) => { row.r.setAttribute('width', row.L * k); row.v.style.opacity = k; row.name.style.opacity = Math.min(1, k * 2); }, { delay: 0.5 + i * 0.55 }));
      });
    }
  });
}

// ———————————————————————— 时间表塌缩（Metaculus） ————————————————————————
export function timelineChart(host) {
  return chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w) + 1;
    const m = { l: 10, r: 10 };
    const X0 = 2020, X1 = 2080;
    const x = (t) => m.l + ((t - X0) / (X1 - X0)) * (w - m.l - m.r);
    const ay = h * 0.62;
    el('line', { x1: m.l, x2: w - m.r, y1: ay, y2: ay, class: 'c-axis' }, svg);
    for (let yr = X0; yr <= X1; yr += 10) {
      el('line', { x1: x(yr), x2: x(yr), y1: ay - 6, y2: ay + 6, class: 'c-axis' }, svg);
      const t = el('text', { x: x(yr), y: ay + fs + 12, 'text-anchor': yr === X0 ? 'start' : yr === X1 ? 'end' : 'middle', class: 'c-label', 'font-size': fs }, svg);
      t.textContent = yr;
    }
    const nowX = x(2026.9);
    el('line', { x1: nowX, x2: nowX, y1: ay - 30, y2: ay + 6, class: 'c-now' }, svg);
    const narrow = w < 640;
    const nl = el('text', { x: narrow ? nowX - 5 : nowX, y: ay - (narrow ? 16 : 36), 'text-anchor': narrow ? 'end' : 'middle', class: 'c-label c-now-label', 'font-size': fs }, svg);
    nl.textContent = '现在';
    // 2020 年的预测（约 50 年后）
    const oldX = x(2070);
    el('circle', { cx: oldX, cy: ay, r: 6, class: 'c-old' }, svg);
    const ol = el('text', { x: oldX, y: ay - 18, 'text-anchor': 'middle', class: 'c-label', 'font-size': fs }, svg);
    ol.textContent = w < 520 ? '2020 年的预测' : '2020 年的预测：约 50 年后';
    // 2025–26 快照：2031–2033
    const band = el('rect', { x: x(2031), y: ay - 9, width: x(2033) - x(2031), height: 18, rx: 9, class: 'c-band' }, svg);
    const trail = el('line', { x1: oldX, x2: oldX, y1: ay, y2: ay, class: 'c-trail' }, svg);
    const dot = el('circle', { cx: oldX, cy: ay, r: 9, class: 'c-dot' }, svg);
    const nlab = el('text', { x: narrow ? x(2030.6) : x(2032), y: ay - (narrow ? 34 : 26), 'text-anchor': narrow ? 'start' : 'middle', class: 'c-hl-label', 'font-size': fs + 2 }, svg);
    nlab.textContent = '2031–2033';
    const target = x(2032);
    const set = (k) => {
      const cx = oldX + (target - oldX) * k;
      dot.setAttribute('cx', cx); trail.setAttribute('x2', cx);
      band.style.opacity = k; nlab.style.opacity = Math.max(0, k * 1.6 - 0.6);
    };
    if (animate) { set(0); st.cancels.push(tween(2.6, set, { delay: 0.9, ease: easeInOut })); } else set(st.played ? 1 : 0);
  });
}

// ———————————————————————— 压缩的世纪：一百根刻度从上排飞到下排 ————————————————————————
export function rulerChart(host) {
  return chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w) + 1;
    const m = { l: 4, r: 4 };
    const y1 = h * 0.28, y2 = h * 0.8;
    const W = w - m.l - m.r;
    const t1 = el('text', { x: m.l, y: y1 - 26, class: 'c-label', 'font-size': fs }, svg);
    t1.textContent = '原本的节奏：2025 → 2125，一百年';
    const t2 = el('text', { x: m.l, y: y2 - 34, class: 'c-hl-label', 'font-size': fs + 1 }, svg);
    t2.textContent = '压缩之后：同样的进展，2025 → 2030–2035';
    el('line', { x1: m.l, x2: w - m.r, y1, y2: y1, class: 'c-axis c-faint' }, svg);
    el('line', { x1: m.l, x2: m.l + W * 0.1, y1: y2, y2, class: 'c-axis' }, svg);
    el('line', { x1: m.l + W * 0.05, x2: m.l + W * 0.1, y1: y2 + 1, y2: y2 + 1, class: 'c-axis-hi' }, svg);
    const yl = [[2025, 0], [2075, 0.5], [2125, 1]];
    for (const [yr, f] of yl) {
      const tt = el('text', { x: m.l + W * f, y: y1 + fs + 14, 'text-anchor': f === 0 ? 'start' : f === 1 ? 'end' : 'middle', class: 'c-label c-faint', 'font-size': fs }, svg);
      tt.textContent = yr;
    }
    const lb = el('text', { x: m.l + W * 0.1 + 10, y: y2 + 5, class: 'c-label', 'font-size': fs }, svg);
    lb.textContent = '5–10 年';
    const ticks = [];
    for (let i = 0; i <= 100; i++) {
      const major = i % 10 === 0;
      const ln = el('line', { class: major ? 'c-tick c-tick-major' : 'c-tick' }, svg);
      ticks.push({ ln, i, major });
    }
    const place = (k) => {
      for (const t of ticks) {
        const d = Math.min(1, Math.max(0, (k * 1.5 - (t.i / 100) * 0.5)));
        const e = easeInOut(d);
        const xa = m.l + W * (t.i / 100), xb = m.l + W * 0.1 * (t.i / 100);
        const xx = xa + (xb - xa) * e, yy = y1 + (y2 - y1) * e;
        const L = t.major ? 16 : 8;
        t.ln.setAttribute('x1', xx); t.ln.setAttribute('x2', xx);
        t.ln.setAttribute('y1', yy - L); t.ln.setAttribute('y2', yy);
      }
    };
    if (animate) { place(0); st.cancels.push(tween(3.2, place, { delay: 0.9, ease: (t) => t })); } else place(st.played ? 1 : 0);
  });
}

// ———————————————————————— 递归回路：r 决定的倍增曲线 ————————————————————————
export function loopModel(r, T0 = 4 / 12, ceiling = 30) {
  const q = Math.pow(2, (r - 1) / r);
  const pts = [[0, 0]];
  let t = 0, total = 0;
  for (let n = 0; n < ceiling; n++) {
    const Tn = T0 / Math.pow(q, n);
    t += Tn;
    if (n < ceiling) total = t;
    pts.push([t, n + 1]);
    if (t > 400) break;
  }
  const T10 = T0 / Math.pow(q, 9);
  return { q, pts, total, T10, reached: pts.length - 1 >= ceiling };
}
export function loopChart(host) {
  let R = 1.3;
  const api = chart(host, (host, st, animate) => {
    const { svg, w, h } = svgFor(host);
    const fs = fsz(w);
    const m = { l: 34, r: 10, t: 12, b: 26 };
    const X1 = 8, Y1 = 32, ceil = 30;
    const x = (t) => m.l + (Math.min(t, X1) / X1) * (w - m.l - m.r);
    const y = (n) => h - m.b - (n / Y1) * (h - m.t - m.b);
    for (let n = 0; n <= 30; n += 10) {
      el('line', { x1: m.l, x2: w - m.r, y1: y(n), y2: y(n), class: 'c-grid' }, svg);
      const t = el('text', { x: m.l - 6, y: y(n) + fs * 0.35, 'text-anchor': 'end', class: 'c-label', 'font-size': fs }, svg);
      t.textContent = n;
    }
    for (let yr = 0; yr <= X1; yr += 2) {
      const t = el('text', { x: x(yr), y: h - 6, 'text-anchor': yr === 0 ? 'start' : yr === X1 ? 'end' : 'middle', class: 'c-label', 'font-size': fs }, svg);
      t.textContent = yr === 0 ? '0 年' : yr;
    }
    el('line', { x1: m.l, x2: w - m.r, y1: y(ceil), y2: y(ceil), class: 'c-ceil' }, svg);
    const cl = el('text', { x: w - m.r, y: y(ceil) - 6, 'text-anchor': 'end', class: 'c-label', 'font-size': fs }, svg);
    cl.textContent = '物理与算力上限（示意）';
    const yl = el('text', { x: m.l + 4, y: m.t + fs, class: 'c-label', 'font-size': fs }, svg);
    yl.textContent = '倍增次数';
    const toPath = (pts) => {
      let d = '';
      for (const [t, n] of pts) { if (t > X1 * 1.02) break; d += (d ? 'L' : 'M') + x(t).toFixed(1) + ',' + y(n).toFixed(1); }
      const last = pts[pts.length - 1];
      if (last[1] >= ceil && last[0] < X1) d += 'L' + x(X1).toFixed(1) + ',' + y(ceil).toFixed(1);
      return d;
    };
    el('path', { d: toPath(loopModel(1).pts), class: 'c-ref' }, svg);
    const rl = el('text', { x: x(X1) - 4, y: y(loopModel(1).pts.find((p) => p[0] >= X1 - 0.01)?.[1] ?? 24) + 16, 'text-anchor': 'end', class: 'c-label', 'font-size': fs }, svg);
    rl.textContent = 'r = 1：稳定指数';
    const main = el('path', { d: toPath(loopModel(R).pts), class: 'c-main' }, svg);
    api.main = main; api.toPath = toPath;
    if (animate) {
      main.style.strokeDasharray = '1'; main.setAttribute('pathLength', 1);
      main.style.strokeDashoffset = 1;
      st.cancels.push(tween(1.6, (k) => { main.style.strokeDashoffset = 1 - k; }, { delay: 0.6, ease: easeInOut }));
    }
  });
  api.setR = (r) => {
    R = r;
    if (api.main && api.toPath) {
      api.main.style.strokeDasharray = ''; api.main.removeAttribute('pathLength'); api.main.style.strokeDashoffset = '';
      api.main.setAttribute('d', api.toPath(loopModel(R).pts));
    }
  };
  return api;
}
