// 打包：src → dist（film.js + index.html + 字体）
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'fs';
const here = new URL('.', import.meta.url).pathname;
mkdirSync(here + 'dist/fonts', { recursive: true });
await build({ entryPoints: [here + 'src/main.js'], bundle: true, format: 'iife', outfile: here + 'dist/film.js', target: 'es2022', logLevel: 'warning' });
cpSync(here + 'index.html', here + 'dist/index.html');
cpSync(here + 'fonts', here + 'dist/fonts', { recursive: true });
