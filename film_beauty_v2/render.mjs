// 逐帧渲染 / 定格预览（自写，不依赖任何技能）
//   预览：node render.mjs --w 1920 --h 1080 --shots out/dir 3 8.5 12 ...
//   成片：node render.mjs --w 1920 --h 1080 --out out/land.mkv [--t0 0 --t1 63]
import { createServer } from 'http';
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { extname, join, dirname } from 'path';
import { spawn, execSync } from 'child_process';
async function pw() {
  try { return await import('playwright'); } catch {}
  for (const r of [execSync('npm root -g').toString().trim(), '/opt/node22/lib/node_modules']) { try { return await import(r + '/playwright/index.mjs'); } catch {} }
  throw new Error('playwright not found');
}
const { chromium } = await pw();
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const W = +arg('w', 1920), H = +arg('h', 1080), FPS = +arg('fps', 30);
const root = new URL('web/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const srv = createServer((q, s) => {
  const p = join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(readFileSync(p));
}).listen(0);
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
await page.goto(`http://localhost:${srv.address().port}/index.html?w=${W}&h=${H}`);
await page.waitForFunction(() => window.filmDone || window.filmError, null, { timeout: 120000 });
const err = await page.evaluate(() => window.filmError);
if (err) { console.log('INIT ERROR', err); process.exit(1); }
const shots = arg('shots', null);
if (shots) {
  mkdirSync(shots, { recursive: true });
  const ts = argv.slice(argv.indexOf('--shots') + 2).filter((x) => !x.startsWith('--') && !isNaN(+x));
  for (const T of ts) {
    await page.evaluate((T) => window.film.renderAt(+T), T);
    await page.locator('canvas').screenshot({ path: `${shots}/T${(+T).toFixed(2).padStart(6, '0')}.png` });
  }
} else {
  const out = arg('out', 'out.mkv');
  mkdirSync(dirname(out), { recursive: true });
  const T0 = +arg('t0', 0), T1 = +arg('t1', 66);
  const N = Math.round((T1 - T0) * FPS);
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '10', '-pix_fmt', 'yuv420p', '-g', String(FPS), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = 0; f < N; f++) {
    const T = T0 + f / FPS;
    const b64 = await page.evaluate((T) => { window.film.renderAt(T); return window.film.grab(); }, T);
    if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 150 === 149) console.log(`${out}: ${f + 1}/${N}  ${((Date.now() - t0) / (f + 1)).toFixed(0)} ms/frame`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('done', out, ((Date.now() - t0) / 1000).toFixed(0), 's');
}
await b.close(); srv.close();
