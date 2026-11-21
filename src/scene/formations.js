// 三组光纤的形态函数（GLSL 片段）。所有参数由滚动时间线驱动。

// ───────────────────────── A：背景光纤扇（首屏的“马尾”光束） ─────────────────────────
export const FORMATION_A = /* glsl */ `
uniform vec4 uFan;    // x=扩散系数 A, y=幂次 P, z=线性项 B, w=长度
uniform vec4 uFan2;   // x=z 压缩, y=摆动, z=y 压缩, w=压平为水平线
uniform vec4 uFan3;   // x=上卷, y=下坠, z=扭转, w=未用

vec3 formation(float t, vec4 s){
  float len = uFan.w;
  float x = t * len;
  // 光纤成簇（一绺一绺），簇内略微发散
  float cid = floor(s.x * 110.0);
  float h1 = hash11(cid * 3.17 + 1.0);
  float h2 = hash11(cid * 7.31 + 2.0);
  float h3 = hash11(cid * 1.93 + 5.0);
  float phi = h1 * 6.2831853 + (s.y - 0.5) * 0.24 + uFan3.z * t;
  float rho = (0.1 + 0.9 * pow(h2, 0.55)) * (1.0 + (s.z - 0.5) * 0.18);
  float F = uFan.x * pow(x + 1e-4, uFan.y) + uFan.z * x;
  float r = rho * F;
  float sw = uFan2.y;
  float wob = sin(x * (0.32 + h3 * 0.5) + h1 * 6.2831 + uTime * 0.22) * 0.06 * x * sw
            + sin(x * 1.25 + s.w * 20.0 + uTime * 0.31) * 0.012 * x * sw;
  float cy = cos(phi), sz = sin(phi);
  float bend = (h3 - 0.5) * 0.3 * x * x / len;
  float y = r * cy * uFan2.z + wob + bend + (uFan3.x * max(cy, 0.0) - uFan3.y * max(-cy, 0.0)) * x * x * 0.035;
  float z = r * sz * uFan2.x + wob * 0.5;
  vec3 p = vec3(x, y, z);
  // 压平：变成一层层近乎水平的长线（第二、三屏左侧背景）
  float yFlat = (h2 * 2.0 - 1.0) * 3.4 + (s.y - 0.5) * 0.25 + sin(x * 0.6 + h3 * 9.0) * 0.08;
  vec3 pf = vec3(x, yFlat + wob * 0.3, (h1 - 0.5) * 6.0);
  return mix(p, pf, uFan2.w * smoothstep(0.0, 0.12, t));
}

vec3 fiberColor(float t, vec4 s){
  float cid = floor(s.x * 110.0);
  float hc = hash11(cid * 5.77 + 9.0);
  vec3 c = mix(uColMain, uColDeep, smoothstep(0.55, 1.0, hc) * 0.8);
  float toward = sin(hash11(cid * 3.17 + 1.0) * 6.2831853);
  c = mix(c, uColCool, smoothstep(0.45, 1.0, toward) * 0.7);
  c = mix(c, uColCore, smoothstep(0.82, 1.0, hash11(cid * 11.3 + s.z)) * 0.7);
  c *= 0.62 + 1.1 * exp(-t * 3.0);
  return c * (0.85 + 0.4 * hash11(s.x * 91.0 + s.y * 17.0));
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
  float keep = step(hash11(s.x * 19.0 + s.w * 3.0), 0.12) * 1.4;
  float shared = max((1.0 - smoothstep(uSplit.x - 0.02, uSplit.x + 0.02, t)) * step(uForm, 1.999), smoothstep(2.0, 3.0, uForm));
  c = mix(c, uColCore, shared * 0.35 * (1.0 - uXCol));
  c *= mix(1.0, keep, shared);
  // X 形：中段亮白，两端分别带两种强调色
  float li = floor(s.x * uLines);
  float h = hash11(li * 13.7 + 3.1);
  vec3 acc = h > 0.5 ? uColAccA : uColAccB;
  float endW = clamp(smoothstep(0.40, 0.0, t) * 0.65 + smoothstep(0.60, 1.0, t), 0.0, 1.0);
  vec3 xc = mix(mix(uColCore, uColMain, 0.62), acc * 1.5, endW);
  c = mix(c, xc, uXCol);
  return c * (0.85 + 0.35 * hash11(s.x * 57.0 + s.w * 13.0));
}
`;

// ───────────────────────── I：虹膜穹顶（尾声的放射光纤） ─────────────────────────
export const FORMATION_I = /* glsl */ `
uniform vec4 uDome;   // x=内圈极角, y=外圈极角, z=旋涡, w=球半径
uniform float uSpin;

vec3 formation(float t, vec4 s){
  float psi = s.x * 6.2831853 + uSpin + (s.z - 0.5) * 0.04;
  float th1 = uDome.y * (0.72 + 0.28 * s.y);
  float th = mix(uDome.x, th1, t);
  float ps = psi + uDome.z * t * (s.w - 0.5);
  vec3 p = vec3(sin(th) * cos(ps), sin(th) * sin(ps), cos(th)) * uDome.w;
  p *= 1.0 + 0.035 * sin(t * 8.0 + s.w * 20.0 + uTime * 0.8) * t;
  return p;
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(mix(uColCore, uColMain, 0.45), uColMain, smoothstep(0.0, 0.3, t));
  c = mix(c, uColDeep, smoothstep(0.45, 1.0, t));
  c = mix(c, uColCool, step(0.7, s.w) * 0.5 * t);
  float bright = 0.7 + 0.6 * hash11(s.x * 211.0 + s.z * 7.0);
  return c * bright * (1.25 - 0.6 * t);
}
`;
