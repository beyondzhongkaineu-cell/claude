// 定格预览：node preview.mjs <输出目录> <宽> <高> T1 T2 ...
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { createServer } from 'http';
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { extname, join } from 'path';
const [out, w, h, ...times] = process.argv.slice(2);
const root = new URL('dist/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = createServer((q, s) => {
  const p = join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
  s.end(readFileSync(p));
}).listen(0);
const port = srv.address().port;
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: +w, height: +h } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/index.html?w=${w}&h=${h}`);
await page.waitForFunction(() => window.filmDone || window.filmError, null, { timeout: 180000 });
const err = await page.evaluate(() => window.filmError);
if (err) { console.log('INIT ERROR', err); process.exit(1); }
for (const T of times) {
  const t0 = Date.now();
  await page.evaluate((T) => window.film.renderAt(+T, Math.round(+T * 30)), T);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  await page.screenshot({ path: `${out}/T${(+T).toFixed(2).padStart(6, '0')}.png` });
  console.log('T', T, Date.now() - t0, 'ms');
}
await b.close();
srv.close();
