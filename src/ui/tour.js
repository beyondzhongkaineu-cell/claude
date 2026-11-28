// 自动巡航：按演示视频的节奏自动滚完全程（含停留），到结尾停留后回到开头循环。
// 适合把页面（或安装后的桌面应用）当作动态壁纸。滚轮、触摸或按键即停。

// [秒, 场景时间 T]：与演示视频相同的路线
const WP = [[0, 0], [3.0, 0], [6.0, 0.6], [9.0, 1.5], [11.5, 2.4], [13.0, 2.4], [16.0, 3.6], [18.0, 4.3], [19.5, 4.3],
  [23.5, 5.75], [25.0, 6.3], [26.5, 6.3], [29.5, 7.4], [30.5, 7.4], [33.0, 8.45], [38.0, 10.5], [40.0, 10.5], [43.0, 11.0], [48.0, 11.0]];
const END = WP[WP.length - 1][0];
const sstep = (x) => x * x * x * (x * (x * 6 - 15) + 10);

function tAt(s) {
  for (let i = 0; i < WP.length - 1; i++) {
    const [s0, a] = WP[i], [s1, b] = WP[i + 1];
    if (s <= s1) return a + (b - a) * sstep(Math.max(0, (s - s0) / (s1 - s0)));
  }
  return WP[WP.length - 1][1];
}

export class Tour {
  constructor({ onChange } = {}) {
    this.active = false;
    this.s = 0;
    this.onChange = onChange || (() => {});
  }

  // 从当前场景时间附近接着走（找到第一个不早于当前位置的路标）
  start(curT = 0) {
    let s = 0;
    for (const [ws, wt] of WP) { if (wt >= curT - 0.02) { s = ws; break; } }
    if (curT >= 10.99) s = 0;
    this.s = s;
    this.jumpToStart = s === 0 && curT > 0.05;
    this.active = true;
    this.onChange(true);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.onChange(false);
  }

  toggle(curT) { if (this.active) this.stop(); else this.start(curT); return this.active; }

  // 每帧调用：返回本帧应到达的场景时间 T，以及是否需要瞬移（循环回到开头）
  step(dt) {
    if (!this.active) return null;
    let jump = this.jumpToStart;
    this.jumpToStart = false;
    this.s += dt;
    if (this.s > END) { this.s = 0; jump = true; }
    return { T: tAt(this.s), jump };
  }
}
