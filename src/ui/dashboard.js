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
    const sticky = this.fit.parentElement;
    this.stickyTop = parseFloat(getComputedStyle(sticky).top) || window.innerHeight * 0.19;
    this.last = -1;
  }

  // 期望的面板顶边（视口高度比例），取自原视频：19.3s 底部出现 → 20.3s 55% → 21.5s 25% → 23.5s 19%
  wantTop(T) {
    const pts = [[8.85, 1.02], [8.95, 0.88], [9.1, 0.78], [9.3, 0.66], [9.5, 0.58], [9.65, 0.5], [9.8, 0.45], [10.05, 0.305], [10.3, 0.245], [10.45, this.stickyTop / window.innerHeight]];
    const rest = this.stickyTop / window.innerHeight;   // 手机端吸附位置更低（30%），途经点不得高于它
    if (T <= pts[0][0]) return Math.max(rest, pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const [t0, v0] = pts[i], [t1, v1] = pts[i + 1];
      if (T <= t1) return Math.max(rest, v0 + (v1 - v0) * ((T - t0) / (t1 - t0)));
    }
    return -1;
  }

  update(T, scrollY = 0, dashY = 0) {
    const p = clamp01((T - 8.85) / 1.2);
    const q = clamp01((T - 9.2) / 1.35);
    const vh = window.innerHeight;
    const natTop = Math.max(this.stickyTop, dashY - scrollY);
    const want = this.wantTop(T);
    const extra = want < 0 ? 0 : want * vh - natTop;
    const key = Math.round(p * 1000) * 10000 + Math.round(q * 1000) + Math.round(extra) * 1e7;
    if (key === this.last) return;
    this.last = key;
    const e = 1 - Math.pow(1 - p, 3);
    const s = this.scale * (0.86 + 0.14 * e);
    this.el.style.opacity = String(Math.min(1, p * 3));
    // 倾角比位移收得慢：原视频 19.75 s 时面板仍明显后仰、偏暗
    this.el.style.transform = `translateY(${extra + (1 - e) * 40}px) rotateX(${Math.pow(1 - p, 1.5) * 50}deg) scale(${s})`;
    this.el.style.filter = `brightness(${0.3 + 0.7 * e * e})`;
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
