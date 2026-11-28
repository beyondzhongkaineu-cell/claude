import * as THREE from 'three';

// 彩虹光泽软管（第七屏的环线）。
// 与原视频一致：整条线一次性出现（由上一屏的光带收成一根细线），然后左侧的环从一个小鼓包“长大”成大环。
// 实现：两组控制点（FLAT 小鼓包形态 / FULL 完整形态）按 morph 插值，CPU 端按平行传输标架重建管体网格（仅在 morph 变化时）。
// 控制点取自原视频 16.3 s 与 17.0 s 的逐帧描点（屏幕比例：x 左→右，y 上→下），z 为世界单位深度。

// 视频描点用的裁切框 → 网页区域比例的换算
const cx = (x) => 0.0194 + 0.9626 * x;
const cy = (y) => 0.0193 + 0.9614 * y;

// 17.0 s：完整形态（左侧入线 → 底部椭圆 → 大环 → 斜线下行到 V 形弯 → 右侧波浪出画）
const FULL = [
  [-0.06, 0.78, -0.6], [0.0, 0.76, -0.45], [0.1, 0.72, -0.3], [0.2, 0.67, -0.1], [0.3, 0.645, 0.05],
  [0.45, 0.645, 0.15], [0.55, 0.675, 0.2], [0.575, 0.71, 0.25], [0.55, 0.755, 0.32], [0.45, 0.78, 0.36],
  [0.33, 0.775, 0.36], [0.22, 0.74, 0.32], [0.16, 0.64, 0.26], [0.135, 0.47, 0.18], [0.15, 0.32, 0.1],
  [0.2, 0.235, 0.06], [0.27, 0.24, 0.1], [0.38, 0.34, 0.22], [0.48, 0.46, 0.34], [0.555, 0.575, 0.46],
  [0.595, 0.685, 0.55], [0.575, 0.6, 0.48], [0.575, 0.5, 0.4], [0.61, 0.455, 0.32], [0.69, 0.465, 0.22],
  [0.77, 0.49, 0.12], [0.84, 0.5, 0.02], [0.9, 0.48, -0.08], [0.96, 0.43, -0.2], [1.06, 0.33, -0.4],
];
// 16.05 s：刚由光带收成的细线，只有一个小小的环形鼓包
const FLAT = [
  [-0.06, 0.711, -0.2], [0.0, 0.693, -0.15], [0.1, 0.66, -0.1], [0.2, 0.628, -0.05], [0.28, 0.603, 0.0],
  [0.33, 0.592, 0.02], [0.36, 0.589, 0.04], [0.365, 0.591, 0.05], [0.355, 0.595, 0.06], [0.335, 0.599, 0.06],
  [0.315, 0.6, 0.06], [0.305, 0.597, 0.05], [0.3, 0.587, 0.05], [0.305, 0.562, 0.04], [0.315, 0.542, 0.03],
  [0.335, 0.521, 0.02], [0.37, 0.51, 0.02], [0.43, 0.504, 0.03], [0.5, 0.501, 0.05], [0.55, 0.503, 0.07],
  [0.575, 0.505, 0.08], [0.59, 0.491, 0.07], [0.6, 0.476, 0.06], [0.63, 0.453, 0.05], [0.69, 0.432, 0.03],
  [0.77, 0.41, 0.0], [0.84, 0.395, -0.03], [0.9, 0.373, -0.06], [0.96, 0.349, -0.1], [1.06, 0.309, -0.2],
];

function toCurve(list, W, H) {
  const pts = list.map(([fx, fy, z]) => new THREE.Vector3((cx(fx) * 2 - 1) * W, (1 - cy(fy) * 2) * H, z));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
}

export function buildPathCurve(W, H) {
  return toCurve(FULL, W, H);
}

const VERT = /* glsl */ `
uniform float uThick;
uniform float uR0;
varying vec3 vN;
varying vec3 vV;
varying float vU;
varying vec3 vWN;
void main(){
  vU = uv.x;
  vec3 center = position - normal * uR0;
  vec3 p = center + normal * uR0 * uThick;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vV = normalize(-mv.xyz);
  vN = normalize(normalMatrix * normal);
  vWN = normal;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uRimA;
uniform vec3 uRimB;
uniform vec3 uSpec;
uniform float uProgress;
uniform float uStart;
uniform float uOpacity;
uniform float uTime;
uniform float uHide;
varying vec3 vN;
varying vec3 vV;
varying float vU;
varying vec3 vWN;
void main(){
  if (vU > uProgress || vU < uStart) discard;
  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);
  // 沿管长的色彩：两端偏冷色，中段为主色
  float mid = smoothstep(0.06, 0.3, vU) * (1.0 - smoothstep(0.7, 0.88, vU));
  vec3 body = mix(uRimB * 1.45, uBase, mid);
  float side = N.x * 0.7 + N.y * 0.6 + sin(vU * 14.0 + uTime * 0.5) * 0.2;
  vec3 rim = mix(uRimB, uRimA, smoothstep(-0.6, 0.6, side));
  // 管体：丁香白的漫反射 + 边缘少量彩色菲涅尔（原视频的粉/蓝只出现在边缘）
  vec3 col = mix(body, uSpec, 0.22) * (0.26 + 1.35 * pow(ndv, 1.2));
  col += mix(body, rim, 0.6) * fres * 0.5;
  vec3 L = normalize(vec3(-0.35, 0.85, 0.55));
  vec3 Hh = normalize(L + V);
  col += uSpec * pow(max(dot(N, Hh), 0.0), 80.0) * 1.0 + uSpec * pow(max(dot(N, Hh), 0.0), 18.0) * 0.25;
  col += uSpec * pow(ndv, 22.0) * 0.3;
  // 生长头部发光
  float head = smoothstep(uProgress - 0.025, uProgress, vU) * step(uProgress, 0.999);
  col += mix(body, uSpec, 0.5) * head * 1.2;
  float tail = smoothstep(uStart, uStart + 0.04, vU);
  // 镜头推近 V 形弯时，隐去左下的入线与底部椭圆（原视频此时画面左下为黑）
  float hide = uHide * (1.0 - smoothstep(0.36, 0.43, vU));
  gl_FragColor = vec4(col * uOpacity * tail * (1.0 - hide), 1.0);
}
`;

