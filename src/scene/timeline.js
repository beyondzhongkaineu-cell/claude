// 滚动时间线：T 为“场景时间”（每个页面区块顶端到达视口顶端时 T = 该区块序号）。
// 关键帧只写变化的参数，其余从上一帧继承。W/H = 视平面（z=0）半宽/半高。

export const DEFAULTS = {
  T: 0,
  // 相机
  cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, roll: 0, fov: 35,
  focus: 10, dof: 0.6, maxCoc: 30,
  // A 背景光纤扇
  aOp: 1, aTEnd: 1, aJit: 0.05, aTip: 0, aPulse: 0.06, aW: 1.45, aGain: 0.44, aHalo: 0.2,
  aFA: 1.4, aFK: 1.25, aFB: 0.0, aLen: 12, aZS: 0.55, aSway: 1, aSqY: 1, aFlat: 0,
  aCurlU: 0, aCurlD: 0, aTwist: 0,
  aPX: -5, aPY: -0.1, aPZ: 0, aRX: 0, aRY: 0, aRZ: 0,
  // B 叙事光束
  bOp: 0, bForm: 0, bTEnd: 0, bJit: 0.04, bTip: 0, bPulse: 0, bW: 1.4, bDof: 1, bGain: 0.5, bHalo: 0.18,
  bNX: -0.8, bNY: -0.12, bNZ: 0, bTX: -16, bTs: 0.34, bDown: 0.62, bK: 1, bUpK: 1,
  bBR: 1.6, bBL: 9, bBE: 1.8, bBMin: 0.0,
  bHL: 7, bHR: 3.6, bHTau: 2.83, bHZ: 0.45, bLines: 84, bXCol: 0,
  bPX: 0, bPY: 0, bPZ: 0, bRX: 0, bRY: 0, bRZ: 0,
  beadOp: 0,
  // 软管
  tubeOp: 0, tubeProg: 0, tubeStart: 0, tubeThick: 1,
  // 虹膜
  iOp: 0, iTEnd: 1, iW: 1.15, iGain: 0.34, iTh0: 0.34, iTh1: 1.32, iTwist: 0.6, iR: 1,
  iPX: 0, iPY: 0.6, iPZ: 0, iRX: 0, iRing: 0.6, iHalo: 0.5,
  // 粒子
  dustOp: 0.15, dustX: 0, bokehOp: 0,
  // 后期
  bloom: 0.5, bloomR: 0.4, bloomT: 0.5, exposure: 1.0, fade: 0, ca: 0.0,
};

