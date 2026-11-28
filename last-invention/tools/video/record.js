// 逐帧录制：虚拟时钟推进 → 引擎渲染一帧 → CSS 动画按虚拟时间定位 → 截图
// 用法：node record.js <竖|横> <起始段> <结束段(不含)> [最多帧数]
const { chromium } = require('playwright');
const fs = require('fs');
const FPS = 30;
// 分镜：每段 = 进入某页（go）或在当前页走下一步（next），持续 dur 秒
const STORY = [
  { go: 0, dur: 7.2, skip: 1.0 },
  { go: 1, dur: 4 }, { next: 1, dur: 3 },
  { go: 2, dur: 10 },
  { go: 3, dur: 5 },
  { go: 4, dur: 5 },
  { go: 5, dur: 4 }, { next: 1, dur: 4 },
  { go: 6, dur: 5 },
  { go: 7, dur: 6.5, slider: [[0, 1.3], [2.2, 1.3], [3.4, 0.8], [5.8, 2.0]] },
  { go: 8, dur: 5 },
  { go: 9, dur: 5.5 },
  { go: 10, dur: 5.5 },
  { go: 11, dur: 5.5 },
  { go: 12, dur: 5 },
  { go: 13, dur: 3.5 }, { next: 1, dur: 4 },
  { go: 14, dur: 5.5 },
  { go: 15, dur: 5 }, { next: 1, dur: 5.5 },
  { go: 16, dur: 3 },
];
const mode = process.argv[2] || 'v';
const s0 = +(process.argv[3] || 0), s1 = +(process.argv[4] || STORY.length);
const maxFrames = +(process.argv[5] || 1e9);
const VP = mode === 'v' ? { width: 540, height: 960, dsf: 2 } : { width: 1280, height: 720, dsf: 1.5 };
const out = `frames_${mode}`;
fs.mkdirSync(out, { recursive: true });
let startFrame = 0;
const shotsOf = (sg) => Math.round(sg.dur * FPS) - Math.round((sg.skip || 0) * FPS);
for (let i = 0; i < s0; i++) startFrame += shotsOf(STORY[i]);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: VP.width, height: VP.height }, deviceScaleFactor: VP.dsf });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.clock.install({ time: new Date('2026-11-28T00:00:00Z') });
  await page.goto('http://localhost:5174/?capture=1' + (mode === 'v' ? '&b=0.7' : ''));
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready.then(() => 1));
  const step = async (seg, local, shot, frameNo) => {
    if (local === 0) {
      if (seg.go !== undefined) await page.evaluate((i) => window.__go(i), seg.go);
      if (seg.next) await page.evaluate(() => window.__next());
    }
    if (seg.slider) {
      const t = local / FPS, k = seg.slider;
      let v = k[0][1];
      for (let j = 0; j < k.length - 1; j++) if (t >= k[j][0] && t <= k[j + 1][0]) { const u = (t - k[j][0]) / (k[j + 1][0] - k[j][0]); const e = u * u * (3 - 2 * u); v = k[j][1] + (k[j + 1][1] - k[j][1]) * e; }
      if (t > k[k.length - 1][0]) v = k[k.length - 1][1];
      await page.evaluate((x) => window.__setR(Math.round(x * 20) / 20), v);
    }
    await page.clock.runFor(1000 / FPS);
    await page.evaluate((dt) => { window.__tick(dt); window.__syncAnims(); }, 1 / FPS);
    if (shot) await page.screenshot({ path: `${out}/${String(frameNo).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
  };
  // 预跑上一页（不截图），让粒子和画面状态与连续录制一致
  if (s0 > 0) {
    let p = s0 - 1; while (p > 0 && STORY[p].go === undefined) p--;
    for (let i = p; i < s0; i++) { const n = Math.round(STORY[i].dur * FPS); for (let f = 0; f < n; f++) await step(STORY[i], f, false); }
  }
  let frameNo = startFrame, done = 0; const t0 = Date.now();
  for (let i = s0; i < s1 && done < maxFrames; i++) {
    const n = Math.round(STORY[i].dur * FPS);
    for (let f = 0; f < n && done < maxFrames; f++) {
      const shoot = f >= Math.round((STORY[i].skip || 0) * FPS);
      await step(STORY[i], f, shoot, shoot ? frameNo++ : 0); if (shoot) done++;
      if (done % 60 === 0) console.log(`seg ${i} frame ${frameNo} ${((Date.now() - t0) / done).toFixed(0)} ms/frame`);
    }
  }
  console.log('done', s0, s1, 'frames', done, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  await browser.close();
})();
