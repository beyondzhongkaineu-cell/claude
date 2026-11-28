// 神经元版自适应配乐：四条与采样对齐的分轨（真实乐器录音编排）+ 场景音效 + 音乐时钟。
//   · WebAudio：每条分轨一个增益（随滚动场景平滑变化）→ 总线 → 限幅器 → 分析器 → 输出。
//     每 LOOP 秒起播一轮，四条分轨同一时刻起播（采样级对齐）；上一轮混响尾音自然叠入下一轮。
//   · 音乐时钟 now()：正在播放时取音频时钟（扣除输出延迟，即“此刻听到的音乐时间”）；
//     静音时用虚拟时钟继续走拍，画面照样卡在拍点上；开声时音频从虚拟时钟当前位置起播，画面不跳。
//   · stinger()/ping()：量化到拍或十六分音符播放，返回“距离该拍点的秒数”，供画面在同一时刻闪光。
//   · 低功耗设备：只解码一条完整混音（省内存），仍保留事件卡点与音效。
//   · file://（无法 fetch）：两个 <audio> 交替接力播放完整混音，音效用 <audio> 近似。

const BEAT = 0.75, E16 = 0.1875, BAR = 3;
const STEMS = ['pad', 'pulse', 'melody', 'spark'];
const SFX = ['grow', 'surge', 'dive', 'awaken'];
const PINGS = ['D6', 'F6', 'G6', 'A6', 'C7', 'D7', 'F7'];
const CHORD_PINGS = {
  'Dm9': ['D6', 'F6', 'A6', 'C7', 'D7', 'F7'],
  'Gm9': ['D6', 'F6', 'G6', 'A6', 'D7', 'F7'],
  'Bbmaj7#11': ['D6', 'F6', 'A6', 'D7', 'F7'],
  'A7sus4': ['D6', 'G6', 'A6', 'D7'],
};
const SFX_GAIN = { grow: 0.85, surge: 0.9, dive: 0.85, awaken: 0.85 };

