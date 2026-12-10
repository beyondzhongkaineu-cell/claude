# 不燃之光 · GEMINI 4 NEON（粉丝自制概念宣传片）

72 秒粒子光影短片，120 BPM，配乐全部用真实乐器录音（VSCO 2 CE，CC0）编排。
**粉丝自制，非 Google 官方出品**；片中不使用 Google 标志。

立意：火焰靠燃烧自己发光；氖是惰性气体，不能燃烧，它被电流点亮，回以确定的光（光谱即指纹）。
→ “给它一个问题，它还你一束光。”

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/main.js` | 每帧编排（T 秒的纯函数，可定格、可分段并行渲染） |
| `src/director.js` | 镜头、各元素亮度、闪光与曝光 |
| `src/systems3d.js` | 3D 粒子系统：尘埃、火焰、放电管、电弧、管内原子与电子、爆发、等离子球、光晕 |
| `src/overlay2d.js` | 屏幕平面层：氖光谱、霓虹城市（天光、剪影、窗灯、招牌、光网、落下的光）、片尾灯牌 |
| `src/text2d.js` | 文案 LINES（时间、位置、样式）与周期表方块 |
| `src/post.js` · `src/glsl.js` · `src/colors.js` | RGB HDR 后期（逐通道 1−exp(−x) 映射、彩色泛光/闪光）、公共着色器、元素配色与谱线 |
| `score_neon.py` + `orchestra.py` | 配乐编排 → `music/bgm.wav`、`music/stems/`、`events.json`（卡点事件） |
| `render.mjs` · `encode.sh` · `preview.mjs` | 逐帧渲染、三版压制、定格样张 |

## 命令

```bash
npm install
python3 make_fonts.py "$PWD"          # 按文案生成中文字体子集（需 pip install fonttools brotli）
node build.mjs                         # 打包到 dist/
node preview.mjs /tmp/prev 1920 1080 9 24.05 33.5 45.5 64.5   # 定格样张（竖屏用 1080 1920）
```

配乐（采样库约 2.7 GB，用 epic-particle-film 技能的 `fetch_samples.sh` 下载）：

```bash
python3 score_neon.py <samples>/vsco <samples>/sfz music events.json
python3 analyze_audio.py music/bgm.wav --stems music/stems
```

正式渲染（每段 10 秒，可断点续渲；横竖屏各 2 个进程）与压制：

```bash
node render.mjs --w 1920 --h 1080 --fps 30 --dir <out>/land --worker 0 --workers 2 --seg 300 --t0 0 --t1 72
node render.mjs --w 1080 --h 1920 --fps 30 --dir <out>/port --worker 0 --workers 2 --seg 300 --t0 0 --t1 72
bash encode.sh <out>/land <out>/port music/bgm.wav ../video 不燃之光_Gemini4Neon 20261210 "不燃之光 GEMINI 4 NEON" 72
```

`music/*.wav`、`music/stems/`、`dist/` 与渲染中间片不进 git，可由上面的命令重新生成。
