// 构建：esbuild 打包 JS（含 three.js / lenis）→ 与 CSS 一起内联进单个 index.html；音频单独复制。
// 两个页面：光纤版（dist/index.html）与神经元版（dist/neuro/index.html），各自另有 Artifact 片段版 artifact.html。
import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

const PAGES = [
  {
    name: 'fiber',
    entry: 'src/main.js',
    css: ['src/styles.css'],
    html: 'src/index.html',
    out: 'dist',
    audio: [['public/audio', 'dist/audio']],
  },
  {
    name: 'neuro',
    entry: 'src/neuro/main.js',
    css: ['src/styles.css', 'src/neuro/neuro.css'],
    html: 'src/neuro/index.html',
    out: 'dist/neuro',
    audio: [['public/neuro/audio', 'dist/neuro/audio']],
    // 独立页面里放一个回到光纤版的链接；Artifact 版是单独发布的页面，去掉
    standalone: (h) => h.replace('<!--FIBER_LINK-->', '<a class="btn-dark fiber-link" href="../">Fiber edition</a>'),
    fragment: (h) => h.replace('<!--FIBER_LINK-->', ''),
  },
];

const opts = (entry) => ({
  entryPoints: [entry],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2020'],
  write: false,
  legalComments: 'none',
});

async function emit(page, result) {
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = (await Promise.all(page.css.map((f) => readFile(f, 'utf8')))).join('\n');
  const src = await readFile(page.html, 'utf8');
  let base = src.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
  base = base
    // 构建标记：桌面应用据此判断“新版本第一次打开”
    .replace('<meta name="theme-color"', () => `<meta name="lumora-build" content="${new Date().toISOString().slice(0, 16)}">\n<meta name="theme-color"`);
  const html = page.standalone ? page.standalone(base) : base;
  await mkdir(page.out, { recursive: true });
  await writeFile(`${page.out}/index.html`, html);
  // Artifact 片段版：托管方会自行包上 doctype/html/head/body，这里只保留 head 内容与 body 内容
  const fr = page.fragment ? page.fragment(base) : base;
  const head = fr.slice(fr.indexOf('<head>') + 6, fr.indexOf('</head>'))
    .replace(/<meta charset[^>]*>\s*/i, '')
    .replace(/<meta name="viewport"[^>]*>\s*/i, '');
  const body = fr.slice(fr.indexOf('<body') , fr.lastIndexOf('</body>'));
  const bodyInner = body.slice(body.indexOf('>') + 1);
  const bodyClass = (body.match(/^<body[^>]*class="([^"]*)"/) || [])[1];
  // 片段里无法给 <body> 加 class：改由脚本在启动时补上
  const fix = bodyClass ? `<script>document.documentElement.classList.add(${JSON.stringify(bodyClass)})</script>\n` : '';
  await writeFile(`${page.out}/artifact.html`, head.trim() + '\n' + fix + bodyInner.trim() + '\n');
  for (const [from, to] of page.audio) {
    await mkdir(to, { recursive: true });
    for (const f of await readdir(from)) if (f.endsWith('.mp3')) await copyFile(`${from}/${f}`, `${to}/${f}`);
  }
  console.log(`built ${page.out}/index.html  (${(html.length / 1024).toFixed(0)} KB)`);
}

for (const page of PAGES) {
  if (watch) {
    const ctx = await context({ ...opts(page.entry), plugins: [{ name: 'emit', setup(b) { b.onEnd((r) => r.errors.length || emit(page, r)); } }] });
    await ctx.watch();
  } else {
    await emit(page, await build(opts(page.entry)));
  }
}
