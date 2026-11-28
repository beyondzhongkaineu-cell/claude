import * as THREE from 'three';
import { mulberry32 } from './FiberSystem.js';

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec2  uRes;
uniform float uPR;
uniform float uFocus;
uniform float uDof;
uniform float uMaxCoc;
uniform float uSize;
uniform float uOpacity;
uniform vec3  uDrift;       // 每秒漂移
uniform vec3  uScrollOff;   // 随滚动的偏移
uniform vec3  uBox;         // 循环包围盒半尺寸
uniform float uTwinkle;
uniform float uAudio;
uniform vec3  uColA;
uniform vec3  uColB;
uniform vec3  uColC;
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
void main(){
  vec3 p = position + uDrift * uTime * (0.5 + aSeed.x) + uScrollOff * (0.6 + aSeed.y * 0.8);
  // 包围盒内循环
  p = mod(p + uBox, uBox * 2.0) - uBox;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float base = uSize * uPR * (0.35 + aSeed.z * aSeed.z * 1.6);
  float coc = uDof * abs(depth - uFocus) / max(depth, 0.2) * uRes.y * 0.018;
  coc = min(coc, uMaxCoc * uPR);
  float size = base + coc;
  gl_PointSize = size;
  vSoft = clamp(coc / (base * 1.5), 0.0, 1.0);
  float tw = mix(1.0, 0.45 + 0.55 * sin(uTime * (0.8 + aSeed.w * 2.5) + aSeed.x * 50.0), uTwinkle);
  float nearF = smoothstep(0.6, 1.6, depth);
  vAlpha = uOpacity * tw * nearF * pow(base / size, 1.25) * (1.0 + uAudio * 0.5);
  float k = aSeed.w;
  vColor = k < 0.45 ? uColA : (k < 0.8 ? uColB : uColC);
}
`;

const FRAG = /* glsl */ `
varying vec3  vColor;
varying float vAlpha;
varying float vSoft;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float core = exp(-r * r * 7.0);
  // 散景盘：边缘略亮
  float disc = smoothstep(1.0, 0.86, r) * (0.7 + 0.3 * smoothstep(0.5, 0.92, r));
  float prof = mix(core, disc * 0.55, vSoft);
  gl_FragColor = vec4(vColor * vAlpha * prof, 1.0);
}
`;

export class Particles {
  constructor({ count, box, seed = 7, sizeRange = 1, distribution = null }) {
    const rand = mulberry32(seed);
    const pos = new Float32Array(count * 3);
    const sd = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const p = distribution ? distribution(i, rand) : [(rand() * 2 - 1) * box.x, (rand() * 2 - 1) * box.y, (rand() * 2 - 1) * box.z];
      pos.set(p, i * 3);
      sd.set([rand(), rand(), rand() * sizeRange, rand()], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
    this.uniforms = {
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uPR: { value: 1 },
      uFocus: { value: 10 },
      uDof: { value: 1 },
      uMaxCoc: { value: 120 },
      uSize: { value: 3 },
      uOpacity: { value: 1 },
      uDrift: { value: new THREE.Vector3() },
      uScrollOff: { value: new THREE.Vector3() },
      uBox: { value: box.clone() },
      uTwinkle: { value: 0.5 },
      uAudio: { value: 0 },
      uColA: { value: new THREE.Color('#a58bff') },
      uColB: { value: new THREE.Color('#6f4bea') },
      uColC: { value: new THREE.Color('#5263f0') },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }
}

// 发光节点 / 光晕 / 圆环：屏幕朝向的方片
const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
uniform float uScale;
uniform float uSquash;
void main(){
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uScale * vec2(1.0, uSquash);
  gl_Position = projectionMatrix * mv;
}
`;
const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uOpacity;
uniform float uMode;   // 0 节点珠, 1 圆环, 2 柔光, 3 玻璃球, 4 神经元胞体
uniform float uRing;   // 圆环半径
uniform float uWidth;
uniform float uFlash;  // 胞体放电闪光（神经元版）
void main(){
  float r = length(vUv);
  vec3 c;
  float a;
  if (uMode < 0.5) {
    float core = smoothstep(0.16, 0.10, r);
    float rim = exp(-pow((r - 0.16) * 30.0, 2.0)) * 0.8;
    float halo = exp(-r * 5.5) * 0.9;
    c = mix(uColor2, uColor, core) * (core * 2.2 + rim * 1.4) + uColor2 * halo;
    a = 1.0;
  } else if (uMode < 1.5) {
    float ring = exp(-pow((r - uRing) / uWidth, 2.0));
    float ang = atan(vUv.y, vUv.x);
    float var = 0.55 + 0.45 * sin(ang * 3.0 + 1.3) * sin(ang * 2.0 - 0.4);
    c = mix(uColor2, uColor, var) * ring * var;
    a = 1.0;
  } else if (uMode < 2.5) {
    float g = exp(-r * r * 3.5);
    c = uColor * g;
    a = 1.0;
  } else if (uMode > 3.5) {
    // 神经元胞体：略不规则的轮廓 + 膜边缘 + 较暗的细胞核 + 亮的核仁 + 外晕；放电时整体闪亮
    float ang = atan(vUv.y, vUv.x);
    float edgeR = 0.5 * (1.0 + 0.08 * cos(3.0 * ang + 0.6) + 0.04 * cos(5.0 * ang - 1.1));
    float body = smoothstep(edgeR, edgeR - 0.06, r);
    float rim = exp(-pow((r - edgeR + 0.025) / 0.04, 2.0));
    float nuc = smoothstep(0.24, 0.17, length(vUv - vec2(0.06, 0.04)));
    float nucleolus = exp(-pow(length(vUv - vec2(0.1, 0.08)) / 0.05, 2.0));
    float win = smoothstep(1.0, 0.55, r);                       // 方片边缘归零，避免出现方形轮廓
    float halo = exp(-r * 4.0) * 0.6 * win;
    vec3 cyto = uColor2 * (0.3 + 0.28 * (1.0 - r / edgeR));
    c = cyto * body * (1.0 - nuc * 0.6) + uColor2 * rim * 0.75 + uColor * nucleolus * 0.75 * body + uColor2 * halo * 0.4;
    c += uColor * uFlash * (body * 0.55 + rim * 0.7 + halo * 1.1);
    a = 1.0;
  } else {
    // 玻璃球：圆周边缘光，下方月牙最亮，上方一道淡弧，内部极暗的体积
    float edge = exp(-pow((r - uRing) / uWidth, 2.0));
    float ang = atan(vUv.y, vUv.x);
    float bottom = pow(max(0.0, -sin(ang)), 2.2);
    float sides = pow(abs(cos(ang)), 3.0) * 0.75;
    float top = pow(max(0.0, sin(ang)), 6.0) * 0.3;
    float body = smoothstep(uRing, uRing * 0.2, r) * 0.05;
    c = uColor * edge * (bottom * 1.0 + sides + top + 0.08) + uColor2 * body;
    a = 1.0;
  }
  gl_FragColor = vec4(c * uOpacity, a);
}
`;

export class GlowSprite {
  constructor({ mode = 0, size = 1, color = '#ffffff', color2 = '#a58bff', ring = 0.8, width = 0.06 }) {
    this.uniforms = {
      uColor: { value: new THREE.Color(color) },
      uColor2: { value: new THREE.Color(color2) },
      uOpacity: { value: 0 },
      uMode: { value: mode },
      uRing: { value: ring },
      uWidth: { value: width },
      uScale: { value: size },
      uSquash: { value: 1 },
      uFlash: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
  }
}
