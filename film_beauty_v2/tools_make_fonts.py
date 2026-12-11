#!/usr/bin/env python3
"""
从 web/film.js 的 TEXT…END 段取出影片用到的全部字符，生成 web/fonts/ 下的字体子集：
  - 中文：霞鹜文楷（LXGW WenKai，SIL OFL 1.1，来自 npm 包 lxgw-wenkai-webfont 1.7.0）
    该包把字体切成约 97 个 woff2 分片；这里挑出含有所需字符的分片，再用 pyftsubset 只留所需字形，合成一个 woff2
  - 英文：Fraunces（SIL OFL 1.1，可变字体，正体 + 斜体），只留基本拉丁字符
用法：python3 tools_make_fonts.py <lxgw-wenkai-webfont 包目录> <Fraunces 正体 ttf> <Fraunces 斜体 ttf>
"""
import os, re, sys, subprocess, tempfile
from fontTools.ttLib import TTFont
from fontTools.merge import Merger

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'web/film.js'), encoding='utf-8').read()
block = src[src.index('/*TEXT*/'):src.index('/*END*/')]
strings = re.findall(r"'([^']*)'", block)
chars = sorted(set(''.join(strings)) - set('|'))
cjk = [c for c in chars if ord(c) > 0x2000]
print('全部字符', len(chars), '其中非拉丁', len(cjk), ''.join(cjk))
OUT = os.path.join(HERE, 'web/fonts'); os.makedirs(OUT, exist_ok=True)

def ranges(css_text):
    """解析 @font-face 块 → [(文件, set(码位))]"""
    out = []
    for blk in re.findall(r'@font-face\s*{([^}]*)}', css_text):
        f = re.search(r"url\('\./files/([^']+)'\)", blk).group(1)
        cps = set()
        for a, b in re.findall(r'U\+([0-9a-fA-F]+)(?:-([0-9a-fA-F]+))?', re.search(r'unicode-range:([^;}]*)', blk).group(1)):
            lo = int(a, 16); hi = int(b, 16) if b else lo
            cps.update(range(lo, hi + 1))
        out.append((f, cps))
    return out

def build_cn(pkg, weight_css, out_name):
    need = {ord(c) for c in chars}
    parts = ranges(open(os.path.join(pkg, weight_css), encoding='utf-8').read())
    tmp = tempfile.mkdtemp()
    picked = []
    for f, cps in parts:
        hit = need & cps
        if not hit:
            continue
        o = os.path.join(tmp, f.replace('.woff2', '.ttf'))
        subprocess.run(['pyftsubset', os.path.join(pkg, 'files', f), '--unicodes=' + ','.join('%04X' % c for c in sorted(hit)),
                        '--output-file=' + o, '--layout-features=*', '--no-hinting'], check=True)
        picked.append(o)
    print(weight_css, '用到分片', len(picked))
    if len(picked) == 1:
        font = TTFont(picked[0])
    else:
        font = Merger().merge(picked)
    font.flavor = 'woff2'
    font.save(os.path.join(OUT, out_name))
    covered = set(TTFont(os.path.join(OUT, out_name)).getBestCmap())
    miss = [chr(c) for c in need if c not in covered]
    print(out_name, os.path.getsize(os.path.join(OUT, out_name)), '字节；缺字', miss)

def build_en(ttf, out_name):
    subprocess.run(['pyftsubset', ttf, '--unicodes=U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2026',
                    '--output-file=' + os.path.join(OUT, out_name), '--flavor=woff2', '--layout-features=*'], check=True)
    print(out_name, os.path.getsize(os.path.join(OUT, out_name)), '字节')

if __name__ == '__main__':
    pkg, fr, fi = sys.argv[1:4]
    build_cn(pkg, 'lxgwwenkai-regular.css', 'WenKai-400-film.woff2')
    build_cn(pkg, 'lxgwwenkai-bold.css', 'WenKai-700-film.woff2')
    build_en(fr, 'Fraunces-film.woff2')
    build_en(fi, 'Fraunces-Italic-film.woff2')
