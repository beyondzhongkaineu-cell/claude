// 配乐事件表（由 tools/music/compose_blueflame_bgm.py 导出）→ 画面卡点
export class Music {
  constructor(data) {
    this.events = data.events;
    this.env = data.env;
    this.envLo = data.env_lo;
    this.fps = data.fps;
    this.byKind = {};
    for (const e of this.events) (this.byKind[e.kind] ||= []).push(e);
  }
  list(kind) {
    return this.byKind[kind] || [];
  }
  // 冲击包络：事件发生瞬间（带 12 ms 起音）跳起，按 tau 秒指数衰减
  pulse(kinds, T, tau = 0.2, filter = null) {
    let s = 0;
    for (const k of Array.isArray(kinds) ? kinds : [kinds]) {
      for (const e of this.list(k)) {
        const dt = T - e.t;
        if (dt < 0) break;
        if (dt > tau * 7) continue;
        if (filter && !filter(e)) continue;
        s += e.v * (1 - Math.exp(-dt / 0.012)) * Math.exp(-dt / tau);
      }
    }
    return s;
  }
  // 最近一次（不晚于 T）的事件
  last(kind, T) {
    let r = null;
    for (const e of this.list(kind)) {
      if (e.t <= T) r = e;
      else break;
    }
    return r;
  }
  // 最近 n 个事件（用于沿光柱向上传播的波纹）
  recent(kinds, T, n, maxAge = 3) {
    const out = [];
    for (const k of Array.isArray(kinds) ? kinds : [kinds]) {
      for (const e of this.list(k)) if (e.t <= T && T - e.t < maxAge) out.push(e);
    }
    out.sort((a, b) => b.t - a.t);
    return out.slice(0, n);
  }
  level(T, lo = false) {
    const a = lo ? this.envLo : this.env;
    const x = T * this.fps;
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= a.length) return 0;
    return a[i] + (a[i + 1] - a[i]) * (x - i);
  }
}
