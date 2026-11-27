// 构建：esbuild 打包 JS（含 three.js）→ 与 CSS 一起内联进单个 index.html；另出一份托管用的片段版 artifact.html。
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const result = await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true, format: 'iife', minify: true, target: ['es2020'], write: false, legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = await readFile(join(root, 'src/styles.css'), 'utf8');
let html = await readFile(join(root, 'src/index.html'), 'utf8');
html = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
await mkdir(join(root, 'dist'), { recursive: true });
await writeFile(join(root, 'dist/index.html'), html);
// 托管方会自己包上 doctype/html/head/body：这里只保留 head 与 body 的内容
const head = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>'))
  .replace(/<meta charset[^>]*>\s*/i, '')
  .replace(/<meta name="viewport"[^>]*>\s*/i, '');
const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'));
await writeFile(join(root, 'dist/artifact.html'), head.trim() + '\n' + body.trim() + '\n');
console.log(`built last-invention/dist/index.html (${(html.length / 1024).toFixed(0)} KB)`);
