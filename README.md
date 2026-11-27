# Lumora Filaments · 光纤滚动叙事网页

> 本仓库还有第二件作品：**[《最后的发明》](last-invention/README.md)**，一份关于 AI 未来与智能爆炸的 17 页沉浸式演示（`last-invention/`）。

根据参考录屏（暗色背景 + 紫色光纤束的 Web3 数据平台落地页）复刻的滚动动效网页，在原版基础上增加了：

- **三套色系一键切换**：原版紫（取色自视频）/ Loyel 渐变蓝（十档官方色值）/ 极光绿（莫兰迪低饱和），WebGL 场景与界面同步渐变过渡，并记住上次的选择；
- **真实乐器背景音乐**：全部音色来自真实乐手录音（VSCO 2 CE，CC0），由脚本按乐谱编排混音，**没有任何振荡器合成音**；
- **超越原版的细节**：开场入场门（解锁浏览器自动播放限制）、光纤随音乐轻微律动、结尾“光之虹膜”尾声、手机端专门构图、低性能设备自动降画质。

| 首屏（原版紫） | X 形双曲面（Loyel 渐变蓝） |
| --- | --- |
| ![](docs/screens/01_hero_violet.jpg) | ![](docs/screens/02_x_loyel.jpg) |
| **彩虹软管（极光绿）** | **仪表盘 + 虹膜穹顶** |
| ![](docs/screens/03_tube_aurora.jpg) | ![](docs/screens/04_dashboard_violet.jpg) |

## 怎么打开

1. **最简单**：直接双击 `dist/index.html`（与 `dist/audio/bgm.mp3` 放在同一文件夹即可，断网也能看，字体会退回系统字体）。
2. **本地服务器（音乐律动效果完整）**：在项目根目录执行

   ```bash
   npm run serve
   ```

   然后浏览器打开 <http://localhost:5173>。

操作：进入页面后点 **Enter with sound**（开启声音）或 **Enter muted**（静音），然后滚动鼠标/滑动屏幕。右下角三个色点切换色系，**BGM** 按钮开关音乐。键盘快捷键：`1` `2` `3` 切换色系，`M` 开关音乐。

## 场景对照（与原视频的时间轴）

| 页面区块 | 原视频 | 光纤形态 |
| --- | --- | --- |
| 首屏 Next-Generation Data Infrastructure | 0–3 s | 左侧一点喷出的光纤扇（成簇、景深虚化、文字乱码解码） |
| 断面墙 | 3–4.5 s | 光纤缩回，末端闪烁成一堵光点墙，前景散景飘过 |
| One Platform | 4.5–7.5 s | 节点处长出分叉光束（下坠“瀑布” + 右上细丝） |
| 节点平移 | 7.5–8.5 s | 镜头左移，左侧旧光纤变成带光点的水平长线 |
| Blockchain Data Is Complex | 8.5–11 s | 一束细光从节点射出并张开；左侧为失焦的复杂光纤团 |
| Our platform delivers… | 11–13 s | 光束转成对角线、越转越陡，拉近成竖直光柱 |
| The Future of On-Chain Data | 13.5–15.8 s | 双曲面 X 形交叉线（中段亮白，两端粉/蓝） |
| （无文案） | 16–18 s | X 收拢成平行光带 → 彩虹光泽软管画出环线 → 镜头冲入 |
| 仪表盘 | 18.5–25 s | 黑场中出现蓝色小光环 → 张开成虹膜 → 仪表盘 3D 倾斜升起，数字随滚动累加 |
| 尾声（新增） | — | 虹膜瞳孔环抱结尾标题 |

## 目录结构

```
src/
  index.html            页面结构（导航、各屏文案、仪表盘、色系坞、入场门）
  styles.css            样式（字号按视频测量；手机端专门布局）
  main.js               启动：Lenis 平滑滚动、滚动→场景时间 T、入场门、色系、音乐、自适应画质
  themes.js             三套色系（WebGL 用色 + 界面 CSS 变量）
  scene/
    Scene.js            渲染器、后期（泛光 + 自定义色调映射/暗角/颗粒）、各系统调度
    timeline.js         滚动关键帧（相机、形态、亮度、泛光……约 30 个关键帧）
    fiberShader.js      光纤带状网格着色器（逐根景深、自带光晕、生长前沿亮点、数据脉冲）
    formations.js       三组光纤的形态函数：A 背景扇 / B 叙事光束 / I 虹膜穹顶
    FiberSystem.js      光纤几何与材质
    Tube.js             彩虹光泽软管（路径以屏幕比例定义）
    Particles.js        散景、尘埃、节点光珠、光环
  ui/
    scramble.js         标题乱码解码
    dashboard.js        仪表盘 3D 升起、数字累加、阶梯柱状图
    audio.js            BGM 播放器（WebAudio 精确循环 / <audio> 回退）
public/audio/bgm.mp3    背景音乐
tools/music/compose_bgm.py  BGM 编排脚本（真实乐器采样 → mp3）
dist/                   构建产物：index.html（单文件，已内联全部 JS/CSS）+ audio/
```

## 修改与构建

```bash
npm install
```

```bash
npm run build
```

调试参数：`?T=6` 直接跳到场景时间 6（X 形），`?theme=loyel` / `aurora` 指定色系，`?nogate` 跳过入场门，`?q=low` 强制低画质。

## 背景音乐说明

- 曲名 *Filaments*，D 小调，72 BPM，循环长度 106.7 秒（另含 7 秒混响尾音，用于无缝衔接）。
- 和声：Dm9 → B♭maj7(♯11) → Fmaj9 → C6/9，小提琴组以 E5/A5 长音贯穿四个和弦；竖琴八分音符固定音型、立式钢琴旋律、高潮轮加入钟琴与小提琴旋律、回落轮加入长笛。
- 声源：[VS Chamber Orchestra 2: Community Edition](https://github.com/sgossner/VSCO-2-CE)（Versilian Studios · Sam Gossner & Simon Dalzell，**CC0 1.0 公有领域**），全部为真实乐手录音：大提琴组、中提琴组、小提琴组、低音提琴、竖琴、立式钢琴、钟琴、长笛、弓擦吊镲、吊镲滚奏、铃树。
- 脚本只做采样器的标准工作：把单音录音按乐谱放到时间轴（±3 个半音内重采样移调）、加混响与母带处理。重新生成：

  ```bash
  python3 tools/music/compose_bgm.py <VSCO-2-CE 目录> <输出目录>
  ```

## 版权与说明

- 品牌名 Lumora、徽标、文案与仪表盘数据均为虚构，仅为复刻参考视频的视觉与动效；未使用原视频中的品牌与素材。
- 代码依赖：three.js（MIT）、Lenis（MIT）；字体 Instrument Sans（Google Fonts，OFL）。