export class AdaptiveMusic {
  constructor({ base, events, stems = true }) {
    this.base = base.replace(/\/?$/, '/');
    this.ev = events;
    this.loop = events.loop;
    this.useStems = stems;
    this.volume = 0.85;
    this.playing = false;
    this.mode = null;            // 'webaudio' | 'element'
    this.clock0 = performance.now();
    this.mix = { pad: 0.8, pulse: 0.35, melody: 0.75, spark: 0.5 };
    this.levelValue = 0;
    this.lastPing = -1e9;
    this.pingIdx = 0;
    this.sources = [];
    this._hidden = false;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._hidden = this.playing;
        if (this.playing) this.pause(0.2);
      } else if (this._hidden) {
        this._hidden = false;
        this.play();
      }
    });
  }

  get ready() { return !!this.mode; }

  async load(onProgress = () => {}) {
    const canFetch = location.protocol === 'http:' || location.protocol === 'https:';
    const AC = window.AudioContext || window.webkitAudioContext;
    if (canFetch && AC) {
      try {
        const files = (this.useStems ? STEMS.map((s) => `stem_${s}.mp3`) : ['full.mp3'])
          .concat(SFX.map((s) => `sfx_${s}.mp3`), PINGS.map((p) => `sfx_ping_${p}.mp3`));
        const weights = files.map((f) => (/^(stem|full)/.test(f) ? 10 : 1));
        const wsum = weights.reduce((a, b) => a + b, 0);
        const got = new Array(files.length).fill(0);
        const report = () => onProgress(Math.min(1, got.reduce((a, g, i) => a + g * weights[i], 0) / wsum));
        this.ctx = new AC();
        const bufs = await Promise.all(files.map(async (f, i) => {
          const ab = await fetchBytes(this.base + f, (p) => { got[i] = p * 0.9; report(); });
          const b = await new Promise((ok, bad) => this.ctx.decodeAudioData(ab, ok, bad));
          got[i] = 1; report();
          return b;
        }));
        let k = 0;
        this.stemBufs = {};
        if (this.useStems) for (const s of STEMS) this.stemBufs[s] = bufs[k++];
        else this.stemBufs.full = bufs[k++];
        this.sfxBufs = {};
        for (const s of SFX) this.sfxBufs[s] = bufs[k++];
        this.pingBufs = {};
        for (const p of PINGS) this.pingBufs[p] = bufs[k++];
        this._buildGraph();
        this.mode = 'webaudio';
        return;
      } catch (e) {
        console.warn('[music] WebAudio 路径失败，改用 <audio>：', e);
        try { this.ctx && this.ctx.close(); } catch (er) { /* ignore */ }
        this.ctx = null;
      }
    }
    this.els = [new Audio(this.base + 'full.mp3'), new Audio(this.base + 'full.mp3')];
    for (const el of this.els) { el.preload = 'auto'; el.volume = 0; }
    this.mode = 'element';
    onProgress(1);
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // 限幅：分轨相加的瞬时峰值可达 +1.5 dBFS，这里压住
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 4;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.6;
    this.master.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    this.timeData = new Float32Array(this.analyser.fftSize);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.gains = {};
    const names = this.useStems ? STEMS : ['full'];
    for (const s of names) {
      const g = ctx.createGain();
      g.gain.value = this.useStems ? this.mix[s] : 1;
      g.connect(this.master);
      this.gains[s] = g;
    }
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 1;
    this.sfxBus.connect(this.master);
  }

  _latency() {
    const c = this.ctx;
    return c ? (c.outputLatency || c.baseLatency || 0) : 0;
  }

  // 音乐时间（秒，连续增长；对 loop 取模即循环内位置）
  now() {
    if (this.playing && this.mode === 'webaudio' && this.t0 != null) return this.ctx.currentTime - this.t0 - this._latency();
    if (this.playing && this.mode === 'element' && this.elStarted) return this._elNow();
    return (performance.now() - this.clock0) / 1000;
  }

  _virtual() { return (performance.now() - this.clock0) / 1000; }

  play() {
    if (!this.mode || this.playing) return;
    this.playing = true;
    this.t0 = null;                 // 起播前 now() 继续走虚拟时钟
    if (this.mode === 'webaudio') {
      const ctx = this.ctx;
      const go = () => {
        if (!this.playing) return;
        this._stopSources();
        const lead = 0.12;
        const when = ctx.currentTime + lead;
        // 起播时刻对应的音乐时间：让 now() 在开声瞬间与虚拟时钟无缝衔接（now = 当前时刻 − t0 − 输出延迟）
        const mt = this._virtual() + lead + this._latency();
        this.t0 = when - mt;
        const L = this.loop;
        const k = Math.floor(mt / L);
        this._startIteration(this.t0 + k * L, mt - k * L, when);
        this.nextIter = this.t0 + (k + 1) * L;
        clearInterval(this.timer);
        this.timer = setInterval(() => this._schedule(), 1000);
        const g = this.master.gain;
        g.cancelScheduledValues(ctx.currentTime);
        g.setValueAtTime(g.value, ctx.currentTime);
        g.linearRampToValueAtTime(this.volume, ctx.currentTime + 1.6);
      };
      const r = ctx.resume();
      if (r && r.then) r.then(go, go); else go();
    } else {
      const L = this.loop;
      const mt = this._virtual();
      this.elLoop = Math.floor(mt / L);
      this.cur = 0;
      const a = this.els[0];
      a.currentTime = mt - this.elLoop * L;
      a.dataset.active = '1';
      a.play().catch(() => {});
      this.elStarted = true;
      this._fadeEls(this.volume * 0.85, 1.6);
      if (!this.elTimer) this.elTimer = setInterval(() => this._elTick(), 100);
    }
    this._emit();
  }

  pause(fade = 0.8) {
    if (!this.mode || !this.playing) return;
    // 交还给虚拟时钟，画面节拍连续
    const mt = this.now();
    this.clock0 = performance.now() - mt * 1000;
    this.playing = false;
    if (this.mode === 'webaudio') {
      const ctx = this.ctx;
      const g = this.master.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(0, ctx.currentTime + fade);
      clearInterval(this.timer);
      clearTimeout(this._suspendT);
      this._suspendT = setTimeout(() => { if (!this.playing) { this._stopSources(); ctx.suspend(); } }, fade * 1000 + 80);
    } else {
      this._fadeEls(0, fade, () => { if (!this.playing) this.els.forEach((el) => el.pause()); });
      this.elStarted = false;
    }
    this._emit();
  }

  toggle() { this.playing ? this.pause() : this.play(); return this.playing; }
  onChange(fn) { this._cb = fn; }
  _emit() { this._cb && this._cb(this.playing); }

  _startIteration(at, offset, notBefore) {
    const ctx = this.ctx;
    for (const [name, buf] of Object.entries(this.stemBufs)) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.gains[name]);
      const when = Math.max(at + offset, notBefore || 0);
      src.start(when, offset);
      this.sources.push({ src, end: when + buf.duration - offset });
    }
  }

  _schedule() {
    const ctx = this.ctx;
    while (this.nextIter < ctx.currentTime + 6) {
      this._startIteration(this.nextIter, 0);
      this.nextIter += this.loop;
    }
    const now = ctx.currentTime;
    this.sources = this.sources.filter((s) => s.end > now);
  }

  _stopSources() {
    for (const s of this.sources) { try { s.src.stop(); } catch (e) { /* ignore */ } }
    this.sources = [];
  }

  // 场景混音：各分轨目标音量（0..1），平滑过渡
  setMix(m) {
    for (const k of STEMS) if (m[k] != null) this.mix[k] = m[k];
    if (this.mode !== 'webaudio' || !this.useStems) return;
    const t = this.ctx.currentTime;
    this._set = this._set || {};
    for (const k of STEMS) {
      if (Math.abs((this._set[k] ?? -1) - this.mix[k]) < 0.01) continue;   // 目标没变就不重排
      this._set[k] = this.mix[k];
      this.gains[k].gain.setTargetAtTime(this.mix[k], t, 0.3);
    }
  }

  // 量化到下一个拍点（grid：'16th' | 'beat' | 'bar'）播放场景音效；返回画面应等待的秒数
  stinger(name, grid = 'beat') {
    const g = grid === 'bar' ? BAR : grid === 'beat' ? BEAT : E16;
    const mt = this.now();
    const lat = this.playing ? this._latency() : 0;
    const tq = Math.ceil((mt + lat + 0.035) / g) * g;
    const delay = tq - mt;
    if (this.playing) this._fire(name, delay - lat, SFX_GAIN[name] || 0.8);
    return delay;
  }

  // 新连接形成：在下一个空闲的十六分音符上播放一个与当前和弦协和的钟琴单音
  ping() {
    const mt = this.now();
    const lat = this.playing ? this._latency() : 0;
    const grid = Math.ceil((mt + lat + 0.03) / E16) * E16;
    const tq = Math.max(grid, this.lastPing + E16);
    if (tq - mt > 4 * E16) return grid - mt;         // 排队太多：只闪光，不再加音
    this.lastPing = tq;
    if (this.playing) {
      const set = CHORD_PINGS[this.chordAt(tq)] || PINGS;
      this.pingIdx = (this.pingIdx + 1 + Math.floor(Math.random() * 2)) % set.length;
      this._fire('ping_' + set[this.pingIdx], tq - mt - lat, 0.42 + Math.random() * 0.12);
    }
    return tq - mt;
  }

  chordAt(mt) {
    const L = this.loop, x = ((mt % L) + L) % L;
    const cs = this.ev.chords;
    let name = cs[0][1];
    for (const c of cs) { if (c[0] <= x + 1e-6) name = c[1]; else break; }
    return name;
  }

  _fire(name, delay, gain) {
    if (this.mode === 'webaudio') {
      const ctx = this.ctx;
      const buf = name.startsWith('ping_') ? this.pingBufs[name.slice(5)] : this.sfxBufs[name];
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(this.sfxBus);
      src.start(ctx.currentTime + Math.max(0.005, delay));
    } else if (this.mode === 'element') {
      const el = new Audio(this.base + `sfx_${name}.mp3`);
      el.volume = Math.min(1, gain * this.volume * 0.8);
      setTimeout(() => el.play().catch(() => {}), Math.max(0, delay * 1000));
    }
  }

  // ───── <audio> 回退
  _elNow() {
    const a = this.els[this.cur];
    return this.elLoop * this.loop + a.currentTime;
  }

  _elTick() {
    if (!this.playing) return;
    const a = this.els[this.cur];
    if (a.currentTime >= this.loop) {
      const nextI = 1 - this.cur;
      const b = this.els[nextI];
      b.currentTime = a.currentTime - this.loop;
      b.volume = a.volume;
      b.dataset.active = '1';
      b.play().catch(() => {});
      a.dataset.active = '0';
      setTimeout(() => { if (a.dataset.active !== '1') a.pause(); }, 7500);
      this.cur = nextI;
      this.elLoop++;
    }
  }

  _fadeEls(to, secs, done) {
    cancelAnimationFrame(this._fadeRaf);
    const from = this.els.map((e) => e.volume);
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      this.els.forEach((e, i) => { e.volume = Math.max(0, Math.min(1, from[i] + (to - from[i]) * k)); });
      if (k < 1) this._fadeRaf = requestAnimationFrame(step); else if (done) done();
    };
    this._fadeRaf = requestAnimationFrame(step);
  }

  // ───── 电平（画面律动、均衡器图标）
  level() {
    if (this.mode !== 'webaudio' || !this.playing) {
      this.levelValue *= 0.92;
      return this.levelValue;
    }
    this.analyser.getFloatTimeDomainData(this.timeData);
    let s = 0;
    for (let i = 0; i < this.timeData.length; i++) s += this.timeData[i] * this.timeData[i];
    const v = Math.min(1, Math.sqrt(s / this.timeData.length) * 6.5);
    this.levelValue += (v - this.levelValue) * 0.25;
    return this.levelValue;
  }

  bands(n = 4) {
    const out = new Array(n).fill(0);
    if (this.mode !== 'webaudio' || !this.playing) return out.map(() => this.levelValue * 0.6);
    this.analyser.getByteFrequencyData(this.freqData);
    const edges = [2, 8, 24, 60, 140];
    for (let b = 0; b < n; b++) {
      let s = 0, c = 0;
      for (let i = edges[b]; i < edges[b + 1]; i++) { s += this.freqData[i]; c++; }
      out[b] = c ? s / c / 255 : 0;
    }
    return out;
  }
}

