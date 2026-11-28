import * as THREE from 'three';
import { Tube } from '../scene/Tube.js';

// 有髓轴突：沿用光纤版软管的路径与“小鼓包长成大环”的形态插值，外观换成髓鞘：
//   结间段（髓鞘包裹、珍珠光泽、细微的螺旋板层纹）+ 郎飞结（收窄的裸露轴膜，Na⁺ 通道簇发光）。
//   放电：每个事件从起点出发，以“每个十六分音符跳过一个结”的速度传播，结点依次闪亮（跳跃式传导）。

const MY_VERT = /* glsl */ `
uniform float uThick;
uniform float uR0;
uniform float uNodes;
varying vec3 vN;
varying vec3 vV;
varying float vU;
varying float vAng;
varying float vNd;
void main(){
  vU = uv.x;
  vAng = uv.y;
  float f = fract(vU * uNodes);
  float nd = min(f, 1.0 - f);                       // 0 = 郎飞结中心，0.5 = 结间段中央
  vNd = nd;
  float narrow = 1.0 - 0.42 * exp(-pow(nd / 0.05, 2.0));   // 结点收窄（30 个结点 × 14 段，结点正好落在顶点上）
  float bulge = 1.0 + 0.07 * smoothstep(0.04, 0.5, nd);
  vec3 center = position - normal * uR0;
  vec3 p = center + normal * uR0 * uThick * narrow * bulge;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vV = normalize(-mv.xyz);
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const MY_FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uRimA;
uniform vec3 uRimB;
uniform vec3 uSpec;
uniform vec3 uSpikeCol;
uniform float uOpacity;
uniform float uTime;
uniform float uHide;
uniform float uNodes;
uniform float uSpikeAge[SPIKE_N];
uniform float uSpikeAmp[SPIKE_N];
uniform float uSpikeSpeed;     // u / 秒
varying vec3 vN;
varying vec3 vV;
varying float vU;
varying float vAng;
varying float vNd;
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);
  float mid = smoothstep(0.06, 0.3, vU) * (1.0 - smoothstep(0.7, 0.88, vU));
  vec3 body = mix(uRimB * 1.35, uBase, mid);
  // 髓鞘：板层螺旋纹 + 珍珠光泽
  float lam = 0.5 + 0.5 * sin((vAng * 3.0 + vU * uNodes * 7.0) * 6.2831853);
  vec3 myelin = mix(body, uSpec, 0.3) * (0.92 + 0.08 * lam);
  float side = N.x * 0.7 + N.y * 0.6 + sin(vU * 14.0 + uTime * 0.5) * 0.2;
  vec3 rim = mix(uRimB, uRimA, smoothstep(-0.6, 0.6, side));
  vec3 col = myelin * (0.24 + 1.3 * pow(ndv, 1.2));
  col += mix(body, rim, 0.6) * fres * 0.5;
  vec3 L = normalize(vec3(-0.35, 0.85, 0.55));
  vec3 Hh = normalize(L + V);
  col += uSpec * pow(max(dot(N, Hh), 0.0), 70.0) * 1.0 + uSpec * pow(max(dot(N, Hh), 0.0), 16.0) * 0.22;
  // 郎飞结：裸露轴膜更暗、边缘一圈 Na⁺ 通道簇微光
  float node = exp(-pow(vNd / 0.025, 2.0));
  col *= 1.0 - node * 0.5;
  col += uRimA * node * 0.25;
  // 跳跃式传导：波前到达某个结点的瞬间，该结点闪亮并衰减
  float ni = floor(vU * uNodes + 0.5) / uNodes;
  float flash = 0.0;
  for (int k = 0; k < SPIKE_N; k++) {
    float age = uSpikeAge[k];
    if (age > 12.0) continue;
    float dt = age - ni / uSpikeSpeed;
    flash += uSpikeAmp[k] * step(0.0, dt) * exp(-dt * 4.0);
  }
  col += uSpikeCol * flash * (node * 3.0 + exp(-pow(vNd / 0.16, 2.0)) * 0.35);
  float hide = uHide * (1.0 - smoothstep(0.36, 0.43, vU));
  gl_FragColor = vec4(col * uOpacity * (1.0 - hide), 1.0);
}
`;

export class MyelinAxon extends Tube {
  constructor({ spikeN = 8, nodes = 30 } = {}) {
    super();
    Object.assign(this.uniforms, {
      uNodes: { value: nodes },
      uSpikeAge: { value: new Float32Array(spikeN).fill(99) },
      uSpikeAmp: { value: new Float32Array(spikeN) },
      uSpikeSpeed: { value: 0.1 },
      uSpikeCol: { value: new THREE.Color('#ffffff') },
    });
    this.material.vertexShader = MY_VERT;
    this.material.fragmentShader = MY_FRAG;
    this.material.defines = { SPIKE_N: spikeN };
    this.material.needsUpdate = true;
  }

  setSpikes(events) {
    const N = this.uniforms.uSpikeAge.value.length;
    for (let k = 0; k < N; k++) {
      const e = events[k];
      this.uniforms.uSpikeAge.value[k] = e ? e.age : 99;
      this.uniforms.uSpikeAmp.value[k] = e ? e.amp : 0;
    }
  }
}
