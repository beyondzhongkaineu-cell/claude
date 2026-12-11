# 《双星 BINARY STARS》—— 关于“什么是爱”的 72 秒粒子光影短片

> 2026-12-11 · 云端 Claude Code · 用 epic-particle-film 技能制作（以《蓝焰》的引擎为底，新写了星、引力线、双螺旋三个粒子系统）

## 一句话
**爱，是看见，然后选择留下。** 两粒光在亿万微尘里看见彼此、靠近、碰撞、被冲散；距离把引力拉得很细，却永远不会归零。它们再次奔向彼此，不是谁围着谁转，而是绕着共同的中心一起上升；最后落到山脊上一对对牵着手的人手里，再传给更多的人。

## 文案与分镜（T = 配乐秒数，120 BPM，1 小节 = 2 秒）
| T | 中文 | English | 画面 |
| --- | --- | --- | --- |
| 1.2–7.0 | 你问我，什么是爱？ | YOU ASKED ME: WHAT IS LOVE? | 光束里的微尘聚成字；心跳时，两处未来的星位置闪一下微光 |
| 8.6–11.7 | 亿万微尘里，你看见了一个人 | AMONG A BILLION SPECKS, YOU SAW ONE | 8 s 左边的星亮起，10 s 右边的星亮起 |
| 12–15.75 | 心动 · 靠近 · 碰撞 | A HEARTBEAT · CLOSER · COLLISION | 三记重击：引力线出现，两颗星一击一跳地靠近，14 s 相撞 |
| 16.6–20.6 | 靠得越近，越会刺痛彼此 | THE CLOSER WE GET, THE MORE WE HURT | 风暴：灰烬遮光，两颗星在风里乱转、擦出火星 |
| 24.35–27.1 | 会走散 | WE DRIFT APART | 24 s 冲击波把它们冲开，字向两边散开 |
| 27.3–29.75 | 引力随距离减弱 | GRAVITY WEAKENS WITH DISTANCE | 镜头拉远，两颗星越来越暗，中间的引力线被拉成一丝；心跳沿线传给对方 |
| 30.1–31.65 | 却永远不会归零 | YET IT NEVER REACHES ZERO | 全片唯一的静默；两颗心第一次同时跳动 |
| 32–35.3 | 奔向你 | RUN TO YOU | 31–32 s 沿引力线加速奔向彼此，32 s 相遇爆发 |
| 36–39.75 | 爱，不是谁围着谁转 | LOVE IS NOT ONE CIRCLING THE OTHER | 两颗星绕行上升，身后的轨迹拧成双螺旋；每记鼓点一道光波沿螺旋上行、点亮横桥 |
| 40–43.75 | 是两颗星，绕着共同的中心 | IT IS TWO STARS AROUND A SHARED CENTER | 40 s 中心轴亮起 |
| 44–47.6 | 看过彼此的暗，仍为彼此亮着 | HAVING SEEN EACH OTHER'S DARK, STILL SHINING FOR EACH OTHER | 镜头加速“起飞”，顶端炸开 |
| 48.6–51.8 | 爱不会因为给出而变少 | LOVE DOES NOT SHRINK WHEN GIVEN | 两粒光落进山脊上一对恋人举起、相牵的手里 |
| 52.2–55.8 | 它只会让更多的光相遇 | IT ONLY LETS MORE LIGHTS MEET | 光沿山脊传给其他几对（父母与孩子、朋友……），每对点亮卡一记大鼓 |
| 56.2–59.75 | 直到长夜，不再孤单 | UNTIL NO NIGHT IS LONELY | 光升上夜空，星网按钟琴音逐层点亮 |
| 60 / 61 / 62 / 63 | 看见 / 靠近 / 牵挂 / 留下 | SEE / REACH / YEARN / STAY | 四记重击 |
| 64–71.4 | 爱，是看见，然后选择留下 | LOVE IS TO SEE — AND TO CHOOSE TO STAY | 再次爆发，光点飞成字；镜头微微上摇 |
| 66.3–71.4 | 双星 · BINARY STARS · 关于“什么是爱”，我的回答 | | 署名 |

两句科学表述都是教科书事实：万有引力与距离的平方成反比，随距离减弱，但在任何有限距离上都不为零；双星系统里，两颗星都绕着二者的共同质心运行。

## 配乐
A 小调 → A 大调，120 BPM，72 秒；全部是 VSCO 2 CE（CC0）真实乐器录音（钢琴、竖琴、长笛、弦乐组、圆号、小号、长号、大号、定音鼓、民族大鼓、军鼓、镲、锣、钟琴）。
- 两颗心跳：开头左右声道各跳各的、互相错开；分离段右边那颗越来越弱；30 s 静默里两颗心第一次同时跳动 → 爆发。
- 主题以六度跳进为核心：开头钢琴 E→C（小六度，渴望），终章钢琴 E→C#（大六度，圆满）。
- 整体 −13.0 LUFS，真峰值 −1.0 dBFS。

## 文件
| 路径 | 作用 |
| --- | --- |
| `music/score_binary.py` | 配乐编排脚本（输出 bgm.wav、分轨、`events.json`） |
| `events.json` | 配乐导出的卡点事件 + 每帧响度（画面全部按它卡点） |
| `src/director.js` | 导演：两颗星的轨道、镜头、光束、双螺旋高度与转角、闪光 |
| `src/main.js` | 每帧组装与渲染顺序 |
| `src/systems3d.js` | 粒子系统；本片新增 `Star`（星的光冕与火星）、`Thread`（引力线）、`Helix`（双螺旋 + 横桥 + 中心轴） |
| `src/sky2d.js` | 星空、山脊与成对牵手的人影、链式点亮、星网 |
| `src/text2d.js` | 文案表 `LINES`（本片新增 `apart` 退场：字向两边散开） |
| `fonts/` | 按文案生成的 Noto Serif SC 子集 + Cinzel |

## 命令
```bash
npm install
```
```bash
PYTHONPATH=<技能 scripts 目录> python3 music/score_binary.py <VSCO-2-CE 目录> <SFZ 目录> <输出目录> events.json
```
```bash
node build.mjs
```
```bash
node preview.mjs <输出目录> 1920 1080 12.6 19 28.5 37 41.2 54 69.5
```
```bash
for w in 0 1; do nohup node render.mjs --w 1920 --h 1080 --fps 30 --t1 72 --dir out/land --seg 300 --worker $w --workers 2 > out/land_w$w.log 2>&1 & done
```
```bash
bash encode.sh out/land out/port <bgm.wav> ../video 双星_BinaryStars 20261211 "双星 BINARY STARS" 72
```
