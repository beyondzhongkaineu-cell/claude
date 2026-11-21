// 标题“乱码解码”：每个字符先以随机字形（带横向动态模糊）闪烁，再自左向右逐个定格。
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz';

export class Scramble {
  constructor(el) {
    this.el = el;
    this.chars = [];
    this.raf = 0;
    this.prepare();
  }

  prepare() {
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const ch of child.textContent) {
            if (ch === ' ' || ch === '\n') { frag.appendChild(document.createTextNode(ch)); continue; }
            const s = document.createElement('span');
            s.className = 'sc-ch';
            s.textContent = ch;
            s.dataset.c = ch;
            frag.appendChild(s);
            this.chars.push(s);
          }
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1 && child.tagName !== 'BR') {
          walk(child);
        }
      }
    };
    walk(this.el);
    this.el.setAttribute('aria-label', this.el.textContent);
  }

  play({ duration = 1100, delay = 0 } = {}) {
    cancelAnimationFrame(this.raf);
    const n = this.chars.length;
    const start = performance.now() + delay;
    // 每个字符的定格时刻：随序号推进 + 少量随机
    const resolveAt = this.chars.map((_, i) => (i / Math.max(1, n - 1)) * duration * 0.82 + Math.random() * duration * 0.18);
    let lastSwap = 0;
    for (const s of this.chars) {
      s.classList.add('scr');
      s.textContent = rnd(s.dataset.c);
    }
    const tick = (now) => {
      const t = now - start;
      const swap = now - lastSwap > 55;
      if (swap) lastSwap = now;
      let done = 0;
      for (let i = 0; i < n; i++) {
        const s = this.chars[i];
        if (t >= resolveAt[i]) {
          if (s.classList.contains('scr')) { s.classList.remove('scr'); s.textContent = s.dataset.c; }
          done++;
        } else if (swap) {
          s.textContent = rnd(s.dataset.c);
        }
      }
      if (done < n) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  finish() {
    cancelAnimationFrame(this.raf);
    for (const s of this.chars) { s.classList.remove('scr'); s.textContent = s.dataset.c; }
  }
}

function rnd(c) {
  if (/[^A-Za-z]/.test(c)) return c === '-' || c === '.' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0];
  const g = GLYPHS[(Math.random() * GLYPHS.length) | 0];
  return c === c.toUpperCase() ? g.toUpperCase() : g.toLowerCase();
}
