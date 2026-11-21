// 背景音乐播放器：真实乐器采样编排的 mp3（循环长度 LOOP 秒 + 混响尾音）。
// http(s)：WebAudio 精确排程，每 LOOP 秒起播一次，上一轮尾音自然叠入 → 无缝循环；可做音乐律动。
// file:// 或解码失败：两个 <audio> 交替接力。
export class BGM {
  constructor(url, loopSeconds) {
    this.url = url;
    this.loop = loopSeconds;
    this.volume = 0.6;
    this.playing = false;
    this.mode = null;          // 'webaudio' | 'element'
    this.levelValue = 0;
    this._wasPlayingBeforeHide = false;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._wasPlayingBeforeHide = this.playing;
        if (this.playing) this.pause(0.2);
      } else if (this._wasPlayingBeforeHide) {
        this.play();
      }
    });
  }

  async load(onProgress = () => {}) {
    const canFetch = location.protocol === 'http:' || location.protocol === 'https:';
    const AC = window.AudioContext || window.webkitAudioContext;
    if (canFetch && AC) {
      try {
        const res = await fetch(this.url);
        if (!res.ok) throw new Error('http ' + res.status);
        const total = +res.headers.get('content-length') || 0;
        let buf;
        if (res.body && total) {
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
          buf = all.buffer;
        } else {
          buf = await res.arrayBuffer();
          onProgress(1);
        }
        this.ctx = new AC();
        this.buffer = await new Promise((ok, bad) => this.ctx.decodeAudioData(buf, ok, bad));
        this.master = this.ctx.createGain();
        this.master.gain.value = 0;
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.6;
        this.master.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
        this.timeData = new Float32Array(this.analyser.fftSize);
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
        this.mode = 'webaudio';
        return;
      } catch (e) {
        console.warn('[BGM] WebAudio 路径失败，改用 <audio>：', e);
      }
    }
    // 回退
    this.els = [new Audio(this.url), new Audio(this.url)];
    for (const el of this.els) { el.preload = 'auto'; el.volume = 0; }
    this.mode = 'element';
    onProgress(1);
  }

  get ready() { return !!this.mode; }

  play() {
    if (!this.mode) return;
    this.playing = true;
    if (this.mode === 'webaudio') {
      const ctx = this.ctx;
      ctx.resume();
      if (!this.started) {
        this.started = true;
        this.nextStart = ctx.currentTime + 0.06;
        this._schedule();
        this.timer = setInterval(() => this._schedule(), 1000);
      }
      const g = this.master.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(this.volume, ctx.currentTime + 2.4);
    } else {
      if (!this.elStarted) {
        this.elStarted = true;
        this.cur = 0;
        this.els[0].currentTime = 0;
      }
      this.els.forEach((el) => { if (el.dataset.active === '1' || el === this.els[this.cur]) el.play().catch(() => {}); });
      this.els[this.cur].dataset.active = '1';
      this._fadeEls(this.volume, 2.0);
      if (!this.elTimer) this.elTimer = setInterval(() => this._elTick(), 120);
    }
    this._emit();
  }

  pause(fade = 0.9) {
    if (!this.mode) return;
    this.playing = false;
    if (this.mode === 'webaudio') {
      const ctx = this.ctx;
      const g = this.master.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(0, ctx.currentTime + fade);
      clearTimeout(this._suspendT);
      this._suspendT = setTimeout(() => { if (!this.playing) ctx.suspend(); }, fade * 1000 + 60);
    } else {
      this._fadeEls(0, fade, () => { if (!this.playing) this.els.forEach((el) => el.pause()); });
    }
    this._emit();
  }

  toggle() { this.playing ? this.pause() : this.play(); return this.playing; }

  onChange(fn) { this._cb = fn; }
  _emit() { this._cb && this._cb(this.playing); }

  _schedule() {
    const ctx = this.ctx;
    while (this.nextStart < ctx.currentTime + 6) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(this.master);
      src.start(this.nextStart);
      this.nextStart += this.loop;
    }
  }

  _elTick() {
    if (!this.playing) return;
    const a = this.els[this.cur];
    if (a.currentTime >= this.loop) {
      const nextI = 1 - this.cur;
      const b = this.els[nextI];
      b.currentTime = 0;
      b.volume = a.volume;
      b.dataset.active = '1';
      b.play().catch(() => {});
      a.dataset.active = '0';
      setTimeout(() => { if (a.dataset.active !== '1') a.pause(); }, 7500);
      this.cur = nextI;
    }
  }

  _fadeEls(to, secs, done) {
    cancelAnimationFrame(this._fadeRaf);
    const from = this.els.map((e) => e.volume);
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      this.els.forEach((e, i) => { e.volume = Math.max(0, Math.min(1, from[i] + (to - from[i]) * k)); });
      if (k < 1) this._fadeRaf = requestAnimationFrame(step); else done && done();
    };
    this._fadeRaf = requestAnimationFrame(step);
  }

  // 0..1 的音乐响度（用于光纤律动与均衡器图标）
  level() {
    if (this.mode !== 'webaudio' || !this.playing) {
      this.levelValue *= 0.92;
      return this.levelValue;
    }
    this.analyser.getFloatTimeDomainData(this.timeData);
    let s = 0;
    for (let i = 0; i < this.timeData.length; i++) s += this.timeData[i] * this.timeData[i];
    const rms = Math.sqrt(s / this.timeData.length);
    const v = Math.min(1, rms * 6.5);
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