const SEG = 420;   // 沿管长的段数
const RAD = 22;   // 截面边数

export class Tube {
  constructor() {
    this.uniforms = {
      uBase: { value: new THREE.Color('#a79dda') },
      uRimA: { value: new THREE.Color('#e27dbb') },
      uRimB: { value: new THREE.Color('#2f88ba') },
      uSpec: { value: new THREE.Color('#ffffff') },
      uProgress: { value: 1 },
      uStart: { value: 0 },
      uOpacity: { value: 0 },
      uThick: { value: 1 },
      uR0: { value: 0.075 },
      uTime: { value: 0 },
      uHide: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.FrontSide,
      transparent: true,
      depthTest: true,
      depthWrite: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });

    // 固定拓扑的网格：位置与法线每次 morph 时重写
    const nV = (SEG + 1) * (RAD + 1);
    this.pos = new Float32Array(nV * 3);
    this.nrm = new Float32Array(nV * 3);
    const uv = new Float32Array(nV * 2);
    const idx = new Uint32Array(SEG * RAD * 6);
    let k = 0;
    for (let i = 0; i <= SEG; i++) {
      for (let j = 0; j <= RAD; j++) { uv[k++] = i / SEG; uv[k++] = j / RAD; }
    }
    k = 0;
    for (let i = 0; i < SEG; i++) {
      for (let j = 0; j < RAD; j++) {
        const a = i * (RAD + 1) + j, b = (i + 1) * (RAD + 1) + j;
        idx[k++] = a; idx[k++] = b; idx[k++] = a + 1;
        idx[k++] = b; idx[k++] = b + 1; idx[k++] = a + 1;
      }
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.nrmAttr = new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('normal', this.nrmAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;

    this.F = new Float32Array((SEG + 1) * 3);   // FLAT 采样
    this.G = new Float32Array((SEG + 1) * 3);   // FULL 采样
    this.C = new Float32Array((SEG + 1) * 3);   // 当前中心线
    this.morph = -1;
    this.curve = null;
  }

  rebuild(W, H) {
    const flat = toCurve(FLAT, W, H), full = toCurve(FULL, W, H);
    this.curve = full;
    const v = new THREE.Vector3();
    for (let i = 0; i <= SEG; i++) {
      flat.getPoint(i / SEG, v); this.F.set([v.x, v.y, v.z], i * 3);
      full.getPoint(i / SEG, v); this.G.set([v.x, v.y, v.z], i * 3);
    }
    const m = this.morph < 0 ? 1 : this.morph;
    this.morph = -1;
    this.setMorph(m);
    return full;
  }

  // m：0 = 小鼓包细线，1 = 完整大环
  setMorph(m) {
    m = Math.max(0, Math.min(1, m));
    if (Math.abs(m - this.morph) < 1e-4) return;
    this.morph = m;
    const { F, G, C, pos, nrm } = this;
    const n = SEG + 1;
    for (let i = 0; i < n * 3; i++) C[i] = F[i] + (G[i] - F[i]) * m;
    const r0 = this.uniforms.uR0.value;
    // 平行传输标架
    let nx = 0, ny = 0, nz = 1;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1) * 3, i1 = Math.min(n - 1, i + 1) * 3;
      let tx = C[i1] - C[i0], ty = C[i1 + 1] - C[i0 + 1], tz = C[i1 + 2] - C[i0 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      if (i === 0) {
        // 初始法线：与切线最不平行的轴叉乘
        const ax = Math.abs(tx) < 0.6 ? 1 : 0, ay = ax ? 0 : 1;
        nx = ty * 0 - tz * ay; ny = tz * ax - tx * 0; nz = tx * ay - ty * ax;
      }
      const d = nx * tx + ny * ty + nz * tz;
      nx -= tx * d; ny -= ty * d; nz -= tz * d;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const px = C[i * 3], py = C[i * 3 + 1], pz = C[i * 3 + 2];
      for (let j = 0; j <= RAD; j++) {
        const th = (j / RAD) * Math.PI * 2;
        const c = Math.cos(th), s = Math.sin(th);
        const ox = c * nx + s * bx, oy = c * ny + s * by, oz = c * nz + s * bz;
        nrm[k] = ox; nrm[k + 1] = oy; nrm[k + 2] = oz;
        pos[k] = px + ox * r0; pos[k + 1] = py + oy * r0; pos[k + 2] = pz + oz * r0;
        k += 3;
      }
    }
    this.posAttr.needsUpdate = true;
    this.nrmAttr.needsUpdate = true;
  }

  samplePath(n = 64) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(this.curve.getPointAt(i / (n - 1)));
    return out;
  }

  setPalette(p) {
    this.uniforms.uBase.value.copy(p.base);
    this.uniforms.uRimA.value.copy(p.rimA);
    this.uniforms.uRimB.value.copy(p.rimB);
    this.uniforms.uSpec.value.copy(p.spec);
  }
}
