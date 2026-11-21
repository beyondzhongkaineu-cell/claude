import * as THREE from 'three';

// 彩虹光泽软管（第七屏的环线）。路径以“屏幕比例”定义，随视口尺寸换算为世界坐标。
// 每个点：[x(0..1 左→右), y(0..1 上→下), z(世界单位)]
const PATH_FRAC = [
  [-0.10, 0.96, -0.6], [0.04, 0.90, -0.3], [0.17, 0.83, 0.0], [0.31, 0.77, 0.25],
  [0.46, 0.745, 0.5], [0.58, 0.79, 0.7], [0.585, 0.885, 0.6], [0.48, 0.945, 0.35],
  [0.33, 0.93, 0.15], [0.21, 0.84, 0.0], [0.155, 0.64, -0.2], [0.155, 0.40, -0.35],
  [0.20, 0.24, -0.3], [0.29, 0.19, -0.15], [0.40, 0.27, 0.05], [0.51, 0.47, 0.25],
  [0.605, 0.69, 0.35], [0.635, 0.735, 0.38], [0.60, 0.55, 0.25], [0.625, 0.43, 0.1],
  [0.69, 0.415, 0.0], [0.76, 0.475, 0.0], [0.86, 0.505, 0.05], [0.95, 0.43, 0.1], [1.12, 0.28, 0.2],
];

export function buildPathCurve(W, H) {
  const pts = PATH_FRAC.map(([fx, fy, z]) => new THREE.Vector3((fx * 2 - 1) * W, (1 - fy * 2) * H, z));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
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
  vec3 col = body * (0.12 + 1.05 * pow(ndv, 1.5));
  col += rim * fres * 0.55;
  vec3 L = normalize(vec3(-0.35, 0.85, 0.55));
  vec3 Hh = normalize(L + V);
  col += uSpec * pow(max(dot(N, Hh), 0.0), 80.0) * 1.0;
  col += uSpec * pow(ndv, 22.0) * 0.3;
  // 生长头部发光
  float head = smoothstep(uProgress - 0.025, uProgress, vU) * step(uProgress, 0.999);
  col += mix(body, uSpec, 0.5) * head * 1.2;
  float tail = smoothstep(uStart, uStart + 0.04, vU);
  gl_FragColor = vec4(col * uOpacity * tail, 1.0);
}
`;

export class Tube {
  constructor() {
    this.uniforms = {
      uBase: { value: new THREE.Color('#a79dda') },
      uRimA: { value: new THREE.Color('#e27dbb') },
      uRimB: { value: new THREE.Color('#2f88ba') },
      uSpec: { value: new THREE.Color('#ffffff') },
      uProgress: { value: 0 },
      uStart: { value: 0 },
      uOpacity: { value: 0 },
      uThick: { value: 1 },
      uR0: { value: 0.05 },
      uTime: { value: 0 },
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
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.curve = null;
  }

  rebuild(W, H) {
    this.curve = buildPathCurve(W, H);
    const geo = new THREE.TubeGeometry(this.curve, 520, this.uniforms.uR0.value, 28, false);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    return this.curve;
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
