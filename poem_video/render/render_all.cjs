// 逐帧渲染一段并直接送进 ffmpeg（无损中间文件）：node render_all.cjs <startFrame> <endFrame> <out.mkv>
const { chromium } = require('playwright');
const { spawn } = require('child_process');
(async () => {
  const [a, b, out] = process.argv.slice(2);
  const start = Number(a), end = Number(b);
  const fps = 30;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv444p', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${process.env.PORT || 8123}/render/index.html${process.env.QS || ''}`);
  await page.waitForFunction(() => window.READY === true, null, { timeout: 120000 });
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now();
  for (let f = start; f < end; f++) {
    await page.evaluate((tt) => window.renderFrame(tt), f / fps);
    const r = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: 1080, height: 1920, scale: 1 } });
    const buf = Buffer.from(r.data, 'base64');
    if (!ff.stdin.write(buf)) await new Promise((res) => ff.stdin.once('drain', res));
    if ((f - start) % 60 === 0) console.log(`[${out}] frame ${f}/${end}  ${((Date.now() - t0) / 1000 / Math.max(1, f - start + 1)).toFixed(2)} s/frame`);
  }
  ff.stdin.end();
  await new Promise((res) => ff.on('close', res));
  await browser.close();
  console.log(`[${out}] done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
})();
