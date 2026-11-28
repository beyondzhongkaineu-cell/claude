// 神经元版的形态函数。几何路径沿用光纤版（保证滚动运镜与参考视频一致），配色改为神经突的质感，
// 并新增网络连接形态 NET（两个胞体之间生长的轴突）。分支、渐细、放电都在 neuronShader 里叠加。

// ───────── A：首屏神经元的树突树（左缘胞体向右扇形展开，上下两大瓣） ─────────
export const NEURO_A = /* glsl */ `
uniform vec4 uFan;    // x=扩散系数, y=幂次, z=线性项, w=长度
uniform vec4 uFan2;   // x=z 压缩, y=摆动, z=y 压缩, w=压平为水平束
uniform vec4 uFan3;   // x=上卷, y=下坠, z=扭转, w=插入突触层

vec3 formation(float t, vec4 s){
  float len = uFan.w;
  float x = t * len;
  float cid = floor(s.x * 72.0);
  float h1 = hash11(cid * 3.17 + 1.0);
  float h2 = hash11(cid * 7.31 + 2.0);
  float h3 = hash11(cid * 1.93 + 5.0);
  float lobe = h1 < 0.5 ? 0.0 : 3.14159265;
  float near = step(0.9, hash11(cid * 4.41 + 7.0));
  float phi = mix(lobe + (hash11(cid * 9.7 + 3.0) - 0.5) * 2.6, 2.3 + h3 * 0.55, near) + (s.y - 0.5) * 0.16 + uFan3.z * t;
  float rho = (0.08 + 0.92 * pow(h2, 0.85)) * (1.0 + (s.z - 0.5) * 0.12);
  float F = uFan.x * pow(x + 1e-4, uFan.y) + uFan.z * x;
  // 主干从胞体表面发出（半径约 0.3），而不是从一个点
  float r = rho * F + (0.16 + 0.22 * rho) * (1.0 - smoothstep(0.0, 3.0, x)) * (0.5 + 0.5 * smoothstep(0.0, 0.35, x));
  float sw = uFan2.y;
  float wob = sin(x * (0.42 + h3 * 0.6) + h1 * 6.2831 + uTime * 0.18) * 0.07 * x * sw
            + sin(x * 2.1 + s.w * 20.0 + uTime * 0.27) * 0.018 * x * sw;
  float cy = cos(phi), sz = sin(phi);
  float bend = (h3 - 0.5) * 0.35 * x * x / len;
  float y = r * cy * uFan2.z + wob + bend + (uFan3.x * max(cy, 0.0) - uFan3.y * max(-cy, 0.0)) * x * x * 0.035;
  float z = r * sz * uFan2.x + wob * 0.5;
  float plug = uFan3.w * smoothstep(uTEnd - 0.16, uTEnd, t);
  z *= 1.0 - 0.88 * plug;
  y += plug * plug * (s.z - 0.5) * 0.25;
  vec3 p = vec3(x, y, z);
  float yFlat = (h2 * 2.0 - 1.0) * 3.4 + (s.y - 0.5) * 0.25 + sin(x * 0.6 + h3 * 9.0) * 0.08;
  vec3 pf = vec3(x, yFlat + wob * 0.3, (h1 - 0.5) * 6.0);
  return mix(p, pf, uFan2.w * smoothstep(0.0, 0.12, t));
}

vec3 fiberColor(float t, vec4 s){
  float cid = floor(s.x * 72.0);
  float hc = hash11(cid * 5.77 + 9.0);
  vec3 c = mix(uColMain, uColDeep, smoothstep(0.55, 1.0, hc) * 0.65);
  float near = step(0.9, hash11(cid * 4.41 + 7.0));
  c = mix(c, uColCool, near * 0.8) * (1.0 + near * 1.2);
  // 靠近胞体更亮（细胞质丰富），远端渐暗
  c *= (0.45 + 0.85 * exp(-t * 2.6)) * (0.55 + 0.45 * smoothstep(0.0, 0.06, t));
  return c * (0.85 + 0.35 * hash11(s.x * 91.0 + s.y * 17.0));
}
`;

// ───────── B：叙事神经元（胞体分叉 → 有髓轴突 → 交叉通路） ─────────
export const NEURO_B = /* glsl */ `
uniform float uForm;      // 0 分叉, 1 轴突（锥形终末分支）, 2 交叉通路（双曲面）, 3 路径
uniform vec3  uNode;      // 胞体位置
uniform vec3  uTrunk;     // 主干起点
uniform vec4  uSplit;     // x=主干占比, y=下坠组比例, z=尺度, w=上扬尺度
uniform vec4  uBeam;      // x=末端半径, y=长度, z=张开指数, w=最小半径
uniform vec4  uHyper;     // x=半长, y=半径, z=扭转, w=z 压缩
uniform float uLines;
uniform float uXCol;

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
    float a = s.x;
    c2 = N + vec3((1.0 + 1.6 * a + s.w * 0.5) * k, (-4.0 - 1.4 * s.y) * k, ((s.y - 0.5) * 3.2 + (a - 0.5) * 1.6) * k);
  } else {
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

vec3 formB(int k, float t, vec4 s){
  if (k <= 0) return formSplit(t, s);
  if (k == 1) return formBeam(t, s);
  return formHyper(t, s);
}

vec3 formation(float t, vec4 s){
  float f = clamp(uForm, 0.0, 2.0);
  float fi = floor(f);
  float m = f - fi;
  if (m < 0.0005 || fi >= 2.0) return formB(int(fi), t, s);
  float st = clamp((m - s.y * 0.3) / 0.7, 0.0, 1.0);
  st = st * st * (3.0 - 2.0 * st);
  return mix(formB(int(fi), t, s), formB(int(fi) + 1, t, s), st);
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(uColMain, uColDeep, smoothstep(0.25, 0.95, s.w) * 0.8);
  c = mix(c, uColCool, smoothstep(0.6, 1.0, s.y) * 0.45);
  // 主干（多根重叠在同一路径）：只保留少量，避免过曝
  float keep = step(hash11(s.x * 19.0 + s.w * 3.0), 0.06) * 0.9;
  float shared = (1.0 - smoothstep(uSplit.x - 0.02, uSplit.x + 0.02, t)) * step(uForm, 1.999);
  c *= mix(1.0, keep, shared);
  // 交叉通路：两群轴突分别带两种强调色（左右两侧），交叉处偏亮
  float li = floor(s.x * uLines);
  vec3 acc = hash11(li * 13.7 + 3.1) > 0.5 ? uColAccA : uColAccB;
  float endW = clamp(smoothstep(0.44, 0.04, t) * 0.85 + smoothstep(0.56, 0.96, t), 0.0, 1.0);
  vec3 xc = mix(mix(uColMain, uColCore, 0.3), acc * 1.5, endW);
  c = mix(c, xc, uXCol);
  return c * (0.85 + 0.35 * hash11(s.x * 57.0 + s.w * 13.0));
}
`;