async function fetchBytes(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: http ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) { const b = await res.arrayBuffer(); onProgress(1); return b; }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const all = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return all.buffer;
}

// ───── 事件表 → 每帧“最近的放电事件”
export class EventClock {
  constructor(ev) {
    this.loop = ev.loop;
    const pulse = ev.pulse.map(([t, v]) => [t, v]);
    const run = ev.run.map(([t]) => [t, 0.55]);
    this.lists = {
      pulse: [...pulse, ...run].sort((a, b) => a[0] - b[0]),
      spark: ev.spark.map(([t, v]) => [t, v]),
      bars: ev.bars.map((t) => [t, 1]),
    };
    this.lists.lmix = [...pulse.map(([t, v]) => [t, v * 0.5]), ...this.lists.spark.map(([t, v]) => [t, v * 1.1])].sort((a, b) => a[0] - b[0]);
  }

  // 返回最近 n 个已发生的事件（最新在前）：{ age, amp, id }
  recent(name, mt, n, maxAge = 4) {
    const list = this.lists[name];
    const L = this.loop;
    const out = [];
    if (!list.length || mt < 0) return out;
    let loopIdx = Math.floor(mt / L);
    let x = mt - loopIdx * L;
    let i = upperBound(list, x) - 1;
    let guard = 0;
    while (out.length < n && guard++ < n * 4 + 8) {
      if (i < 0) {
        if (loopIdx <= 0) break;
        loopIdx--; x += L; i = list.length - 1;
      }
      const age = x - list[i][0];
      if (age > maxAge) break;
      out.push({ age, amp: list[i][1], id: i + 1 + (((loopIdx % 4) + 4) % 4) * 211 });
      i--;
    }
    return out;
  }
}

function upperBound(list, x) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][0] <= x) lo = m + 1; else hi = m; }
  return lo;
}
