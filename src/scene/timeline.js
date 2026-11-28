// 滚动时间线：T 为“场景时间”（每个页面区块顶端到达视口顶端时 T = 该区块序号）。
// 关键帧只写变化的参数，其余从上一帧继承。W/H = 视平面（z=0）半宽/半高。

export const DEFAULTS = {
  T: 0,
  // 相机
  cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, roll: 0, fov: 35,
  focus: 10, dof: 0.6, maxCoc: 30,
  // A 背景光纤扇
  aOp: 1, aTEnd: 1, aJit: 0.05, aTip: 0, aPulse: 0.06, aW: 2.1, aGain: 0.62, aHalo: 0.28,
  aFA: 1.4, aFK: 1.25, aFB: 0.0, aLen: 12, aZS: 0.55, aSway: 1, aSqY: 1, aFlat: 0,
  aCurlU: 0, aCurlD: 0, aTwist: 0, aPlug: 0,
  aPX: -5, aPY: -0.1, aPZ: 0, aRX: 0, aRY: 0, aRZ: 0,
  // L 激光粒子墙
  lOp: 0, lX: 0, lY: 0, lZ: 0, lRY: 0, lHalf: 4, lThick: 0.22, lLen: 8.6, lZJ: 0.7,
  lTip: 1, lTipSize: 4.2, lBead: 0.6, lBeadSpd: 0.07, lBeadSize: 5, lGain: 0.9, lW: 1.3, lHalo: 0.18, lDof: 1,
  // G 光纤扇残影
  gOp: 0, gPX: 0, gPY: 0, gPZ: 0, gRZ: 0, gGain: 0.3, gNX: 0, gNY: 0, gNZ: 0, gK: 1,
  // B 叙事光束
  bOp: 0, bForm: 0, bTEnd: 0, bJit: 0.04, bTip: 0, bPulse: 0, bW: 1.3, bDof: 1, bGain: 0.3, bHalo: 0.14,
  bNX: -0.8, bNY: -0.12, bNZ: 0, bTX: -16, bTs: 0.34, bDown: 0.7, bK: 1, bUpK: 1,
  bBR: 1.6, bBL: 9, bBE: 1.8, bBMin: 0.0,
  bHL: 7, bHR: 3.6, bHTau: 2.83, bHZ: 0.45, bLines: 84, bXCol: 0,
  bPX: 0, bPY: 0, bPZ: 0, bRX: 0, bRY: 0, bRZ: 0,
  beadOp: 0,
  // 软管
  tubeOp: 0, tubeMorph: 1, tubeStart: 0, tubeThick: 1, tubeHide: 0,
  // 虹膜
  iOp: 0, iTEnd: 1, iW: 1.15, iGain: 0.5, iTh0: 0.34, iTh1: 1.32, iTwist: 0.6, iR: 1,
  iPX: 0, iPY: 0.6, iPZ: 0, iRX: 0, iRing: 0.3, iHalo: 0.1, iGhost: 0, iGhostR: 2.3, iTip: 0.9, iRimB: 0,
  // 粒子
  dustOp: 0.12, dustX: 0, bokehOp: 0,
  // 后期
  bloom: 0.45, bloomR: 0.35, bloomT: 0.55, exposure: 1.0, fade: 0, ca: 0.0,
};

