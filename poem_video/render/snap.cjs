// 定格若干时刻并截图：node snap.js <outDir> <t1> <t2> ...
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [outDir, ...ts] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 2000)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  const port = process.env.PORT || 8123;
  await page.goto(`http://127.0.0.1:${port}/render/index.html${process.env.QS || ''}`);
  await page.waitForFunction(() => window.READY === true, null, { timeout: 120000 });
  for (const t of ts) {
    const t0 = Date.now();
    await page.evaluate((tt) => window.renderFrame(tt), Number(t));
    const t1 = Date.now();
    await page.locator('#post').screenshot({ path: path.join(outDir, `f_${String(t).padStart(5, '0')}.png`) });
    console.log(`t=${t} render ${t1 - t0} ms, shot ${Date.now() - t1} ms`);
  }
  await browser.close();
})();
