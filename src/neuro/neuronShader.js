// 神经元着色器：在光纤带状网格的基础上，加入
//   · 分支：子枝沿父枝路径走到分叉点 tb，然后沿垂直方向逐渐分开（D(t) = dir · amp · (t − tb)^p）
//   · 渐细：越远离胞体、分支级数越高，越细
//   · 动作电位：最多 SPIKE_N 个最近的放电事件（由音乐事件表驱动），从胞体端向外传播；
//     有髓段把传播量化到郎飞结——结点依次闪亮（跳跃式传导）
//   · 生长锥、突触小体（终末闪光）、树突棘 / 轴突膨体（沿枝分布的小点）
// 依赖 formation(t, s) 与 fiberColor(t, s)（由各形态文件提供）。

export const NEURO_COMMON_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2  uRes;
uniform float uPR;
uniform float uBaseWidth;
uniform float uFocus;
uniform float uDof;
uniform float uMaxCoc;
uniform float uOpacity;
uniform float uTEnd;
uniform float uEndJitter;
uniform float uGrowSpan;     // 网络连接：每根的生长跨度（配合 aExtra.x 延迟）
uniform float uTipGlow;
uniform float uTipCone;      // 0 = 圆点，1 = 生长锥（丝状伪足）
uniform float uTermFlash;    // 终末（突触）闪光强度
uniform float uAudio;
uniform float uNearFade;
uniform float uGain;
uniform float uHaloW;
uniform float uHaloI;
uniform float uTaperEnd;     // 末端相对粗细
uniform float uOrderThin;    // 每升一级分支的变细系数
uniform float uBranchScale;  // 分支发散幅度（世界单位）
uniform float uBranchTau;    // 分叉处转弯的尺度（t 单位）：越小分叉角越大
uniform float uBranchLin;    // 转弯之后继续线性发散的速率（相对 uBranchScale）
uniform float uTaperStart;   // 起点（近胞体端）相对粗细
uniform float uTaperLen;     // 从起点粗细过渡到末端粗细所需的 t 长度
uniform float uUniqueSeed;   // 1 = 每根纤维独立路径（交叉通路场景）
uniform float uMyelin;       // 0..1 髓鞘（结间段加粗、郎飞结收窄 + 跳跃式传导）
uniform float uNodes;        // 每单位 t 的郎飞结数量
uniform float uSpikeAge[SPIKE_N];
uniform float uSpikeAmp[SPIKE_N];
uniform float uSpikeId[SPIKE_N];
uniform float uSpikeSpeed;   // 每秒传播的 t 单位
uniform float uSpikeW;
uniform float uSpikeFrac;    // 每次放电参与的纤维比例
uniform float uSpikeGain;
uniform float uSpikeOrigin;  // 放电起点（t）：从这里向两侧传播（胞体 / 轴丘所在处）
uniform vec3  uColCore;
uniform vec3  uColMain;
uniform vec3  uColDeep;
uniform vec3  uColCool;
uniform vec3  uColAccA;
uniform vec3  uColAccB;
uniform vec3  uColSpike;

float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;

