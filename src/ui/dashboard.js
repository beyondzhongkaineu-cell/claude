// 仪表盘：3D 倾斜升起、数字随滚动累加、阶梯柱状图生长
export class Dashboard {
  constructor() {
    this.el = document.getElementById('dash');
    this.fit = document.getElementById('dashFit');
    this.bars = document.getElementById('bars');
    this.counters = [...this.el.querySelectorAll('[data-count]')].map((el) => ({
      el,
      to: parseFloat(el.dataset.count),
      dec: +(el.dataset.dec || 0),
      pre: el.dataset.pre || '',
      suf: el.dataset.suf || '',
    }));
    this.buildBars();
    this.resize();
    this.last = -1;
  }

  buildBars() {
    // 5 个阶梯（Feb 6 → Feb 2），带浅色“顶面”形成立体感
    const vals = [0.98, 0.6, 0.42, 0.24, 0.13];
    const W = 500, H = 170, n = vals.length, cw = W / n, skew = 14, top = 7;
    let defs = `<defs>
      <linearGradient id="gFront" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart-a)"/><stop offset="1" stop-color="var(--chart-b)" stop-opacity=".92"/></linearGradient>
      <linearGradient id="gTop" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--chart-top)"/><stop offset="1" stop-color="var(--chart-a)"/></linearGradient>
      <linearGradient id="gSide" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--chart-b)" stop-opacity=".95"/><stop offset="1" stop-color="var(--chart-a)" stop-opacity=".6"/></linearGradient>
    </defs>`;
    let body = '';
    for (let i = 0; i < n; i++) {
      const x0 = i * cw, x1 = x0 + cw - skew;
      const y = H - vals[i] * H;
      const yNext = i < n - 1 ? H - vals[i + 1] * H : H;
      // 正面
      body += `<path d="M${x0},${H} L${x0},${y} L${x1},${y} L${x1},${H} Z" fill="url(#gFront)"/>`;
      // 顶面
      body += `<path d="M${x0},${y} L${x0 + 6},${y - top} L${x1 + 6},${y - top} L${x1},${y} Z" fill="url(#gTop)" opacity=".95"/>`;
      // 斜坡连接下一阶
      body += `<path d="M${x1},${y} L${x1 + 6},${y - top} L${x1 + skew + 6},${yNext - top} L${x1 + skew},${yNext} L${x1 + skew},${H} L${x1},${H} Z" fill="url(#gSide)"/>`;
    }
    this.bars.innerHTML = defs + `<g class="bars-g" style="transform-origin:50% 100%">${body}</g>`;
    this.barsG = this.bars.querySelector('.bars-g');
  }

  resize() {
    const vw = window.innerWidth;
    const gutter = vw < 760 ? 12 : Math.max(28, vw * 0.065);
    this.scale = Math.min(1, (vw - gutter * 2) / 1100);
    if (vw >= 1400) this.scale = Math.min(1.25, (vw * 0.86) / 1100);
    this.fit.style.height = `${this.el.offsetHeight * this.scale}px`;
    this.last = -1;
  }

  update(T) {
    const p = clamp01((T - 9.2) / 1.05);
    const q = clamp01((T - 9.3) / 1.35);
    const key = Math.round(p * 1000) * 10000 + Math.round(q * 1000);
    if (key === this.last) return;
    this.last = key;
    const e = 1 - Math.pow(1 - p, 3);
    const s = this.scale * (0.86 + 0.14 * e);
    this.el.style.opacity = String(Math.min(1, p * 2.6));
    this.el.style.transform = `translateY(${(1 - e) * 70}px) rotateX(${(1 - e) * 40}deg) scale(${s})`;
    this.el.style.filter = `brightness(${0.45 + 0.55 * e})`;
    const eq = 1 - Math.pow(1 - q, 4);
    for (const c of this.counters) {
      const v = c.to * (0.3 + 0.7 * eq);
      c.el.textContent = c.pre + fmt(v, c.dec) + c.suf;
    }
    if (this.barsG) this.barsG.style.transform = `scaleY(${0.15 + 0.85 * eq})`;
  }
}

function clamp01(x) { return Math.max(0, Math.min(1, x)); }
function fmt(v, dec) {
  return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
