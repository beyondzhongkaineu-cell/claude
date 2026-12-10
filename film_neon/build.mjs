// 打包画面引擎：film/src → film/dist（film.js + index.html + 字体 + 配乐事件表）
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'fs';
const here = new URL('.', import.meta.url).pathname;
mkdirSync(here + 'dist/fonts', { recursive: true });
await build({ entryPoints: [here + 'src/main.js'], bundle: true, format: 'iife', minify: false, outfile: here + 'dist/film.js', target: 'es2022', logLevel: 'info' });
cpSync(here + 'index.html', here + 'dist/index.html');
cpSync(here + 'fonts', here + 'dist/fonts', { recursive: true });
cpSync(here + 'events.json', here + 'dist/events.json');