// 分支与动作电位的公共函数（formation 之后拼接）
export const NEURO_FUNCS_GLSL = /* glsl */ `
attribute vec4 aSeed;  // 主干种子（同一棵树的子枝共享，用于沿父枝路径）
attribute vec4 aBr1;   // tb1, ang1, amp1, -
attribute vec4 aBr2;   // tb2, ang2, amp2, order
attribute vec2 aSpan;  // 自身可见范围 tStart, tStop
attribute vec4 aExtra; // x = 生长延迟, y = 放电来源编号（网络）, z,w 备用

vec3 gD1;
vec3 gD2;
vec4 gSeed;

// 分支方向：垂直于父枝切线；ang = 0 / π 时位于画面平面内（参考轴取局部 z，即大致的视线方向）
vec3 branchDir(float tb, float ang){
  vec3 a = formation(tb, gSeed);
  vec3 b = formation(min(tb + 0.012, 1.0), gSeed);
  vec3 T = b - a;
  float l = length(T);
  T = l > 1e-6 ? T / l : vec3(1.0, 0.0, 0.0);
  vec3 ref = abs(T.z) < 0.92 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 N = normalize(cross(T, ref));
  vec3 Bv = cross(T, N);
  return cos(ang) * N + sin(ang) * Bv;
}

// 分叉偏移：分叉点处以明显的角度离开父枝（指数转弯），之后缓慢线性发散
float bOff(float x){
  return x <= 0.0 ? 0.0 : (1.0 - exp(-x / uBranchTau)) + uBranchLin * x;
}

void setupBranches(){
  vec4 su = vec4(fract(aSeed.x + aBr1.y * 0.1591 + aBr2.y * 0.0618 + aBr1.x * 0.37), aSeed.y, aSeed.z, aSeed.w);
  gSeed = mix(aSeed, su, uUniqueSeed);
  gD1 = aBr1.x < 1.5 ? branchDir(aBr1.x, aBr1.y) : vec3(0.0);
  gD2 = aBr2.x < 1.5 ? branchDir(aBr2.x, aBr2.y) : vec3(0.0);
}

vec3 neurite(float t){
  vec3 p = formation(t, gSeed);
  float k = uBranchScale * (1.0 - uUniqueSeed);
  p += gD1 * aBr1.z * k * bOff(t - aBr1.x);
  p += gD2 * aBr2.z * k * bOff(t - aBr2.x);
  return p;
}

float fiberEnd(){
  float g = uTEnd * (1.0 + (aSeed.z - 0.5) * uEndJitter);
  return clamp((g - aExtra.x) / max(uGrowSpan, 1e-3), 0.0, 1.0);
}

float fiberPid(){
  return aExtra.y > 0.0 ? aExtra.y : (aSeed.x * 131.7 + aBr2.y * 17.3 + aBr1.y * 7.1 + aBr2.w * 3.3);
}

// 郎飞结距离：0 在结点处，0.5 在结间段中央
float nodeDist(float t){
  float f = fract(t * uNodes);
  return min(f, 1.0 - f);
}

float spikeAt(float t, float pid){
  float s = 0.0;
  float tt = abs(t - uSpikeOrigin);
  float tq = (floor(tt * uNodes + 0.5)) / uNodes;               // 最近的郎飞结
  float nodeMask = exp(-pow(nodeDist(tt) / 0.08, 2.0));       // nodeDist 以结间段长度为单位
  for (int k = 0; k < SPIKE_N; k++) {
    float age = uSpikeAge[k];
    if (age > 3.5) continue;
    if (hash11(pid + uSpikeId[k] * 3.17) > uSpikeFrac) continue;
    float tw = age * uSpikeSpeed;
    float cont = exp(-pow((tt - tw) / uSpikeW, 2.0));
    float tn = tq / uSpikeSpeed;
    float salt = step(tn, age) * exp(-(age - tn) * 6.0) * nodeMask * 2.6;
    float alive = 1.0 - smoothstep(1.02, 1.3, tw);
    s += uSpikeAmp[k] * mix(cont, salt, uMyelin) * alive;
  }
  return s;
}

// 终末闪光：放电波到达本纤维末端的瞬间
float terminalFlash(float tStop, float pid){
  float s = 0.0;
  for (int k = 0; k < SPIKE_N; k++) {
    float age = uSpikeAge[k];
    if (age > 3.5) continue;
    if (hash11(pid + uSpikeId[k] * 3.17) > uSpikeFrac) continue;
    float ta = abs(tStop - uSpikeOrigin) / uSpikeSpeed;
    float dtA = age - ta;
    s += uSpikeAmp[k] * step(0.0, dtA) * exp(-dtA * 6.0);
  }
  return s;
}
`;

