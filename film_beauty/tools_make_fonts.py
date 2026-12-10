# 按文案生成字体子集：python3 tools_make_fonts.py <下载的字体目录>
import re, sys, subprocess, os
src = sys.argv[1]
js = open('web/film.js', encoding='utf-8').read()
chars = set(''.join(re.findall(r"(?:cn|sub): '([^']*)'", js)))
chars |= set('0123456789.°：，“”？—·')
text = ''.join(sorted(chars))
os.makedirs('web/fonts', exist_ok=True)
for w, f in (('400', 'NotoSerifSC-Regular.otf'), ('600', 'NotoSerifSC-SemiBold.otf')):
    subprocess.run(['pyftsubset', f'{src}/{f}', f'--text={text}', f'--output-file=web/fonts/NotoSerifSC-{w}-film.otf', '--layout-features=*'], check=True)
latin = ''.join(chr(c) for c in range(32, 127)) + '°—–’“”·'
subprocess.run(['pyftsubset', f'{src}/CormorantGaramond.ttf', f'--text={latin}', '--output-file=web/fonts/Cormorant-film.ttf', '--layout-features=*'], check=True)
print(len(text), 'CJK/punct chars')
