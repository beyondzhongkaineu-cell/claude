// 光纤丝束着色器（WebGL2 / GLSL3，由 three.js ShaderMaterial 编译）
// 每根光纤 = 一条朝向相机的带状网格（ribbon），在顶点着色器里按“形态函数”逐点计算位置。
// 景深：根据与焦平面的距离放宽带宽、按能量守恒降低亮度 → 近处光纤变成柔和的大光带。

export const COMMON_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2  uRes;          // 绘制缓冲尺寸（物理像素）
uniform float uPR;           // 像素比
uniform float uBaseWidth;    // 基础线宽（CSS 像素）
uniform float uFocus;        // 焦距（视空间距离）
uniform float uDof;          // 景深强度
uniform float uMaxCoc;       // 最大弥散圈（CSS 像素）
uniform float uOpacity;
uniform float uTEnd;         // 可见长度（0..1）
uniform float uEndJitter;    // 每根光纤长度抖动
uniform float uTipGlow;      // 生长前沿亮点
uniform float uPulse;        // 数据脉冲强度
uniform float uAudio;        // 音乐律动（0..1）
uniform float uNearFade;     // 近裁剪淡出距离
uniform float uGain;         // 整体亮度增益
uniform float uHaloW;        // 光晕宽度倍数（带宽 = 线宽 × 倍数）
uniform float uHaloI;        // 光晕强度
uniform vec3  uColCore;
uniform vec3  uColMain;
uniform vec3  uColDeep;
uniform vec3  uColCool;
uniform vec3  uColAccA;
uniform vec3  uColAccB;

float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;

// 带状网格顶点着色器主体：依赖 formation(t, seed) 与 fiberColor(t, seed)
export const RIBBON_VERT = /* glsl */ `
attribute float aT;
attribute float aSide;
attribute vec4  aSeed;

varying float vSide;
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
varying float vQuad;

void main(){
  float tEnd = clamp(uTEnd * (1.0 + (aSeed.z - 0.5) * uEndJitter), 0.0, 1.0);
  float t = min(aT, tEnd);
  float dt = 0.006;
  vec3 p0 = formation(t, aSeed);
  vec3 p1 = (t + dt <= 1.0) ? formation(t + dt, aSeed) : p0 + (p0 - formation(t - dt, aSeed));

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

  float bw  = uBaseWidth * uPR * mix(0.75, 2.1, pow(hash11(aSeed.w * 53.1 + aSeed.x * 7.0), 4.0));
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

  // 透明度：生长前沿、首尾、近相机淡出
  float grow = 1.0 - smoothstep(tEnd - 0.004, tEnd + 0.002, aT);
  float ends = smoothstep(0.0, 0.015, aT);
  float nearF = smoothstep(uNearFade * 0.4, uNearFade, depth);
  float alive = step(0.0005, tEnd);

  vec3 col = fiberColor(t, aSeed);
  // 数据脉冲：沿光纤流动的亮点
  float ph = fract(t * (2.0 + aSeed.w * 2.0) - uTime * (0.10 + aSeed.y * 0.12) + aSeed.x * 7.0);
  float pulse = exp(-pow((ph - 0.5) * 26.0, 2.0)) * uPulse * step(0.72, hash11(aSeed.x * 977.0 + aSeed.y * 131.0));
  // 生长前沿亮
  float tip = exp(-pow((tEnd - aT) * 60.0, 2.0)) * uTipGlow * step(tEnd, 0.995);
  col *= uGain * (1.0 + pulse * 5.0 + tip * 3.0) * (1.0 + uAudio * 0.35);

  vAlpha = uOpacity * grow * ends * nearF * alive * energy;
  vColor = col;
}
`;

export const RIBBON_FRAG = /* glsl */ `
uniform float uHaloI;
varying float vSide;
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
varying float vQuad;
void main(){
  float d = abs(vSide) * vQuad;          // 以“线宽的一半”为单位的距离
  float core = 1.0 - smoothstep(0.55, 1.05, d);
  float halo = exp(-d * d * 0.32) * uHaloI;
  float sharp = core + halo;
  float soft = exp(-d * d * 1.1);
  float prof = mix(sharp, soft, vSoft);
  float a = vAlpha * prof;
  if (a < 0.0015) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

// 生长前沿/端点亮点（每根光纤一个点精灵）
export const TIP_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTipSize;
uniform float uTipMode;     // 0 = 在生长前沿，1 = 固定在起点（虹膜内圈）
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main(){
  float tEnd = clamp(uTEnd * (1.0 + (aSeed.z - 0.5) * uEndJitter), 0.0, 1.0);
  float t = mix(tEnd, 0.0, uTipMode);
  vec3 p = formation(t, aSeed);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR * 1.4);
  float base = uTipSize * uPR * (0.55 + aSeed.w * 0.9);
  float size = base + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / base, 0.0, 1.0);
  float tw = 0.65 + 0.35 * sin(uTime * (1.5 + aSeed.y * 3.0) + aSeed.x * 40.0);
  float show = step(0.55, hash11(aSeed.x * 311.0 + aSeed.z * 71.0));
  float nearF = smoothstep(uNearFade * 0.4, uNearFade, depth);
  vAlpha = uOpacity * uTipGlow * tw * show * nearF * pow(base / size, 1.6) * step(0.0005, tEnd);
  vColor = mix(fiberColor(t, aSeed), uColCore, 0.65) * (0.5 + uGain * 1.5) * (1.0 + uAudio * 0.6);
}
`;

export const TIP_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float core = exp(-r * r * 9.0);
  float disc = smoothstep(1.0, 0.75, r) * (0.55 + 0.45 * smoothstep(0.55, 0.95, r));
  float prof = mix(core, disc * 0.6, vSoft);
  gl_FragColor = vec4(vColor * vAlpha * prof, 1.0);
}
`;

// 沿光纤飞行的光珠（激光粒子）：从 t=0 飞向 t=1，越近越大越虚（成为散景光斑）
export const BEAD_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute float aPhase;
uniform float uBeadSize;
uniform float uBeadSpeed;
uniform float uBeadGlow;
uniform float uBeadMaxCoc;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main(){
  float sp = uBeadSpeed * (0.55 + 0.9 * fract(aSeed.w * 7.31 + aPhase * 3.1));
  float t = fract(aPhase + uTime * sp);
  vec3 p = formation(t, aSeed);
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
  // 只有约 1/4 的光珠一路飞到镜头前变成大散景，其余在中途熄灭
  float far = step(0.75, fract(aPhase * 7.13 + aSeed.x * 3.7));
  float fadeOut = 1.0 - mix(smoothstep(0.45, 0.7, t), smoothstep(0.82, 1.0, t), far);
  float nearF = smoothstep(uNearFade * 0.45, uNearFade * 1.1, depth);
  vAlpha = uOpacity * uBeadGlow * fadeIn * fadeOut * nearF * pow(base / size, 0.35);
  vColor = mix(uColMain, uColCore, 0.35) * (1.4 + uAudio * 0.8);
}
`;