export const NEURO_RIBBON_VERT = /* glsl */ `
attribute float aT;
attribute float aSide;

varying float vSide;
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
varying float vQuad;

void main(){
  setupBranches();
  float tEnd = fiberEnd();
  float tStart = aSpan.x;
  float tStop = aSpan.y;
  float tVis = min(tStop, tEnd);
  float t = mix(tStart, tStop, aT);
  float tc = clamp(t, tStart, max(tVis, tStart));
  float dt = 0.005;
  vec3 p0 = neurite(tc);
  vec3 p1 = (tc + dt <= 1.0) ? neurite(tc + dt) : p0 + (p0 - neurite(tc - dt));

  vec4 v0 = modelViewMatrix * vec4(p0, 1.0);
  vec4 v1 = modelViewMatrix * vec4(p1, 1.0);
  float depth = -v0.z;
  vec4 c0 = projectionMatrix * v0;
  vec4 c1 = projectionMatrix * v1;
  vec2 s0 = c0.xy / max(c0.w, 1e-4) * 0.5 * uRes;
  vec2 s1 = c1.xy / max(c1.w, 1e-4) * 0.5 * uRes;
  vec2 dir = s1 - s0;
  float dl = length(dir);
  dir = dl > 1e-5 ? dir / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  // 渐细：沿长度变细、分支级数越高越细；髓鞘：结间段加粗、郎飞结收窄
  float order = aBr2.w;
  float taper = mix(uTaperStart, uTaperEnd, smoothstep(0.0, uTaperLen, t)) * pow(uOrderThin, order);
  float nd = nodeDist(abs(t - uSpikeOrigin));
  float myel = mix(1.0, 0.5 + 0.95 * smoothstep(0.0, 0.09, nd), uMyelin);
  float bw = uBaseWidth * uPR * taper * myel * mix(0.8, 1.6, pow(hash11(aSeed.w * 53.1 + aBr1.y * 7.0), 3.0));
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR);
  float w = bw + coc;
  vSoft = clamp(coc / (bw * 2.5), 0.0, 1.0);
  float energy = pow(bw / w, 0.85);
  float quad = w * mix(uHaloW, 1.6, vSoft);
  vQuad = quad / w;
  c0.xy += nrm * aSide * quad * 0.5 / (0.5 * uRes) * c0.w;
  gl_Position = c0;
  vSide = aSide;

  float grow = 1.0 - smoothstep(tVis - 0.004, tVis + 0.002, t);
  float startF = smoothstep(tStart, tStart + 0.012, t + 0.0001 * step(tStart, 0.0001));
  float nearF = smoothstep(uNearFade * 0.4, uNearFade, depth);
  float alive = step(tStart + 0.0005, tVis);

  vec3 col = fiberColor(t, gSeed) * mix(1.0, 0.8, min(order, 2.0) * 0.5);
  float pid = fiberPid();
  float sp = spikeAt(t, pid) * uSpikeGain;
  float nodeGlow = uMyelin * exp(-pow(nd / 0.1, 2.0)) * 0.6;
  float tip = exp(-pow((tVis - t) * 60.0, 2.0)) * uTipGlow * step(tVis, tStop - 0.004);
  col = col * uGain * (1.0 + tip * 3.0 + nodeGlow) * (1.0 + uAudio * 0.3) + uColSpike * sp;

  vAlpha = uOpacity * grow * startF * nearF * alive * energy;
  vColor = col;
}
`;

export const NEURO_RIBBON_FRAG = /* glsl */ `
uniform float uHaloI;
varying float vSide;
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
varying float vQuad;
void main(){
  float d = abs(vSide) * vQuad;
  float core = 1.0 - smoothstep(0.55, 1.05, d);
  float halo = exp(-d * d * 0.32) * uHaloI;
  float prof = mix(core + halo, exp(-d * d * 1.1), vSoft);
  float a = vAlpha * prof;
  if (a < 0.0015) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

// 生长锥 / 突触终末（每根纤维一个点）
export const NEURO_TIP_VERT = /* glsl */ `
uniform float uTipSize;
uniform float uTipMode;      // 0 = 生长前沿，1 = 起点
attribute float aFlashT;     // 网络：突触形成的闪光时刻（由 CPU 量化到节拍）
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vRot;
varying float vCone;
void main(){
  setupBranches();
  float tEnd = fiberEnd();
  float tStop = aSpan.y;
  float tVis = min(tStop, tEnd);
  float t = mix(tVis, aSpan.x, uTipMode);
  vec3 p = neurite(t);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR * 1.4);
  float base = uTipSize * uPR * (0.55 + aSeed.w * 0.9) * pow(uOrderThin, aBr2.w * 0.6);
  float growing = step(tVis, tStop - 0.006) * step(aSpan.x + 0.003, tVis);
  float pid = fiberPid();
  float flash = terminalFlash(tStop, pid) * uTermFlash * (1.0 - growing);
  float formed = step(aFlashT, uTime) * exp(-max(0.0, uTime - aFlashT) * 2.2) * step(0.0, aFlashT);
  float size = base * (1.0 + flash * 0.8 + formed * 1.6) + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / base, 0.0, 1.0);
  float tw = 0.7 + 0.3 * sin(uTime * (1.5 + aSeed.y * 3.0) + aSeed.x * 40.0);
  float nearF = smoothstep(uNearFade * 0.4, uNearFade, depth);
  float vis = uTipGlow * growing * tw + flash + formed * 2.2;
  vAlpha = uOpacity * vis * nearF * pow(base / size, 1.2) * step(aSpan.x + 0.0005, tVis);
  vColor = mix(fiberColor(t, gSeed), uColCore, 0.6) * (0.5 + uGain * 1.5) * (1.0 + uAudio * 0.5)
         + uColSpike * (flash + formed) * 0.6;
  vRot = aSeed.y * 6.2831 + aBr1.y;
  vCone = uTipCone * growing;
}
`;

export const NEURO_TIP_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vRot;
varying float vCone;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float core = exp(-r * r * 9.0);
  // 生长锥：中央的板状伪足 + 放射状丝状伪足
  float ang = atan(q.y, q.x) + vRot;
  float rays = pow(abs(cos(ang * 3.5)), 22.0) * smoothstep(1.0, 0.25, r) * 0.8;
  float cone = exp(-r * r * 16.0) * 1.1 + rays;
  float disc = smoothstep(1.0, 0.75, r) * (0.55 + 0.45 * smoothstep(0.55, 0.95, r));
  float prof = mix(mix(core, cone, vCone), disc * 0.6, vSoft);
  gl_FragColor = vec4(vColor * vAlpha * prof, 1.0);
}
`;

