// 后期（彩色版）：体积光束（半分辨率）、泛光、径向体积光、逐通道胶片式色调映射、文字叠加、颗粒、遮幅
// 逐通道 1 − exp(−x) 映射：高亮核心自然泛白（像真实火焰与霓虹在底片上的样子），边缘保留元素本色
import * as THREE from 'three';
import { COMMON, BEAMS } from './glsl.js';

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

const ADD = { depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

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

    const beamU = {
      uNoise: { value: noise }, uTime: { value: 0 }, uPx: { value: 1 }, uRefl: { value: 0 }, uFloorY: { value: 0 },
      uBeamO: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      uBeamD: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
      uBeamP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
      uBeamQ: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(5, 0, 0, 0)) },
      uBeamC: { value: new THREE.Vector3(1, 1, 1) },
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
          gl_FragColor = vec4(uBeamC * acc * uBeamVol, 1.0);
        }`,
    });

    this.mCopyAdd = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uGain: { value: 1 } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tSrc; uniform float uGain; varying vec2 vUv;
        void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uGain, 1.0); }`,
      ...ADD,
    });
    this.mTextGlow = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uGain: { value: 0 } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tSrc; uniform float uGain; varying vec2 vUv;
        void main(){ vec4 t = texture2D(tSrc, vUv); gl_FragColor = vec4(t.rgb * t.rgb * t.a * uGain, 1.0); }`,
      ...ADD,
    });
    this.mPre = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTh: { value: 0.6 }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform float uTh; uniform vec2 uTexel; varying vec2 vUv;
        void main(){
          vec3 c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
                  + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb);
          float l = max(c.r, max(c.g, c.b));
          float k = uTh * 0.5;
          float soft = clamp(l - uTh + k, 0.0, 2.0 * k); soft = soft * soft / (4.0 * k + 1e-4);
          float b = max(soft, l - uTh);
          gl_FragColor = vec4(c * (max(b, 0.0) / max(l, 1e-4)), 1.0);
        }`,
    });
    this.mDown = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VS,
      depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
        void main(){
          vec2 o = uTexel;
          vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
          s += texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb
             + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb;
          gl_FragColor = vec4(s / 8.0, 1.0);
        }`,
    });
    this.mUp = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 1 } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
        void main(){
          vec2 o = uTexel;
          vec3 s = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb
                  + texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb;
          s += (texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb
              + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
          gl_FragColor = vec4(s / 12.0 + texture2D(tPrev, vUv).rgb * uMix, 1.0);
        }`,
    });
    this.mGod = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uDensity: { value: 0.9 }, uDecay: { value: 0.955 } },
      vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uSun; uniform float uDensity; uniform float uDecay; varying vec2 vUv;
        void main(){
          vec2 dir = (vUv - uSun) * uDensity / 48.0;
          vec2 uv = vUv; float dec = 1.0; vec3 s = vec3(0.0);
          for (int i = 0; i < 48; i++){ uv -= dir; s += texture2D(tSrc, uv).rgb * dec; dec *= uDecay; }
          gl_FragColor = vec4(s / 48.0, 1.0);
        }`,
    });
    this.compU = {
      tScene: { value: this.scene.texture }, tBloom: { value: null }, tGod: { value: this.god.texture }, tText: { value: null },
      uBloom: { value: 0.8 }, uGod: { value: 0 }, uExposure: { value: 1 }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Vector3(1, 1, 1) },
      uGamma: { value: 1 }, uVig: { value: 0.6 }, uGrain: { value: 0.012 }, uFade: { value: 1 }, uBox: { value: 0 }, uFrame: { value: 0 },
      uRes: { value: new THREE.Vector2(W, H) }, uTextA: { value: 1 }, uLift: { value: 0 }, uSat: { value: 1.0 },
    };
    this.mComp = new THREE.ShaderMaterial({
      uniforms: this.compU, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene, tBloom, tGod, tText;
        uniform float uBloom, uGod, uExposure, uFlash, uGamma, uVig, uGrain, uFade, uBox, uFrame, uTextA, uLift, uSat;
        uniform vec3 uFlashC;
        uniform vec2 uRes;
        varying vec2 vUv;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec3 L = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom + texture2D(tGod, vUv).rgb * uGod;
          L = L * uExposure + uFlash * uFlashC + uLift;
          L = max(L, 0.0);
          // 饱和度微调（在线性光里做，避免高亮发灰）
          float lum = dot(L, vec3(0.2126, 0.7152, 0.0722));
          L = max(mix(vec3(lum), L, uSat), 0.0);
          vec3 x = 1.0 - exp(-L);
          x = pow(x, vec3(uGamma));
          vec3 col = x;
          vec4 tx = texture2D(tText, vUv);
          col = mix(col, tx.rgb, clamp(tx.a * uTextA, 0.0, 1.0));
          vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          float vig = smoothstep(1.35, 0.25, length(q) * (uRes.x > uRes.y ? 1.0 : 1.6));
          col *= mix(1.0, vig, uVig);
          vec2 px = floor(vUv * uRes);
          float g = h12(px + vec2(uFrame * 17.0, uFrame * 31.0)) - 0.5;
          float xl = max(col.r, max(col.g, col.b));
          col += g * uGrain * (0.6 + 0.4 * (1.0 - xl));
          col += (h12(px * 1.7 + uFrame) - 0.5) / 255.0;
          col *= uFade;
          if (vUv.y < uBox || vUv.y > 1.0 - uBox) col = vec3(0.0);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }`,
    });
  }

  // 把当前场景缓冲整体压暗（交叉淡化用）：dst *= (1 - k)
  dim(k) {
    if (k <= 0) return;
    if (!this.mDim) {
      this.mDim = new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 } }, vertexShader: VS,
        fragmentShader: `uniform float uK; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, uK); }`,
        depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending,
        blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
    }
    this.mDim.uniforms.uK.value = Math.min(1, k);
    this.quad.material = this.mDim;
    this.r.setRenderTarget(this.scene);
    this.r.render(this.qscene, this.cam);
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
    for (const k of ['bloom', 'exposure', 'flash', 'gamma', 'vig', 'grain', 'fade', 'box', 'frame', 'textA', 'lift', 'sat']) {
      const key = 'u' + k[0].toUpperCase() + k.slice(1);
      if (opts[k] !== undefined) this.compU[key].value = opts[k];
    }
    const fc = opts.flashC || [1, 1, 1];
    this.compU.uFlashC.value.set(fc[0], fc[1], fc[2]);
    this.compU.tText.value = opts.text;
    this.pass(this.mComp, null);
  }
}
