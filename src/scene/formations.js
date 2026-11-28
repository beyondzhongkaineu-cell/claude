// 三组光纤的形态函数（GLSL 片段）。所有参数由滚动时间线驱动。

// ───────────────────────── A：背景光纤扇（首屏的“马尾”光束） ─────────────────────────
export const FORMATION_A = /* glsl */ `
uniform vec4 uFan;    // x=扩散系数 A, y=幂次 P, z=线性项 B, w=长度
uniform vec4 uFan2;   // x=z 压缩, y=摆动, z=y 压缩, w=压平为水平线
uniform vec4 uFan3;   // x=上卷, y=下坠, z=扭转, w=插入激光墙

vec3 formation(float t, vec4 s){
  float len = uFan.w;
  float x = t * len;
  // 光纤成簇（一绺一绺），分成上下两大瓣（像马尾），少量朝镜头的近景簇（左下的蓝色虚焦团）
  float cid = floor(s.x * 72.0);
  float h1 = hash11(cid * 3.17 + 1.0);
  float h2 = hash11(cid * 7.31 + 2.0);
  float h3 = hash11(cid * 1.93 + 5.0);
  float lobe = h1 < 0.5 ? 0.0 : 3.14159265;
  float near = step(0.88, hash11(cid * 4.41 + 7.0));
  float phi = mix(lobe + (hash11(cid * 9.7 + 3.0) - 0.5) * 2.9, 2.3 + h3 * 0.55, near) + (s.y - 0.5) * 0.16 + uFan3.z * t;
  float rho = (0.05 + 0.95 * pow(h2, 0.8)) * (1.0 + (s.z - 0.5) * 0.12);
  float F = uFan.x * pow(x + 1e-4, uFan.y) + uFan.z * x;
  // 根部有一定粗细，不是一个点
  float r = rho * F + (0.12 + 0.3 * rho) * (1.0 - smoothstep(0.0, 4.0, x)) * (0.6 + 0.4 * smoothstep(0.0, 0.5, x));
  float sw = uFan2.y;
  float wob = sin(x * (0.32 + h3 * 0.5) + h1 * 6.2831 + uTime * 0.22) * 0.06 * x * sw
            + sin(x * 1.25 + s.w * 20.0 + uTime * 0.31) * 0.012 * x * sw;
  float cy = cos(phi), sz = sin(phi);
  float bend = (h3 - 0.5) * 0.3 * x * x / len;
  float y = r * cy * uFan2.z + wob + bend + (uFan3.x * max(cy, 0.0) - uFan3.y * max(-cy, 0.0)) * x * x * 0.035;
  float z = r * sz * uFan2.x + wob * 0.5;
  // 插入激光墙：接近断面时 z 收拢到墙面，形成“插进墙里”的弯曲
  float plug = uFan3.w * smoothstep(uTEnd - 0.16, uTEnd, t);
  z *= 1.0 - 0.88 * plug;
  y += plug * plug * (s.z - 0.5) * 0.25;
  vec3 p = vec3(x, y, z);
  // 压平：变成一层层近乎水平的长线（第二、三屏左侧背景）
  float yFlat = (h2 * 2.0 - 1.0) * 3.4 + (s.y - 0.5) * 0.25 + sin(x * 0.6 + h3 * 9.0) * 0.08;
  vec3 pf = vec3(x, yFlat + wob * 0.3, (h1 - 0.5) * 6.0);
  return mix(p, pf, uFan2.w * smoothstep(0.0, 0.12, t));
}

vec3 fiberColor(float t, vec4 s){
  float cid = floor(s.x * 72.0);
  float hc = hash11(cid * 5.77 + 9.0);
  vec3 c = mix(uColMain, uColDeep, smoothstep(0.6, 1.0, hc) * 0.7);
  float near = step(0.88, hash11(cid * 4.41 + 7.0));
  c = mix(c, uColCool, near * 0.85) * (1.0 + near * 1.6);
  c = mix(c, uColCore, smoothstep(0.92, 1.0, hash11(cid * 11.3 + s.z)) * 0.35);
  // 沿长度逐渐变暗（右半屏只剩少量光丝），根部略压暗以免过曝成白
  c *= (0.3 + 1.0 * exp(-t * 3.0)) * (0.28 + 0.72 * smoothstep(0.0, 0.09, t));
  // 每根光纤长短不一：多数在半屏内结束，只有少量长丝伸到右侧
  float Li = 0.3 + 0.7 * pow(hash11(s.x * 41.0 + s.w * 23.0), 1.6);
  c *= 1.0 - smoothstep(Li - 0.1, Li, t);
  return c * (0.8 + 0.45 * hash11(s.x * 91.0 + s.y * 17.0));
}
`;