// ───────── I：星状神经元（胞体在中心，树突放射状铺开成穹顶） ─────────
export const NEURO_I = /* glsl */ `
uniform vec4 uDome;   // x=内圈极角, y=外圈极角, z=旋涡, w=球半径
uniform float uSpin;
uniform float uRimBias;

vec3 formation(float t, vec4 s){
  float psi = s.x * 6.2831853 + uSpin + (s.z - 0.5) * 0.04;
  float th1 = uDome.y * (0.72 + 0.28 * s.y);
  float th = mix(uDome.x, th1, t);
  float ps = psi + uDome.z * t * (s.w - 0.5);
  vec3 p = vec3(sin(th) * cos(ps), sin(th) * sin(ps), cos(th)) * uDome.w;
  p *= 1.0 + (0.03 / max(uDome.w, 0.3)) * sin(t * 7.0 + s.w * 20.0 + uTime * 0.7) * t;
  return p;
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(mix(uColCore, uColMain, 0.3), uColMain, smoothstep(0.05, 0.45, t));
  c = mix(c, uColDeep, smoothstep(0.5, 1.0, t) * 0.8);
  c = mix(c, uColCool, step(0.7, s.w) * 0.45 * t);
  float bright = 0.75 + 0.5 * hash11(s.x * 211.0 + s.z * 7.0);
  return c * bright * mix(1.1 - 0.3 * t, 0.66 + 0.7 * t, uRimBias);
}
`;

// ───────── L：突触栅栏层（一束束平行于视线的轴突，带突触膨体；电位朝观众传来） ─────────
export const NEURO_L = /* glsl */ `
uniform vec4 uLW;    // x=半高, y=厚度, z=深度, w=长度
uniform vec4 uLW2;   // x=深度抖动, y=竖列数, z=长度随机度, w=亮束比例

vec3 formation(float t, vec4 s){
  float y = (s.x * 2.0 - 1.0) * uLW.x;
  float col = floor(s.y * uLW2.y);
  float x = ((col + 0.5) / uLW2.y - 0.5) * uLW.y + (hash11(s.x * 97.0 + s.y) - 0.5) * 0.03;
  float z0 = uLW.z + (s.z - 0.5) * uLW2.x;
  float len = uLW.w * (1.0 - uLW2.z + uLW2.z * s.w);
  // 轴突并非笔直：轻微的起伏
  float wv = sin(t * 9.0 + s.w * 30.0) * 0.012 * t;
  return vec3(x + wv, y + wv * 0.6, z0 + t * len);
}

vec3 fiberColor(float t, vec4 s){
  float bright = step(1.0 - uLW2.w, hash11(s.x * 53.0 + s.z * 17.0));
  vec3 c = mix(uColMain, uColCore, 0.15 + 0.45 * bright);
  c = mix(c, uColCool, step(0.8, hash11(s.y * 31.0 + s.w * 7.0)) * 0.6);
  float fall = exp(-t * 3.2);
  return c * (0.14 + 1.2 * fall) * (0.35 + 0.9 * bright);
}
`;

// ───────── NET：网络连接（从胞体 A 生长到胞体 B 的轴突，略带弧度与扭曲） ─────────
export const NEURO_NET = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
uniform float uBulge;

vec3 formation(float t, vec4 s){
  vec3 d = aB - aA;
  float L = length(d);
  vec3 dir = d / max(L, 1e-4);
  vec3 up = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 N = normalize(cross(dir, up));
  vec3 Bv = cross(dir, N);
  float ang = s.x * 6.2831853;
  float bulge = sin(3.14159265 * t);
  vec3 off = (cos(ang) * N + sin(ang) * Bv) * L * uBulge * (0.5 + 0.8 * s.y) * bulge;
  vec3 wig = (cos(ang + 1.7) * N + sin(ang + 1.7) * Bv) * L * 0.012 * sin(t * 7.0 + s.z * 20.0) * bulge;
  return mix(aA, aB, t) + off + wig;
}

vec3 fiberColor(float t, vec4 s){
  vec3 c = mix(uColMain, uColCool, smoothstep(0.4, 1.0, s.w) * 0.6);
  c = mix(c, uColCore, smoothstep(0.85, 1.0, s.z) * 0.5);
  return c * (0.75 + 0.5 * hash11(s.x * 77.0 + s.y * 13.0));
}
`;