// 树突棘 / 轴突膨体：沿枝分布的小点；放电经过时亮起（Ca²⁺ 瞬变 / 递质释放）
export const NEURO_SPINE_VERT = /* glsl */ `
attribute vec4 aSp;          // t, 角度, 长度, 大小
uniform float uSpineLen;
uniform float uSpineSize;
uniform float uSpineGlow;
uniform float uSpineFlash;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vRot;
varying float vCone;
void main(){
  setupBranches();
  float tEnd = fiberEnd();
  float tVis = min(aSpan.y, tEnd);
  float t = aSp.x;
  vec3 p = neurite(t);
  vec3 p2 = neurite(min(t + 0.006, 1.0));
  vec3 T = p2 - p;
  float l = length(T);
  T = l > 1e-6 ? T / l : vec3(1.0, 0.0, 0.0);
  vec3 up = abs(T.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 N = normalize(cross(T, up));
  vec3 Bv = cross(T, N);
  p += (cos(aSp.y) * N + sin(aSp.y) * Bv) * aSp.z * uSpineLen * pow(uOrderThin, aBr2.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR);
  float base = uSpineSize * uPR * aSp.w;
  float size = base + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / base, 0.0, 1.0);
  float vis = step(t, tVis - 0.004) * step(aSpan.x, t);
  float sp = spikeAt(t, fiberPid());
  float nearF = smoothstep(uNearFade * 0.4, uNearFade, depth);
  vAlpha = uOpacity * vis * nearF * (uSpineGlow + sp * uSpineFlash) * pow(base / size, 1.4);
  vColor = mix(fiberColor(t, gSeed), uColCore, 0.35) * uGain * 2.0 + uColSpike * sp * uSpineFlash * 0.5;
  vRot = 0.0;
  vCone = 0.0;
}
`;

// 沿纤维飞行的光点（突触囊泡 / 传导中的电位），越近越大越虚
export const NEURO_BEAD_VERT = /* glsl */ `
attribute float aPhase;
uniform float uBeadSize;
uniform float uBeadSpeed;
uniform float uBeadGlow;
uniform float uBeadMaxCoc;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
varying float vRot;
varying float vCone;
void main(){
  setupBranches();
  float sp = uBeadSpeed * (0.55 + 0.9 * fract(aSeed.w * 7.31 + aPhase * 3.1));
  float t = fract(aPhase + uTime * sp);
  vec3 p = neurite(t);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uBeadMaxCoc * uPR);
  float base = uBeadSize * uPR * (0.55 + 0.9 * fract(aPhase * 13.7 + aSeed.y * 5.0));
  float size = base + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / (base * 1.2), 0.0, 1.0);
  float fadeIn = smoothstep(0.0, 0.05, t);
  float far = step(0.75, fract(aPhase * 7.13 + aSeed.x * 3.7));
  float fadeOut = 1.0 - mix(smoothstep(0.45, 0.7, t), smoothstep(0.82, 1.0, t), far);
  float nearF = smoothstep(uNearFade * 0.45, uNearFade * 1.1, depth);
  vAlpha = uOpacity * uBeadGlow * fadeIn * fadeOut * nearF * pow(base / size, 0.35);
  vColor = mix(uColMain, uColCore, 0.35) * (1.4 + uAudio * 0.8);
  vRot = 0.0;
  vCone = 0.0;
}
`;