// ───────────────────────── B：叙事光束（分叉 → 收束 → 对角 → X → 环线） ─────────────────────────
export const FORMATION_B = /* glsl */ `
uniform float uForm;      // 0 分叉扇, 1 光束, 2 双曲面 X, 3 环线
uniform vec3  uNode;      // 节点
uniform vec3  uTrunk;     // 主干起点
uniform vec4  uSplit;     // x=主干占比, y=下坠组比例, z=扇形尺度, w=上扬尺度
uniform vec4  uBeam;      // x=末端半径, y=长度, z=张开指数, w=最小半径
uniform vec4  uHyper;     // x=半长 L, y=半径 R, z=扭转 τ, w=z 压缩
uniform float uLines;     // X 形的线条数
uniform float uXCol;      // X 形配色权重
uniform vec3  uPath[64];  // 环线路径采样

vec3 bez(vec3 a, vec3 b, vec3 c, float t){ float u = 1.0 - t; return u*u*a + 2.0*u*t*b + t*t*c; }

vec3 trunkAt(float u, vec4 s){
  vec3 p = mix(uTrunk, uNode, u);
  float a = s.x * 6.2831853;
  float rr = 0.014 * sqrt(s.y) * (0.3 + 0.7 * u);
  return p + vec3(0.0, cos(a) * rr, sin(a) * rr);
}

vec3 formSplit(float t, vec4 s){
  float ts = uSplit.x;
  if (t < ts) return trunkAt(t / ts, s);
  float u = (t - ts) / (1.0 - ts);
  vec3 N = uNode;
  float k = uSplit.z;
  vec3 c1 = N + vec3((0.75 + s.w * 0.7) * k, 0.0, (s.y - 0.5) * 0.25);
  vec3 c2;
  if (s.z < uSplit.y) {
    // 下坠组：宽阔的“瀑布”弧
    float a = s.x;
    c2 = N + vec3((1.0 + 1.6 * a + s.w * 0.5) * k, (-4.0 - 1.4 * s.y) * k, ((s.y - 0.5) * 3.2 + (a - 0.5) * 1.6) * k);
  } else {
    // 上扬组：细丝向右上张开
    float a = (s.z - uSplit.y) / max(1.0 - uSplit.y, 1e-3);
    c2 = N + vec3((2.4 + 2.6 * s.x) * k, (0.15 + 3.6 * a * a) * uSplit.w * k, (s.w - 0.5) * 2.6 * k);
  }
  vec3 p = bez(N, c1, c2, u);
  p.y += sin(u * 5.0 + s.w * 6.28 + uTime * 0.3) * 0.04 * u;
  return p;
}

vec3 formBeam(float t, vec4 s){
  float ts = uSplit.x;
  if (t < ts) return trunkAt(t / ts, s);
  float u = (t - ts) / (1.0 - ts);
  float a = s.x * 6.2831853;
  float r = (uBeam.w + uBeam.x * pow(u, uBeam.z)) * (0.12 + 0.88 * sqrt(s.y));
  vec3 p = uNode + vec3(u * uBeam.y, r * cos(a), r * sin(a) * 0.85);
  p.y += sin(u * 7.0 + s.w * 6.28 + uTime * 0.4) * 0.015 * u;
  return p;
}

vec3 formHyper(float t, vec4 s){
  float L = uHyper.x, R = uHyper.y, tau = uHyper.z;
  float li = floor(s.x * uLines);
  float phi = (li + 0.5 + (s.y - 0.5) * 0.22) / uLines * 6.2831853;
  float rr = R * (1.0 + (s.w - 0.5) * 0.035);
  vec3 a = vec3(-L, rr * cos(phi), rr * sin(phi) * uHyper.w);
  vec3 b = vec3( L, rr * cos(phi + tau), rr * sin(phi + tau) * uHyper.w);
  return mix(a, b, t);
}

vec3 pathAt(float u){
  float f = clamp(u, 0.0, 1.0) * 63.0;
  int i = int(floor(f));
  int j = min(i + 1, 63);
  return mix(uPath[i], uPath[j], f - float(i));
}

vec3 formPath(float t, vec4 s){
  vec3 p = pathAt(t);
  float a = s.x * 6.2831853;
  return p + vec3(0.0, cos(a), sin(a)) * 0.012 * s.y;
}

vec3 formB(int k, float t, vec4 s){
  if (k <= 0) return formSplit(t, s);
  if (k == 1) return formBeam(t, s);
  if (k == 2) return formHyper(t, s);
  return formPath(t, s);
}

vec3 formation(float t, vec4 s){
  float f = clamp(uForm, 0.0, 3.0);
  float fi = floor(f);
  float m = f - fi;
  if (m < 0.0005 || fi >= 3.0) return formB(int(fi), t, s);
  float st = clamp((m - s.y * 0.3) / 0.7, 0.0, 1.0);
  st = st * st * (3.0 - 2.0 * st);
  return mix(formB(int(fi), t, s), formB(int(fi) + 1, t, s), st);
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(uColMain, uColDeep, smoothstep(0.2, 0.95, s.w));
  c = mix(c, uColCool, smoothstep(0.55, 1.0, s.y) * 0.55);
  c = mix(c, uColCore, smoothstep(0.86, 1.0, s.z) * 0.8);
  // 主干与环线：大量光纤重叠在同一路径，只保留约 12% 发光，避免过曝
  float keep = step(hash11(s.x * 19.0 + s.w * 3.0), 0.035) * 0.8;
  float shared = max((1.0 - smoothstep(uSplit.x - 0.02, uSplit.x + 0.02, t)) * step(uForm, 1.999), smoothstep(2.0, 3.0, uForm));
  c = mix(c, uColCore, shared * 0.18 * (1.0 - uXCol));
  c *= mix(1.0, keep, shared);
  // X 形：中段亮白，两端分别带两种强调色
  float li = floor(s.x * uLines);
  float h = hash11(li * 13.7 + 3.1);
  vec3 acc = h > 0.5 ? uColAccA : uColAccB;
  float endW = clamp(smoothstep(0.44, 0.04, t) * 0.85 + smoothstep(0.56, 0.96, t), 0.0, 1.0);
  vec3 xc = mix(mix(uColMain, uColCore, 0.3), acc * 1.65, endW);
  c = mix(c, xc, uXCol);
  return c * (0.85 + 0.35 * hash11(s.x * 57.0 + s.w * 13.0));
}
`;

