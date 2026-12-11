// 逐帧离线渲染（虚拟时钟，与实时帧率无关）：分段输出近无损中间片，可断点续渲、多进程并行
// node render.mjs --w 1920 --h 1080 --fps 30 --dir <输出目录> [--worker 0 --workers 1 --seg 300 --t0 0 --t1 72]
import { createServer } from 'http';
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'fs';
import { extname, join } from 'path';
import { spawn } from 'child_process';
// 找到 Playwright：先找项目自己的 node_modules，再找全局安装
async function loadPlaywright() {
  try { return await import('playwright'); } catch {}
  const { execSync } = await import('child_process');
  for (const root of [execSync('npm root -g').toString().trim(), '/opt/node22/lib/node_modules', '/opt/node-tools/node_modules']) {
    try { return await import(root + '/playwright/index.mjs'); } catch {}
  }
  throw new Error('找不到 playwright：请先 npm i -D playwright 并 npx playwright install chromium');
}
const { chromium } = await loadPlaywright();
// 云端无 GPU 时用 SwiftShader 软件渲染；本机有显卡可加 --gpu 跳过
const LAUNCH = process.argv.includes('--gpu') ? {} : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };


const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const W = +arg('w', 1920), H = +arg('h', 1080), FPS = +arg('fps', 30);
const DIR = arg('dir', 'out');
const WORKER = +arg('worker', 0), WORKERS = +arg('workers', 1), SEG = +arg('seg', 300);
const T0 = +arg('t0', 0), T1 = +arg('t1', 72);
const N = Math.round((T1 - T0) * FPS);
mkdirSync(DIR, { recursive: true });
mkdirSync(join(DIR, 'snap'), { recursive: true });

const root = new URL('dist/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = createServer((q, s) => {
  const p = join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
  s.end(readFileSync(p));
}).listen(0);
const port = srv.address().port;

const browser = await chromium.launch(LAUNCH);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/index.html?w=${W}&h=${H}`);
await page.waitForFunction(() => window.filmDone || window.filmError, null, { timeout: 300000 });
const err = await page.evaluate(() => window.filmError);
if (err) { console.log('INIT ERROR', err); process.exit(1); }

const nseg = Math.ceil(N / SEG);
for (let s = WORKER; s < nseg; s += WORKERS) {
  const name = join(DIR, `seg_${String(s).padStart(3, '0')}.mkv`);
  if (existsSync(name + '.done')) { console.log('skip', name); continue; }
  const f0 = s * SEG, f1 = Math.min(N, f0 + SEG);
  const tmp = name + '.part.mkv';
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`,
    '-r', String(FPS), '-i', '-',
    '-map', '0', '-vf', 'vflip', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '7', '-pix_fmt', 'yuv420p', '-g', String(FPS), tmp,
    '-map', '0', '-vf', `vflip,select='not(mod(n\\,${FPS}))',scale=${Math.round(W / 2)}:-2`, '-fps_mode', 'vfr', '-q:v', '3',
    join(DIR, 'snap', `s${String(s).padStart(3, '0')}_%03d.jpg`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = f0; f < f1; f++) {
    const T = T0 + f / FPS;
    const b64 = await page.evaluate(([T, f]) => { window.film.renderAt(T, f); return window.film.grab(); }, [T, f]);
    const buf = Buffer.from(b64, 'base64');
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if ((f - f0) % 60 === 59) {
      const el = (Date.now() - t0) / 1000;
      console.log(`[w${WORKER}] seg ${s} frame ${f + 1}/${N}  ${(el / (f - f0 + 1)).toFixed(2)} s/frame`);
    }
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  renameSync(tmp, name);
  writeFileSync(name + '.done', String(Date.now()));
  console.log(`[w${WORKER}] done seg ${s} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await browser.close();
srv.close();
console.log(`[w${WORKER}] all done`);
