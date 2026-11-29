// 后期：体积光束（半分辨率）、泛光、径向体积光、Loyel 渐变蓝色调映射、文字叠加、颗粒、遮幅
import * as THREE from 'three';
import { COMMON, BEAMS } from './glsl.js';

// Loyel 2025 渐变蓝十档（顺序色阶由深到浅全用），暗端接纯黑、亮端接纯白
const STOPS = [
  [0.0, '#000000'], [0.075, '#263B54'], [0.13, '#2B4868'], [0.19, '#2E5076'], [0.27, '#376392'],
  [0.37, '#497DAE'], [0.49, '#6C9AC4'], [0.62, '#9FBDDA'], [0.75, '#CCDBEB'], [0.86, '#E8EEF6'],
  [0.94, '#F4F7FB'], [1.0, '#FFFFFF'],
];
export const PALETTE = Object.fromEntries(STOPS.map(([, h]) => [h, h]));

function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeRamp() {
  const N = 1024;
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    let k = 0;
    while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
    const [t0, h0] = STOPS[k], [t1, h1] = STOPS[k + 1];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const a = hex(h0), b = hex(h1);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * u);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const VS = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function rt(w, h) {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
}

export class Post {
  constructor(renderer, W, H, noise) {
    this.r = renderer;
    this.W = W;
    this.H = H;
    this.scene = rt(W, H);
    this.beam = rt(W >> 1, H >> 1);
    this.half = rt(W >> 1, H >> 1);
    this.god = rt(W >> 1, H >> 1);
    this.down = [];
    this.up = [];
    let w = W >> 1, h = H >> 1;
    for (let i = 0; i < 6; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.down.push(rt(w, h));
      this.up.push(rt(w, h));
    }
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geo, null);
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene();
    this.qscene.add(this.quad);
    this.ramp = makeRamp();