// ───────────────────────── I：虹膜穹顶（尾声的放射光纤） ─────────────────────────
export const FORMATION_I = /* glsl */ `
uniform vec4 uDome;   // x=内圈极角, y=外圈极角, z=旋涡, w=球半径
uniform float uSpin;
uniform float uRimBias; // 0 = 内亮外暗（小光环）；1 = 外缘最亮（仪表盘后的穹顶）

vec3 formation(float t, vec4 s){
  float psi = s.x * 6.2831853 + uSpin + (s.z - 0.5) * 0.04;
  float th1 = uDome.y * (0.72 + 0.28 * s.y);
  float th = mix(uDome.x, th1, t);
  float ps = psi + uDome.z * t * (s.w - 0.5);
  vec3 p = vec3(sin(th) * cos(ps), sin(th) * sin(ps), cos(th)) * uDome.w;
  // 轻微呼吸起伏：幅度固定在世界单位（虹膜放大后仍保持笔直的放射状光纤）
  p *= 1.0 + (0.025 / max(uDome.w, 0.3)) * sin(t * 6.0 + s.w * 20.0 + uTime * 0.8) * t;
  return p;
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(mix(uColCore, uColMain, 0.25), uColMain, smoothstep(0.05, 0.45, t));
  c = mix(c, uColDeep, smoothstep(0.45, 1.0, t));
  c = mix(c, uColCool, step(0.7, s.w) * 0.5 * t);
  float bright = 0.7 + 0.6 * hash11(s.x * 211.0 + s.z * 7.0);
  return c * bright * mix(1.15 - 0.3 * t, 0.62 + 0.75 * t, uRimBias);
}
`;

// ───────────────────────── L：激光粒子墙（一组平行于视线的激光束组成的竖直“立面”） ─────────────────────────
export const FORMATION_L = /* glsl */ `
uniform vec4 uLW;    // x=半高, y=墙厚, z=墙面深度 z0, w=光束长度
uniform vec4 uLW2;   // x=墙面深度抖动, y=竖列数, z=束长随机度, w=亮束比例

vec3 formation(float t, vec4 s){
  float y = (s.x * 2.0 - 1.0) * uLW.x;
  float col = floor(s.y * uLW2.y);
  float x = ((col + 0.5) / uLW2.y - 0.5) * uLW.y + (hash11(s.x * 97.0 + s.y) - 0.5) * 0.03;
  float z0 = uLW.z + (s.z - 0.5) * uLW2.x;
  float len = uLW.w * (1.0 - uLW2.z + uLW2.z * s.w);
  return vec3(x, y, z0 + t * len);
}

vec3 fiberColor(float t, vec4 s){
  float bright = step(1.0 - uLW2.w, hash11(s.x * 53.0 + s.z * 17.0));
  vec3 c = mix(uColMain, uColCore, 0.2 + 0.55 * bright);
  c = mix(c, uColCool, step(0.82, hash11(s.y * 31.0 + s.w * 7.0)) * 0.6);
  float fall = exp(-t * 3.6);
  return c * (0.12 + 1.35 * fall) * (0.3 + 1.0 * bright);
}
`;