export function buildStates(W, H, aspect, portrait) {
  const s = [];
  const add = (T, o) => s.push({ T, ...o });

  const heroA = {
    aOp: 1, aTEnd: 1, aTip: 0, aPulse: 0.05,
    aFA: H / Math.pow(0.42 * W, 1.4), aFK: 1.4, aFB: 0.0, aLen: 2.5 * W,
    aZS: 0.55, aSway: 1, aSqY: 1, aFlat: 0,
    aPX: -1.03 * W, aPY: -0.05 * H, aPZ: 0, aRX: 0, aRY: 0, aRZ: 0,
  };

  // ── 0 首屏：光纤从左侧一点喷涌成扇
  add(0, {
    ...heroA,
    cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0,
    focus: 10, dof: 0.6, bloom: 0.5, dustOp: 0.12, bokehOp: 0,
  });
  add(0.3, { bokehOp: 0.15 });
  // 文案开始上移，散景从前景飘过
  add(0.62, { cx: 0.35, cy: -0.05, cz: 9.3, tx: 0.2, bokehOp: 1.0, aTEnd: 0.82, dustOp: 0.3 });

  // ── 1 断面墙：光纤缩回到中线附近，末端闪烁成一堵“光点墙”
  add(1.0, {
    aTEnd: 0.27, aTip: 1.0, aPulse: 0.15, aZS: 0.75, aCurlU: 0.9, aCurlD: 0.6,
    cx: -0.7, cy: 0.1, cz: 7.0, tx: -1.0, ty: 0.05, tz: 0,
    focus: 7.0, bokehOp: 0.25, dustOp: 0.85, dustX: -0.09 * W,
  });

  // ── 2 关于平台：节点处长出分叉光束（下坠瀑布 + 右上细丝）
  add(1.25, { bOp: 1, bTEnd: 0.0, bForm: 0, bDown: 0.7, bNX: -0.17 * W, bNY: -0.05 * H, bNZ: 0.2, bTX: -1.6 * W, bTs: 0.34, beadOp: 0 });
  add(2.0, {
    bOp: 1, bTEnd: 1, bTip: 0.5, bPulse: 0.1,
    aOp: 0.85, aFlat: 0.15,
    cx: -0.3, cy: 0, cz: 9.0, tx: -0.45, ty: 0, tz: 0, focus: 9.0,
    bokehOp: 0, dustOp: 0.7,
  });
  add(2.45, { bTip: 0.2 });

  // ── 3 镜头平移：节点移到左侧 1/4，左侧旧光纤变成水平长线
  add(3.0, {
    cx: 0.22 * W, cy: 0.02, cz: 8.0, tx: 0.22 * W, ty: 0.02, tz: 0, focus: 8.0,
    aFlat: 1.0, aOp: 0.75, aTip: 0.8, aPulse: 0.35,
    beadOp: 1, bPulse: 0.25,
  });
  // 收束前：分叉缩回主干
  add(3.45, { bTEnd: 0.33, bTip: 1.0, beadOp: 1 });
  add(3.55, { bForm: 1, bBR: 0.26 * H, bBL: 1.65 * W, bBE: 1.9, bBMin: 0.0 });

  // ── 4 问题：一束细光从节点射向右侧并张开；左上方是失焦的复杂光纤团
  add(4.0, {
    bForm: 1, bTEnd: 1, bTip: 0.0, bPulse: 0.12,
    bNX: -0.36 * W, bNY: 0.0, bNZ: 0, bTX: -1.6 * W,
    bBR: 0.27 * H, bBL: 1.7 * W, bBE: 1.9,
    beadOp: 0.55,
    aOp: 0.9, aTip: 0.25, aPulse: 0.15,
    aPX: -0.23 * W, aPY: 0.58 * H, aPZ: 2.6, aRZ: -1.42, aTEnd: 0.3, aGain: 0.44, aFlat: 0.0, aZS: 1.0, dustOp: 0.35,
    aFA: 0.16 * H / Math.pow(0.42 * W, 1.4),
    focus: 8.0, dof: 1.35, bGain: 0.34, bloom: 0.22, bloomR: 0.28,
  });
  add(4.45, { bBR: 0.3 * H });

  // ── 5 方案：光束转为对角线，越来越陡
  add(5.0, {
    bNX: -1.9 * W, bNY: 0, bBL: 3.9 * W, bBR: 0.03 * H, bBE: 1.2, bBMin: 0.012, bTs: 0.12, bGain: 0.22, bHalo: 0.06,
    bRZ: 0.52, bRY: -0.22, bPX: 0, bPY: -0.1 * H,
    cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, focus: 10, dof: 0.8, bloom: 0.2,
    aOp: 0, beadOp: 0, dustOp: 0.12, aFA: H / Math.pow(0.42 * W, 1.4),
  });
  add(5.45, { bRZ: 0.95 });
  // 拉近成竖直粗光柱
  add(5.72, { bRZ: 1.57, cz: 6.4, focus: 6.4, bBMin: 0.03, bBR: 0.05 * H, bloom: 0.55 });

  // ── 6 X 形双曲面
  add(6.0, {
    bForm: 2, bHL: 1.4 * W, bHR: 1.18 * H, bHTau: 2.86, bHZ: 0.42, bLines: 84, bXCol: 1,
    bRZ: Math.PI - 0.04, bRY: 0, bPY: 0.08 * H,
    cz: 10, focus: 10, dof: 0.45, bloom: 0.14, bloomT: 0.9, bloomR: 0.22, bGain: 0.3, bW: 2.8, bHalo: 0.0,
  });
  add(6.45, { bHTau: 2.92, bRZ: Math.PI - 0.07 });
  // 收拢成近乎平行的光带并向右流走，然后淡出（环线由软管自己“画”出来）
  add(6.75, { bHTau: 0.45, bHR: 0.3 * H, bRZ: Math.PI + 0.1, bXCol: 0.8, bloom: 0.22 });
  add(6.93, { bOp: 0, bHTau: 0.2, bHR: 0.18 * H, bPX: 0.6 * W, tubeOp: 1, tubeProg: 0.0, tubeThick: 0.35 });

  // ── 7 环线：彩虹光泽软管沿路径生长
  add(7.1, { tubeProg: 0.32, tubeThick: 0.55 });
  add(7.45, { tubeProg: 1, tubeThick: 1, dof: 0.6, bloom: 0.36, bloomR: 0.32, bloomT: 0.6 });
  add(7.6, { cx: 0, cy: 0, cz: 10 });
  // 镜头冲进软管
  add(7.86, { cx: -0.62 * W, cy: 0.25 * H, cz: 2.6, tx: -0.66 * W, ty: 0.28 * H, tz: -0.2, tubeThick: 1.15, bloom: 0.7, fade: 0.0 });
  add(8.0, { cx: -0.66 * W, cy: 0.27 * H, cz: 0.9, tx: -0.68 * W, ty: 0.28 * H, tz: -1.5, fade: 1, tubeOp: 0.8 });

  // ── 8 黑场后：一枚小小的蓝色光环出现
  add(8.25, { tubeOp: 0, tubeProg: 0, fade: 1, cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, iOp: 0, iR: 0.3 });
  add(8.45, { fade: 0, iOp: 1, iR: 0.3, iPY: 0.25, iRing: 0.3, iHalo: 0.12, iTh1: 0.85, iGain: 0.6, bloom: 0.55, bloomT: 0.45, focus: 10, dof: 0.4 });
  // ── 9 虹膜张开
  add(9.0, { iR: portrait ? 0.9 * Math.min(1, W * 0.86 / 2.12) : 0.9, iPY: 0.3, iTh1: 1.22, iRing: 0.2, iHalo: 0.2, iGain: 0.42 });
  add(9.5, { iR: portrait ? 1.6 * Math.min(1, W * 0.86 / 2.12) : 1.6, iPY: 0.36, iTh1: 1.32, iRing: 0.14 });
  // ── 10 仪表盘升起，虹膜在其后成为穹顶
  if (portrait) {
    // 竖屏：虹膜按屏幕宽度取尺寸，中心落在仪表盘顶边（约 30% 高度）
    const r = Math.min(W * 0.86, H * 0.42);
    add(9.95, { iR: r * 0.9, iPY: H * 0.25, iRing: 0.12, iHalo: 0.25, iGain: 0.52 });
    add(10.45, { iR: r, iPY: H * 0.4, iRing: 0.06, iHalo: 0.25 });
    add(12.0, { iR: r * 1.04, iPY: H * 0.1, iOp: 0.7, iTh0: 0.5 });
  } else {
    add(9.95, { iR: 2.05, iPY: 0.38, iRing: 0.12, iHalo: 0.25, iGain: 0.52 });
    add(10.45, { iR: 2.12 * (H / 3.153), iPY: 0.34 * (H / 3.153), iRing: 0.06, iHalo: 0.25 });
    add(12.0, { iR: 2.2 * (H / 3.153), iPY: 0.5 * (H / 3.153), iOp: 0.75, iTh0: 0.47 });
  }

  // 前向填充
  const out = [];
  let prev = { ...DEFAULTS };
  for (const st of s.sort((a, b) => a.T - b.T)) {
    prev = { ...prev, ...st };
    out.push(prev);
  }
  return out;
}
