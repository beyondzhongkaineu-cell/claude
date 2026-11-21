// 构建：esbuild 打包 JS（含 three.js / lenis）→ 与 CSS 一起内联进单个 index.html；音频单独复制。
import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2020'],
  write: false,
  legalComments: 'none',
};

async function emit(result) {
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = await readFile('src/styles.css', 'utf8');
  let html = await readFile('src/index.html', 'utf8');
  html = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
  await mkdir('dist/audio', { recursive: true });
  await writeFile('dist/index.html', html);
  // Artifact 片段版：托管方会自行包上 doctype/html/head/body，这里只保留 head 内容与 body 内容
  const head = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>'))
    .replace(/<meta charset[^>]*>\s*/i, '')
    .replace(/<meta name="viewport"[^>]*>\s*/i, '');
  const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'));
  await writeFile('dist/artifact.html', head.trim() + '\n' + body.trim() + '\n');
  await copyFile('public/audio/bgm.mp3', 'dist/audio/bgm.mp3');
  console.log(`built dist/index.html  (${(html.length / 1024).toFixed(0)} KB)`);
}

if (watch) {
  const ctx = await context({ ...opts, plugins: [{ name: 'emit', setup(b) { b.onEnd((r) => r.errors.length || emit(r)); } }] });
  await ctx.watch();
} else {
  await emit(await build(opts));
}
