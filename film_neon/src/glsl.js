// 共享的 GLSL 片段（彩色版：HDR 缓冲存 RGB 线性光）
import * as THREE from 'three';
import { rng } from './util.js';

// 64³ 可平铺的分形值噪声（R 通道），着色器里用三线性采样代替昂贵的解析噪声
export function makeNoise3D(size = 64, seed = 7) {
  const r = rng(seed);
  const lat = (n) => {
    const a = new Float32Array(n * n * n);
    for (let i = 0; i < a.length; i++) a[i] = r();
    return a;
  };
  const octs = [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]];
  const grids = octs.map(([n]) => lat(n));
  const out = new Uint8Array(size * size * size);
  const sm = (t) => t * t * (3 - 2 * t);
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let v = 0;
        octs.forEach(([n, amp], k) => {
          const g = grids[k];
          const fx = (x / size) * n, fy = (y / size) * n, fz = (z / size) * n;
          const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
          const tx = sm(fx - x0), ty = sm(fy - y0), tz = sm(fz - z0);
          const I = (a, b, c) => g[((c % n) * n + (b % n)) * n + (a % n)];
          const l = (a, b, t) => a + (b - a) * t;
          const c00 = l(I(x0, y0, z0), I(x0 + 1, y0, z0), tx);
          const c10 = l(I(x0, y0 + 1, z0), I(x0 + 1, y0 + 1, z0), tx);
          const c01 = l(I(x0, y0, z0 + 1), I(x0 + 1, y0, z0 + 1), tx);
          const c11 = l(I(x0, y0 + 1, z0 + 1), I(x0 + 1, y0 + 1, z0 + 1), tx);
          v += amp * l(l(c00, c10, ty), l(c01, c11, ty), tz);
        });
        out[(z * size + y) * size + x] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
  const tex = new THREE.Data3DTexture(out, size, size, size);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// uRefl：倒影渲染时 > 0.5（镜像后的台面倒影），强度按离台面的高度衰减
export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime;
uniform float uPx;
uniform float uRefl;
uniform float uFloorY;
float n3(vec3 p){ return texture(uNoise, p).r; }
vec3 n3v(vec3 p){ return vec3(n3(p), n3(p + vec3(0.37, 0.11, 0.71)), n3(p + vec3(0.73, 0.53, 0.19))) - 0.5; }
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float reflK(vec3 p){ return uRefl > 0.5 ? 0.3 * exp(-max(p.y - uFloorY, 0.0) * 1.1) : 1.0; }
`;

// 体积光束：最多 4 束。P = (半径, 强度, 阴影量, 叶片旋转)
export const BEAMS = /* glsl */ `
uniform vec3 uBeamO[4];
uniform vec3 uBeamD[4];
uniform vec4 uBeamP[4];
uniform vec4 uBeamQ[4];   // (叶片数, 窗格阴影量, 窗格相位, 闪烁)
uniform vec3 uBeamC;
float beamShadow(int i, vec3 p){
  vec3 d = uBeamD[i];
  vec3 v = p - uBeamO[i];
  float s = max(dot(v, d), 0.01);
  vec3 perp = v - s * d;
  vec3 ax = normalize(cross(d, vec3(0.0, 0.0, 1.0)));
  vec3 ay = cross(d, ax);
  float x = dot(perp, ax), y = dot(perp, ay);
  float phi = atan(y, x);
  float blades = smoothstep(-0.35, 0.35, sin(phi * uBeamQ[i].x + uBeamP[i].w));
  float bars = smoothstep(0.08, 0.22, abs(fract(x / s * 3.2 + uBeamQ[i].z) - 0.5));
  return mix(1.0, blades, uBeamP[i].z) * mix(1.0, bars, uBeamQ[i].y);
}
float beamCore(int i, vec3 p){
  vec3 d = uBeamD[i];
  vec3 v = p - uBeamO[i];
  float s = dot(v, d);
  if (s < 0.0) return 0.0;
  float r = uBeamP[i].x * (1.0 + s * 0.035);
  float d2 = max(dot(v, v) - s * s, 0.0);
  return uBeamP[i].y * exp(-d2 / (r * r) * 2.2) * smoothstep(0.0, 4.0, s) * exp(-s * 0.018) / (1.0 + s * 0.035);
}
float beamLight(vec3 p){
  float l = 0.0;
  for (int i = 0; i < 4; i++){
    if (uBeamP[i].y <= 0.0001) continue;
    l += beamCore(i, p) * beamShadow(i, p);
  }
  return l;
}
`;

// 彩色点光源（四种元素的光照亮周围的尘埃与玻璃）
export const LIGHTS = /* glsl */ `
uniform vec4 uL[6];     // xyz 位置, w 强度
uniform vec3 uLC[6];    // 颜色
vec3 pointLights(vec3 p, float fall){
  vec3 c = vec3(0.0);
  for (int i = 0; i < 6; i++){
    if (uL[i].w <= 0.0001) continue;
    vec3 d = p - uL[i].xyz;
    c += uLC[i] * uL[i].w / (1.0 + dot(d, d) * fall);
  }
  return c;
}
`;

// 透视点精灵尺寸（含景深散景）。返回像素尺寸，iScale 为保持能量的强度系数，bokeh 为散景程度
export const POINTSIZE = /* glsl */ `
uniform float uFocus;
uniform float uCoc;
float pointSize(float worldSize, float z, out float iScale, out float bokeh){
  float px = worldSize * uPx / max(z, 0.05);
  float coc = uCoc * abs(1.0 / uFocus - 1.0 / max(z, 0.05)) * uPx;
  float s = max(max(px, coc), 1.6);
  s = min(s, 56.0);
  float pe = max(px, 0.0);
  iScale = (pe * pe) / (s * s);
  bokeh = smoothstep(4.0, 12.0, coc) * step(px, coc);
  return s;
}
`;

export const POINTFRAG = /* glsl */ `
varying vec3 vC;
varying float vB;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 4.0);
  float disc = smoothstep(1.0, 0.78, sqrt(r2)) * (0.75 + 0.35 * r2) * 0.55;
  float a = mix(g, disc, vB);
  gl_FragColor = vec4(vC * a, 1.0);
}
`;

export const LINEFRAG = /* glsl */ `
varying vec3 vC;
void main(){ gl_FragColor = vec4(vC, 1.0); }
`;

// 可见光波长（nm）→ 线性 RGB（分段近似，380–750 nm，两端衰减）
export const SPECTRUM = /* glsl */ `
vec3 wl2rgb(float w){
  vec3 c;
  if (w < 440.0) c = vec3(-(w - 440.0) / 60.0, 0.0, 1.0);
  else if (w < 490.0) c = vec3(0.0, (w - 440.0) / 50.0, 1.0);
  else if (w < 510.0) c = vec3(0.0, 1.0, -(w - 510.0) / 20.0);
  else if (w < 580.0) c = vec3((w - 510.0) / 70.0, 1.0, 0.0);
  else if (w < 645.0) c = vec3(1.0, -(w - 645.0) / 65.0, 0.0);
  else c = vec3(1.0, 0.0, 0.0);
  float f = w < 420.0 ? 0.3 + 0.7 * (w - 380.0) / 40.0 : (w > 700.0 ? 0.3 + 0.7 * (750.0 - w) / 50.0 : 1.0);
  return max(c, 0.0) * clamp(f, 0.0, 1.0);
}
`;

export function additive(mat) {
  mat.transparent = true;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneFactor;
  return mat;
}

// 变暗混合：dst = dst * (1 - srcAlpha)
export function darken(mat) {
  mat.transparent = true;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.ZeroFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}
