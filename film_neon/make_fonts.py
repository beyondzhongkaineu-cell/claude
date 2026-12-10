#!/usr/bin/env python3
"""
按片中文案生成中文字体子集（Noto Serif SC 500 / 900，SIL OFL 1.1），只含用到的字，约 20 KB/个。

用法：python3 make_fonts.py <影片目录>
  - 从 <影片目录>/src/text2d.js 的 LINES 里收集 cn / sub 字段的全部汉字与标点；
  - 用 npm pack 下载 @fontsource/noto-serif-sc 到临时目录（只需联网一次，可用 --cache 复用）；
  - 输出 <影片目录>/fonts/NotoSerifSC-500-film.woff2 与 -900-film.woff2。
依赖：pip install fonttools brotli；node / npm。
"""
import os
import re
import sys
import glob
import tarfile
import subprocess
import tempfile

from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger


def collect_text(film):
    js = open(os.path.join(film, 'src', 'text2d.js'), encoding='utf-8').read()
    chunks = re.findall(r"(?:cn|sub):\s*'([^']*)'", js)
    extra = '，。？！、·—“”「」：；（）'
    return ''.join(sorted(set(''.join(chunks) + extra + ' ')))


def fetch_pkg(cache):
    os.makedirs(cache, exist_ok=True)
    tgz = glob.glob(os.path.join(cache, 'fontsource-noto-serif-sc-*.tgz'))
    if not tgz:
        subprocess.run(['npm', 'pack', '@fontsource/noto-serif-sc'], cwd=cache, check=True)
        tgz = glob.glob(os.path.join(cache, 'fontsource-noto-serif-sc-*.tgz'))
    root = os.path.join(cache, 'noto-serif-sc')
    if not os.path.isdir(root):
        with tarfile.open(tgz[0]) as t:
            t.extractall(root)
    return os.path.join(root, 'package', 'files')


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    film = sys.argv[1]
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else os.path.join(tempfile.gettempdir(), 'fontsource-cache')
    text = collect_text(film)
    base = fetch_pkg(cache)
    out = os.path.join(film, 'fonts')
    os.makedirs(out, exist_ok=True)
    tmp = tempfile.mkdtemp()
    for w in ('500', '900'):
        files = sorted(f for f in os.listdir(base) if f.endswith(f'-{w}-normal.woff2') and re.match(r'noto-serif-sc-\d+-', f))
        need, parts = set(text.strip()), []
        for f in files:
            cmap = TTFont(os.path.join(base, f)).getBestCmap()
            hit = {c for c in need if ord(c) in cmap}
            if not hit:
                continue
            need -= hit
            ft = TTFont(os.path.join(base, f))
            opts = subset.Options()
            opts.layout_features = ['*']
            opts.notdef_outline = True
            s = subset.Subsetter(opts)
            s.populate(text=''.join(hit) + ' ')
            s.subset(ft)
            ft.flavor = None
            p = os.path.join(tmp, f'{w}_{len(parts)}.ttf')
            ft.save(p)
            parts.append(p)
            if not need:
                break
        m = Merger().merge(parts)
        m.flavor = 'woff2'
        dst = os.path.join(out, f'NotoSerifSC-{w}-film.woff2')
        m.save(dst)
        print(f'{dst}: {len(text.strip())} chars, missing {sorted(need)}')


if __name__ == '__main__':
    main()