export function buildStates(W, H, aspect, portrait) {
  const s = [];
  const add = (T, o) => s.push({ T, ...o });
  const k = H / 3.153; // 以 16:10 桌面为基准的纵向比例

  // 激光墙的世界坐标：首屏时位于画面约 53% 处，光纤在此被截断
  const LX = 0.06 * W;
  const aPX = -1.03 * W, aLen = 2.5 * W;
  const tCut = (LX - aPX) / aLen;
  // 分叉光束的节点：紧贴激光墙右侧
  const NX = LX + 0.05 * W, NY = -0.05 * H, NZ = 0.2;

  const heroA = {
    aOp: 1, aTEnd: 1, aTip: 0, aPulse: 0.05, aPlug: 0,
    aFA: H / Math.pow(0.42 * W, 1.4), aFK: 1.4, aFB: 0.0, aLen,
    aZS: 0.9, aSway: 1, aSqY: 1.0, aFlat: 0,
    aPX, aPY: -0.05 * H, aPZ: 0, aRX: 0, aRY: 0, aRZ: 0,
  };

  // ── 0 首屏：光纤从左侧一点喷涌成扇
  add(0, {
    ...heroA,
    cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0,
    focus: 10, dof: 0.6, bloom: 0.3, bloomT: 0.65, dustOp: 0.08, bokehOp: 0,
    lOp: 0, lX: LX, lY: 0, lZ: 0, lRY: 0, lHalf: 1.35 * H, lBead: 0.0, lTip: 0.6,
  });
  // 激光墙在文案后方浮现：一列光点 + 光珠朝观众飞出，近处成为大散景
  add(0.15, { bokehOp: 0.35 });
  add(0.22, { lOp: 0.85, lBead: 0.9, lTip: 0.8, dustOp: 0.2, dustX: LX });
  add(0.35, { bokehOp: 1.0 });
  add(0.4, { lOp: 1, lBead: 1.0, cx: 0.08, cz: 9.7, tx: 0.06 });
  // 文案刚开始上移，光纤就在墙面处被截断，末端插进墙里发光
  add(0.5, { aTEnd: tCut + 0.16, aPlug: 0.5, aTip: 0.6 });
  add(0.58, { aTEnd: tCut, aPlug: 1, aTip: 1.0, aPulse: 0.12, cx: 0.2, cz: 9.2, tx: 0.12, focus: 9.2, bokehOp: 0.7 });
  add(0.8, { bokehOp: 0 });

  // ── 1 激光粒子墙：镜头拉近，光纤占满左半屏，墙面在约 45% 处
  add(1.0, {
    aTEnd: tCut, aTip: 1.0, aPulse: 0.15, aZS: 0.6, aCurlU: 2.6, aCurlD: 2.0, aPlug: 1, aGain: 0.66, dof: 0.42,
    cx: 0.13 * W, cy: 0.1, cz: 6.4, tx: 0.08 * W, ty: 0.05, tz: 0,
    focus: 6.4, dustOp: 0.55, dustX: LX,
    lOp: 1, lBead: 0.7, lTip: 1.0, lGain: 0.6,
  });
  add(1.55, { cx: 0.14 * W, cz: 7.0, focus: 7.0, lBead: 0.6 });

  // ── 2 关于平台：文案原地乱码出现，节点处长出分叉光束（下坠瀑布 + 右上细丝）
  add(1.95, { bOp: 1, bTEnd: 0.0, bForm: 0, bDown: 0.7, bNX: NX, bNY: NY, bNZ: NZ, bTX: LX - 0.25 * W, bTs: 0.3, beadOp: 0, bGain: 0.4, bTip: 0.8 });
  add(2.35, {
    bOp: 1, bTEnd: 1, bTip: 0.4, bPulse: 0.1,
    aOp: 0.8,
    cx: 0.25 * W, cy: 0, cz: 8.2, tx: 0.25 * W, ty: 0, tz: 0, focus: 8.2,
    dustOp: 0.45, lBead: 0.45, lOp: 0.9,
  });
  add(2.5, { bTip: 0.2 });
  add(2.8, { bDown: 0.52, bK: 0.75 });

  // ── 3 镜头平移：节点移到左侧约 1/4；激光墙转为侧视——左侧一排排带光珠的水平激光
  add(3.0, {
    cx: NX + 0.5 * W, cy: 0.02, cz: 8.0, tx: NX + 0.5 * W, ty: 0.02, tz: 0, focus: 8.0,
    aOp: 0, aTip: 0.8, aPulse: 0.35,
    lRY: -Math.PI / 2, lX: NX - 0.12 * W, lY: 0, lZ: 0, lHalf: 1.3 * H, lOp: 0.85, lBead: 0.75, lBeadSpd: 0.07, lTip: 0.9, lDof: 0.7,
    beadOp: 1, bPulse: 0.25, dustOp: 0.3,
  });
  // 旧扇“定格”为残影 G，主光束缩回主干，准备射出新光束
  add(3.3, { gOp: 0, gGain: 0.4, gK: 0.75, gNX: NX, gNY: NY, gNZ: NZ, gPX: 0, gPY: 0, gPZ: 0, bTEnd: 1 });
  add(3.31, { gOp: 1, bTEnd: 0.32, bTip: 1.0, beadOp: 1 });
  add(3.5, { bForm: 1, bBR: 0.05 * H, bBL: 0.5 * W, bBE: 1.9, bBMin: 0.0, bTEnd: 0.33 });
  add(3.62, { cx: 0.6 * W, cy: -0.24 * H, cz: 8.0, tx: 0.6 * W, ty: -0.24 * H, gPY: 0.22 * H, gPX: -0.08 * W, gPZ: 1.0, gK: 0.66, gGain: 0.55, dof: 0.9 });
  add(3.9, { bTEnd: 0.62, bTs: 0.08, bTX: 0.0 });

  // ── 4 问题：镜头下移，旧扇漂到左上并失焦；一束细光从新节点射出、向右张开
  add(4.0, {
    cx: 0.62 * W, cy: -0.3 * H, cz: 8.0, tx: 0.62 * W, ty: -0.3 * H, tz: 0,
    bForm: 1, bTEnd: 0.9, bTip: 0.0, bPulse: 0.12,
    bNX: 0.09 * W, bNY: -0.3 * H, bNZ: 0, bTX: 0.0, bTs: 0.06,
    bBR: 0.27 * H, bBL: 1.7 * W, bBE: 1.9,
    beadOp: 0.55,
    gOp: 1, gPX: -0.2 * W, gPY: 0.26 * H, gPZ: 1.8, gRZ: 0.1, gGain: 0.6, gK: 0.6,
    lX: 0.02 * W, lY: -0.3 * H, lHalf: 1.2 * H, lOp: 0.55, lBead: 0.5, lTip: 0.5,
    focus: 8.0, dof: 1.2, bGain: 0.3, bloom: 0.24, bloomR: 0.28, dustOp: 0.2,
  });
  add(4.15, { bTEnd: 1 });
  add(4.45, { bBR: 0.3 * H });

  // ── 5 方案：光束转为对角线，越来越陡
  add(5.0, {
    bNX: -1.9 * W, bNY: 0, bBL: 3.9 * W, bBR: 0.03 * H, bBE: 1.2, bBMin: 0.01, bTs: 0.12, bTX: -2.6 * W, bGain: 0.2, bHalo: 0.05,
    bRZ: 0.52, bRY: -0.22, bPX: 0, bPY: -0.1 * H,
    cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, focus: 10, dof: 0.8, bloom: 0.2,
    aOp: 0, beadOp: 0, dustOp: 0.08, gOp: 0, gPX: -1.1 * W, lOp: 0, lBead: 0,
  });
  add(5.45, { bRZ: 0.83 });
  // 拉近成竖直粗光柱
  add(5.72, { bRZ: 1.57, cz: 6.4, focus: 6.4, bBMin: 0.03, bBR: 0.05 * H, bloom: 0.5 });

  // ── 6 X 形双曲面
  add(6.0, {
    bForm: 2, bHL: 1.4 * W, bHR: 1.18 * H, bHTau: 2.86, bHZ: 0.42, bLines: 80, bXCol: 1,
    bRZ: Math.PI - 0.04, bRY: 0, bPY: 0.06 * H,
    cz: 10, focus: 10, dof: 0.45, bloom: 0.14, bloomT: 0.9, bloomR: 0.22, bGain: 0.34, bW: 3.4, bHalo: 0.0,
  });
  add(6.45, { bHTau: 2.92, bRZ: Math.PI - 0.07, bPX: 0, bPY: 0.06 * H });
  // X 向右上平移并逆时针微转（视频 15.7–15.8 s）
  add(6.62, { bHTau: 2.9, bRZ: Math.PI + 0.06, bPX: 0.1 * W, bPY: 0.1 * H });
  add(6.7, { bHTau: 2.55, bHR: 1.1 * H, bRZ: Math.PI + 0.15, bPX: 0.07 * W, bPY: 0.02 * H });
  // 迅速收拢成一条倾斜光带（15.93 s），再收成一根细线（16.05 s）
  add(6.8, { bHTau: 0.4, bHR: 0.16 * H, bRZ: Math.PI + 0.235, bPX: 0, bPY: 0.08 * H, bXCol: 0.9, bloom: 0.2 });
  add(6.9, { bHTau: 0.0, bHR: 0.012 * H, bRZ: Math.PI + 0.21, bPY: 0.0, bOp: 0.9, bW: 1.8, tubeOp: 0, tubeMorph: 0, tubeThick: 0.3 });

  // ── 7 环线：整条软管一次出现，左侧小鼓包长成大环（16.05 → 17.0 s）
  add(6.97, { bOp: 0.4, tubeOp: 0.45, tubeThick: 0.34, tubeMorph: 0.0 });
  add(7.05, { bOp: 0, tubeOp: 1, tubeThick: 0.55, tubeMorph: 0.12, dof: 0.6, bloom: 0.36, bloomR: 0.32, bloomT: 0.6 });
  add(7.15, { tubeThick: 0.72, tubeMorph: 0.38 });
  add(7.27, { tubeThick: 0.88, tubeMorph: 0.72 });
  add(7.4, { tubeThick: 1, tubeMorph: 1, cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, focus: 10 });
  // 镜头推近大环（17.4 s），再推向斜线与 V 形弯（17.8 s）
  add(7.62, { cx: -0.03 * W, cy: 0.03 * H, cz: 7.4, tx: -0.03 * W, ty: 0.03 * H, tz: 0, focus: 7.2, tubeThick: 1.1, tubeHide: 0 });
  add(7.85, { cx: -0.03 * W, cy: 0.13 * H, cz: 6.2, tx: -0.03 * W, ty: 0.12 * H, tz: 0, focus: 5.8, bloom: 0.42, tubeThick: 1.7, tubeHide: 1 });
  // 冲入 V 形弯，黑场
  add(8.0, { cx: 0.15 * W, cy: -0.3 * H, cz: 1.6, tx: 0.19 * W, ty: -0.4 * H, tz: -0.4, fade: 1, tubeOp: 0.8, focus: 1.6 });

  // ── 8 黑场后：一枚很小、倾斜约 60° 的蓝色光环
  add(8.25, { tubeOp: 0, tubeHide: 0, fade: 1, cx: 0, cy: 0, cz: 10, tx: 0, ty: 0, tz: 0, iOp: 0, iR: 0.18, iTh0: 0.62, iRX: 1.05, focus: 10 });
  add(8.4, { fade: 0, iOp: 1, iR: 0.13, iTh0: 0.62, iTh1: 0.92, iRX: 1.05, iPY: 0.17 * k, iRing: 0.0, iHalo: 0.0, iGain: 0.55, iTip: 0.12, iGhost: 0, bloom: 0.18, bloomT: 0.7, dof: 0.3, iW: 1.5 });
  // ── 9 光环长成“火冠”，周围浮现玻璃球轮廓，逐渐转为正面（18.75 → 19.9 s）
  const irisScale = portrait ? Math.min(1, (W * 0.86) / 2.12) : 1;
  add(8.75, { iR: 0.25 * irisScale, iTh0: 0.55, iTh1: 1.0, iRX: 1.02, iGhost: 0.04, iGhostR: 2.0, iGain: 0.6, iTip: 0.4 });
  add(8.95, { iR: 0.55 * irisScale, iTh0: 0.45, iTh1: 1.15, iRX: 1.0, iPY: 0.25 * k, iGhost: 0.14, iGhostR: 1.95, bloom: 0.3, bloomT: 0.55, iGain: 0.6 });
  add(9.1, { iR: 0.8 * irisScale, iTh0: 0.38, iTh1: 1.25, iRX: 0.92, iPY: 0.25 * k, iRing: 0.0, iGhost: 0.12, iGhostR: 1.9 });
  add(9.3, { iR: 1.12 * irisScale, iTh1: 1.3, iRX: 0.62, iPY: 0.25 * k, iGhost: 0.06, iGain: 0.52 });
  add(9.42, { iGhost: 0 });
  add(9.5, { iR: 1.6 * irisScale, iTh0: 0.34, iTh1: 1.32, iRX: 0.35, iPY: 0.3 * k, iRing: 0.0, iGhost: 0, iGain: 0.58, bloom: 0.36, iW: 1.6, iTip: 0.9, iRimB: 0 });
  // ── 10 仪表盘升起，虹膜在其后成为穹顶（中心藏在面板后，顶端约在 11% 高度）
  if (portrait) {
    // 竖屏：虹膜按屏幕宽度取尺寸，中心落在仪表盘顶边以下
    const r = Math.min(W * 0.86, H * 0.42);
    add(9.8, { iR: r * 0.9, iPY: H * 0.28, iGhost: 0, iRing: 0.05, iHalo: 0.18, iGain: 0.66 });
    add(10.45, { iR: r, iPY: H * 0.36, iRing: 0.05, iHalo: 0.36, iRimB: 1, iTip: 0.7, iW: 2.4 });
    add(12.0, { iR: r * 1.04, iPY: H * 0.1, iOp: 0.7, iTh0: 0.5 });
  } else {
    add(9.65, { iR: 1.95 * k, iPY: 0.13 * k, iRX: 0.2, iGhost: 0, iRing: 0.03, iHalo: 0.12, iGain: 0.64 });
    add(9.8, { iR: 2.2 * k, iPY: -0.25 * k, iRX: 0.1 });
    add(10.05, { iR: 2.75 * k, iPY: -0.63 * k, iRX: 0.0, iGain: 0.8, iRimB: 1, iW: 2.8, iTip: 0.7, iHalo: 0.42 });
    add(10.3, { iR: 2.65 * k, iPY: -0.32 * k });
    add(10.45, { iR: 2.6 * k, iPY: -0.3 * k, iRing: 0.03, iHalo: 0.42 });
    add(12.0, { iR: 2.65 * k, iPY: -0.15 * k, iOp: 0.75, iTh0: 0.47 });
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