    const beamU = {
      uNoise: { value: noise }, uTime: { value: 0 }, uPx: { value: 1 },
      uBeamO: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      uBeamD: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
      uBeamP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
      uBeamQ: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(5, 0, 0, 0)) },
      uInvProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() }, uBeamVol: { value: 1 }, uRes: { value: new THREE.Vector2(W >> 1, H >> 1) },
    };
    this.beamUniforms = beamU;
    this.mBeam = new THREE.ShaderMaterial({
      uniforms: beamU, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: COMMON + BEAMS + /* glsl */ `
        uniform mat4 uInvProj; uniform mat4 uInvView; uniform vec3 uCamPos; uniform float uBeamVol; uniform vec2 uRes;
        varying vec2 vUv;
        void main(){
          vec2 ndc = vUv * 2.0 - 1.0;
          vec4 pv = uInvProj * vec4(ndc, 1.0, 1.0); pv /= pv.w;
          vec3 rd = normalize((uInvView * vec4(pv.xyz, 0.0)).xyz);
          vec3 ro = uCamPos;
          float jit = hash11(dot(floor(vUv * uRes), vec2(1.0, 157.0)) + uTime * 13.0);
          float acc = 0.0;
          for (int i = 0; i < 4; i++){
            if (uBeamP[i].y <= 0.0001) continue;
            vec3 o = uBeamO[i], d = uBeamD[i];
            vec3 w0 = ro - o;
            float b = dot(rd, d), dd = dot(rd, w0), e = dot(d, w0);
            float den = 1.0 - b * b;
            float tc = den > 1e-5 ? (b * e - dd) / den : 0.0;
            float sinA = sqrt(max(den, 0.03));
            float hw = min(uBeamP[i].x * 3.5 * (1.0 + max(tc, 0.0) * 0.02) / sinA, 45.0);
            float t0 = max(tc - hw, 0.2), t1 = max(tc + hw, 0.2);
            if (t1 <= t0 + 0.01) continue;
            float dt = (t1 - t0) / 14.0;
            float sum = 0.0;
            for (int k = 0; k < 14; k++){
              float t = t0 + (float(k) + jit) * dt;
              vec3 p = ro + rd * t;
              float c = beamCore(i, p);
              if (c < 1e-4) continue;
              float fog = 0.12 + 1.9 * smoothstep(0.32, 0.78, n3(p * 0.07 + vec3(uTime * 0.01, -uTime * 0.025, 0.0)));
              sum += c * fog * beamShadow(i, p);
            }
            acc += sum * dt;
          }
          gl_FragColor = vec4(acc * uBeamVol, 0.0, 0.0, 1.0);
        }`,
    });

    this.mCopyAdd = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uGain: { value: 1 } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tSrc; uniform float uGain; varying vec2 vUv;
        void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).r * uGain, 0.0, 0.0, 1.0); }`,
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.mTextGlow = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uGain: { value: 0 } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tSrc; uniform float uGain; varying vec2 vUv;
        void main(){ vec4 t = texture2D(tSrc, vUv); gl_FragColor = vec4(dot(t.rgb, vec3(0.333)) * t.a * uGain, 0.0, 0.0, 1.0); }`,
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.mPre = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTh: { value: 0.6 }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform float uTh; uniform vec2 uTexel; varying vec2 vUv;
        void main(){
          float c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).r + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).r
                  + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).r + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).r);
          float k = uTh * 0.5;
          float soft = clamp(c - uTh + k, 0.0, 2.0 * k); soft = soft * soft / (4.0 * k + 1e-4);
          float b = max(soft, c - uTh);
          gl_FragColor = vec4(max(b, 0.0), c, 0.0, 1.0);
        }`,
    });
    this.mDown = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VS,
      depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
        void main(){
          vec2 o = uTexel;
          float s = texture2D(tSrc, vUv).r * 4.0;
          s += texture2D(tSrc, vUv + vec2(-o.x, -o.y)).r + texture2D(tSrc, vUv + vec2(o.x, -o.y)).r
             + texture2D(tSrc, vUv + vec2(-o.x, o.y)).r + texture2D(tSrc, vUv + vec2(o.x, o.y)).r;
          gl_FragColor = vec4(s / 8.0, 0.0, 0.0, 1.0);
        }`,
    });
    this.mUp = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 1 } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
        void main(){
          vec2 o = uTexel;
          float s = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).r + texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).r
                  + texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).r + texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).r;
          s += (texture2D(tSrc, vUv + vec2(-o.x, o.y)).r + texture2D(tSrc, vUv + vec2(o.x, o.y)).r
              + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).r + texture2D(tSrc, vUv + vec2(o.x, -o.y)).r) * 2.0;
          gl_FragColor = vec4(s / 12.0 + texture2D(tPrev, vUv).r * uMix, 0.0, 0.0, 1.0);
        }`,
    });
    this.mGod = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uDensity: { value: 0.9 }, uDecay: { value: 0.955 },
        uAspect: { value: W / H } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uSun; uniform float uDensity; uniform float uDecay; varying vec2 vUv;
        void main(){
          vec2 dir = (vUv - uSun) * uDensity / 48.0;
          vec2 uv = vUv; float dec = 1.0; float s = 0.0;
          for (int i = 0; i < 48; i++){ uv -= dir; s += texture2D(tSrc, uv).r * dec; dec *= uDecay; }
          gl_FragColor = vec4(s / 48.0, 0.0, 0.0, 1.0);
        }`,
    });
    this.compU = {
      tScene: { value: this.scene.texture }, tBloom: { value: null }, tGod: { value: this.god.texture },
      tText: { value: null }, tRamp: { value: this.ramp },
      uBloom: { value: 0.8 }, uGod: { value: 0 }, uExposure: { value: 1 }, uFlash: { value: 0 }, uGamma: { value: 1 },
      uVig: { value: 0.6 }, uGrain: { value: 0.012 }, uFade: { value: 1 }, uBox: { value: 0 }, uFrame: { value: 0 },
      uRes: { value: new THREE.Vector2(W, H) }, uTextA: { value: 1 }, uLift: { value: 0 },
    };
    this.mComp = new THREE.ShaderMaterial({
      uniforms: this.compU, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene, tBloom, tGod, tText, tRamp;
        uniform float uBloom, uGod, uExposure, uFlash, uGamma, uVig, uGrain, uFade, uBox, uFrame, uTextA, uLift;
        uniform vec2 uRes;
        varying vec2 vUv;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          float L = texture2D(tScene, vUv).r + texture2D(tBloom, vUv).r * uBloom + texture2D(tGod, vUv).r * uGod;
          L = L * uExposure + uFlash + uLift;
          float x = 1.0 - exp(-max(L, 0.0));
          x = pow(x, uGamma);
          vec3 col = texture2D(tRamp, vec2(clamp(x, 0.0, 1.0) * 0.999 + 0.0005, 0.5)).rgb;
          vec4 tx = texture2D(tText, vUv);
          col = mix(col, tx.rgb, clamp(tx.a * uTextA, 0.0, 1.0));
          vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          float vig = smoothstep(1.35, 0.25, length(q) * (uRes.x > uRes.y ? 1.0 : 1.6));
          col *= mix(1.0, vig, uVig);
          vec2 px = floor(vUv * uRes);
          float g = h12(px + vec2(uFrame * 17.0, uFrame * 31.0)) - 0.5;
          col += g * uGrain * (0.6 + 0.4 * (1.0 - x));
          col += (h12(px * 1.7 + uFrame) - 0.5) / 255.0;
          col *= uFade;
          if (vUv.y < uBox || vUv.y > 1.0 - uBox) col = vec3(0.0);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }`,
    });
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.qscene, this.cam);
  }

  renderBeams(camera, time, vol) {
    const u = this.beamUniforms;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uInvView.value.copy(camera.matrixWorld);
    u.uCamPos.value.copy(camera.position);
    u.uTime.value = time;
    u.uBeamVol.value = vol;
    this.r.setRenderTarget(this.beam);
    this.r.setClearColor(0x000000, 1);
    this.r.clear();
    let any = false;
    for (const p of u.uBeamP.value) if (p.y > 1e-4) any = true;
    if (any && vol > 0) this.pass(this.mBeam, this.beam);
    return any && vol > 0;
  }

  addBeamsToScene(gain) {
    this.mCopyAdd.uniforms.tSrc.value = this.beam.texture;
    this.mCopyAdd.uniforms.uGain.value = gain;
    this.quad.material = this.mCopyAdd;
    this.r.setRenderTarget(this.scene);
    this.r.render(this.qscene, this.cam);
  }

  addTextGlow(tex, gain) {
    if (gain <= 0) return;
    this.mTextGlow.uniforms.tSrc.value = tex;
    this.mTextGlow.uniforms.uGain.value = gain;
    this.quad.material = this.mTextGlow;
    this.r.setRenderTarget(this.scene);
    this.r.render(this.qscene, this.cam);
  }

  finish(opts) {
    const { threshold = 0.55, god = 0, sun = [0.5, 0.5], godDensity = 0.9, godDecay = 0.955 } = opts;
    this.mPre.uniforms.tSrc.value = this.scene.texture;
    this.mPre.uniforms.uTh.value = threshold;
    this.mPre.uniforms.uTexel.value.set(1 / this.W, 1 / this.H);
    this.pass(this.mPre, this.half);
    let src = this.half;
    for (let i = 0; i < this.down.length; i++) {
      this.mDown.uniforms.tSrc.value = src.texture;
      this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.pass(this.mDown, this.down[i]);
      src = this.down[i];
    }
    let prev = this.down[this.down.length - 1];
    for (let i = this.down.length - 2; i >= 0; i--) {
      this.mUp.uniforms.tSrc.value = prev.texture;
      this.mUp.uniforms.tPrev.value = this.down[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
      this.mUp.uniforms.uMix.value = 1.0;
      this.pass(this.mUp, this.up[i]);
      prev = this.up[i];
    }
    this.compU.tBloom.value = prev.texture;
    if (god > 0) {
      this.mGod.uniforms.tSrc.value = this.half.texture;
      this.mGod.uniforms.uSun.value.set(sun[0], sun[1]);
      this.mGod.uniforms.uDensity.value = godDensity;
      this.mGod.uniforms.uDecay.value = godDecay;
      this.pass(this.mGod, this.god);
    }
    this.compU.uGod.value = god;
    for (const k of ['bloom', 'exposure', 'flash', 'gamma', 'vig', 'grain', 'fade', 'box', 'frame', 'textA', 'lift']) {
      const key = 'u' + k[0].toUpperCase() + k.slice(1);
      if (opts[k] !== undefined) this.compU[key].value = opts[k];
    }
    this.compU.tText.value = opts.text;
    this.pass(this.mComp, null);
  }
}
