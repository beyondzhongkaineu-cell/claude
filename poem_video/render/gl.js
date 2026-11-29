// WebGL 背景（水墨山岚）与后期（泛光 + 调色 + 暗角 + 颗粒）
// 山脊函数在 JS 与 GLSL 中逐位一致（同一组常数生成），让 2D 叠层能精确贴在山脊上。

export const LAYERS = [
  { base: 1080, amp: 360, f: [0.0058, 0.0137, 0.031, 0.071], ph: [0.7, 2.1, 4.4, 1.9], par: 0.12, yk: 0.55 },
  { base: 1250, amp: 330, f: [0.0047, 0.0111, 0.027, 0.063], ph: [2.9, 0.4, 1.7, 5.3], par: 0.26, yk: 0.75 },
  { base: 1440, amp: 290, f: [0.0040, 0.0095, 0.023, 0.057], ph: [5.1, 3.3, 0.9, 2.4], par: 0.48, yk: 0.9 },
  { base: 1720, amp: 300, f: [0.0033, 0.0081, 0.019, 0.049], ph: [1.3, 4.8, 2.6, 0.6], par: 0.80, yk: 1.0 },
];

const rf = (u) => 1 - Math.abs(Math.sin(u));
export function ridgeY(i, x, cam, yOff) {
  const L = LAYERS[i];
  const X = x + cam * L.par;
  const a = rf(X * L.f[0] + L.ph[0]);
  return L.base + yOff * L.yk - L.amp * (0.52 * a * Math.sqrt(a) + 0.27 * rf(X * L.f[1] + L.ph[1]) + 0.14 * rf(X * L.f[2] + L.ph[2]) + 0.07 * rf(X * L.f[3] + L.ph[3]));
}

const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

function ridgeGLSL(i) {
  const L = LAYERS[i];
  return `float ridge${i}(float x){ float X = x + uCam*${f(L.par)}; float a = rf(X*${f(L.f[0])}+${f(L.ph[0])});
    return ${f(L.base)} + uYOff*${f(L.yk)} - ${f(L.amp)}*(0.52*a*sqrt(a) + 0.27*rf(X*${f(L.f[1])}+${f(L.ph[1])}) + 0.14*rf(X*${f(L.f[2])}+${f(L.ph[2])}) + 0.07*rf(X*${f(L.f[3])}+${f(L.ph[3])})); }`;
}

const VS = `attribute vec2 aPos; varying vec2 vUv; void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;

// 各层：夜色 / 晨色 / 向下溶入雾的起止距离 / 雾带位置宽度强度 / 山脊轮廓光
const LAYER_STYLE = [
  { n: [0.150, 0.215, 0.300], d: [0.44, 0.42, 0.47], lam: 70, fa: 40, fb: 260, fog: [0.36, 0.46, 0.60], fogA: 0.80, rim: 0.55 },
  { n: [0.095, 0.145, 0.215], d: [0.30, 0.31, 0.37], lam: 80, fa: 50, fb: 280, fog: [0.30, 0.40, 0.53], fogA: 0.78, rim: 0.42 },
  { n: [0.055, 0.090, 0.140], d: [0.18, 0.20, 0.26], lam: 90, fa: 60, fb: 320, fog: [0.24, 0.33, 0.45], fogA: 0.72, rim: 0.32 },
  { n: [0.022, 0.038, 0.062], d: [0.08, 0.09, 0.13], lam: 140, fa: 160, fb: 700, fog: [0.16, 0.23, 0.33], fogA: 0.45, rim: 0.22 },
];

function layerGLSL(i) {
  const S = LAYER_STYLE[i];
  const v3 = (a) => `vec3(${a.map(f).join(',')})`;
  const bloomLayer = i === 1 || i === 2;
  return `
  {
    float h = ridge${i}(p.x);
    float d = y - h;
    // 谷间雾：每层山脚下的发光雾气，先铺在山体后面
    float fogN = fbm4(vec2(p.x*0.0026 - uT*${f(0.022 * (1 + i * 0.5))} + ${f(i * 3.0)}, y*0.0075 + ${f(i * 5.0)}));
    vec3 fogC = mix(${v3(S.fog)}, vec3(1.0,0.84,0.66)*${f(0.62 - i * 0.09)}, uDawn)*(1.0+0.35*uGlow);
    if (d > 0.0) {
      // 皴：自山脊向下的笔触
      float st = noise(vec2(p.x*0.045 + ${f(i * 7.0)} + 0.35*sin(y*0.01), d*0.0075));
      float st2 = noise(vec2(p.x*0.16 + ${f(i * 3.0)}, d*0.012));
      float tex = fbm4(vec2(p.x*0.008 + ${f(i * 13.0)}, d*0.006));
      float dens = mix(${f(i === 3 ? 0.72 : 0.18)}, 1.0, exp(-d/${f(S.lam)}));
      dens *= 0.70 + ${f(i === 3 ? 0.18 : 0.40)}*(st-0.5) + ${f(i === 3 ? 0.10 : 0.25)}*(st2-0.5) + 0.35*(tex-0.5);
      dens = clamp(dens + 0.55*exp(-d/7.0), 0.0, 1.0);
      float fade = 1.0 - smoothstep(${f(S.fa)}, ${f(S.fb)}, d*(0.75+0.5*tex));
      float edge = smoothstep(0.0, 1.4, d);
      vec3 ink = mix(${v3(S.n)}, ${v3(S.d)}, uDawn);
      float a = edge*clamp(dens*fade + 0.10*fade, 0.0, 1.0);
      // 山体本身被雾半掩
      col = mix(col, fogC*0.55 + ink*0.45, edge*fade*0.35);
      col = mix(col, ink, a);
      vec3 rimC = mix(vec3(0.62,0.72,0.86)*0.32, vec3(1.0,0.80,0.50)*0.60, uDawn);
      col += rimC*exp(-d/4.0)*edge*${f(S.rim)}*(1.0+uGlow);
      ${bloomLayer ? `
      if (uBloomHill > 0.001 && d > 4.0 && d < 300.0) {
        vec2 g = floor(p/10.0);
        vec2 r2 = vec2(hash(g+${f(i * 3.1)}), hash(g+${f(17.0 + i)}));
        vec2 cp = (g + 0.2 + 0.6*r2)*10.0;
        float dd = length(p-cp);
        float on = step(hash(g*1.7+${f(i * 1.0)}), 0.55*uBloomHill*exp(-d/120.0)*(0.5+1.0*tex));
        float dotv = smoothstep(3.4, 1.4, dd)*on;
        vec3 pc = mix(vec3(0.96,0.74,0.79), vec3(1.0,0.92,0.93), hash(g+3.3));
        col = mix(col, pc*(0.8+0.2*uBright), dotv*0.92*fade);
        col += vec3(0.55,0.30,0.36)*smoothstep(10.0,0.0,dd)*on*0.14*fade;
      }` : ''}
    }
    // 雾带浮在山前：山脚处最浓
    float band = smoothstep(${f(S.fa * 0.5)}, ${f(S.fb * 0.75)}, d) * (1.0 - smoothstep(${f(S.fb * 0.9)}, ${f(S.fb * 1.6)}, d));
    float wisp = smoothstep(0.30, 0.78, fogN);
    col = mix(col, fogC, band*wisp*${f(S.fogA)}*uMist);
    col += fogC*0.06*band*uMist;
  }`;
}

const FS_BG = `
precision highp float;
varying vec2 vUv;
uniform float uT, uCam, uYOff, uDawn, uSmoke, uCleanse, uBloomHill, uBright, uGlow, uMist;
uniform vec3 uMoon; uniform vec3 uSun;
const vec2 RES = vec2(1080.0, 1920.0);
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float noise(vec2 p){ vec2 i = floor(p), fr = fract(p); vec2 u = fr*fr*(3.0-2.0*fr);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), u.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), u.x), u.y); }
float fbm4(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a*noise(p); p = p*2.02+vec2(11.3,7.7); a *= 0.5; } return v; }
float rf(float u){ return 1.0-abs(sin(u)); }
${[0, 1, 2, 3].map(ridgeGLSL).join('\n')}
void main(){
  vec2 p = vec2(vUv.x, 1.0-vUv.y)*RES;
  float y = p.y;
  float sy = clamp(y/1500.0, 0.0, 1.0);
  vec3 nTop = vec3(0.030,0.048,0.078), nMid = vec3(0.085,0.135,0.205), nHor = vec3(0.215,0.305,0.420);
  vec3 dTop = vec3(0.110,0.180,0.270), dMid = vec3(0.27,0.36,0.48), dHor = vec3(0.86,0.62,0.44);
  vec3 skyN = mix(nTop, nMid, smoothstep(0.0,0.55,sy)); skyN = mix(skyN, nHor, smoothstep(0.42,1.0,sy));
  vec3 skyD = mix(dTop, dMid, smoothstep(0.0,0.6,sy)); skyD = mix(skyD, dHor, smoothstep(0.45,1.0,sy));
  vec3 col = mix(skyN, skyD, uDawn);
  // 星
  vec2 sg = floor(p/3.0); float sh = hash(sg);
  float st = step(0.9972, sh)*smoothstep(1150.0, 250.0, y)*(0.55+0.45*sin(uT*2.3+sh*91.0));
  col += vec3(0.80,0.86,1.0)*st*(1.0-uDawn)*0.9;
  // 高空薄云
  float cl = fbm4(vec2(p.x*0.0024 + uT*0.011, p.y*0.0058));
  col = mix(col, mix(vec3(0.22,0.31,0.43), vec3(1.0,0.90,0.80), uDawn), smoothstep(0.45,0.85,cl)*0.28*smoothstep(1300.0,450.0,y));
  // 月
  { vec2 d = p-uMoon.xy; float r = length(d); float disc = smoothstep(73.0, 70.0, r);
    float tx = 0.90 + 0.10*fbm4(d*0.045+3.0);
    col = mix(col, vec3(0.985,0.965,0.905)*tx, disc*uMoon.z);
    col += vec3(0.70,0.78,0.90)*(exp(-r/240.0)*0.34 + exp(-r/75.0)*0.26)*uMoon.z*(1.0-disc); }
  // 日
  { vec2 d = p-uSun.xy; float r = length(d); float disc = smoothstep(96.0, 91.0, r);
    col = mix(col, vec3(1.0,0.93,0.80), disc*uSun.z*0.95);
    col += vec3(1.0,0.74,0.46)*(exp(-r/380.0)*0.30 + exp(-r/120.0)*0.28)*uSun.z;
    float ang = atan(d.y, d.x);
    float rays = pow(noise(vec2(ang*13.0, uT*0.12)), 4.0)*exp(-r/760.0);
    col += vec3(1.0,0.84,0.60)*rays*0.32*uSun.z; }
  ${[0, 1, 2, 3].map(layerGLSL).join('\n')}
  // 病气（迷疴）与“妙手”涤荡
  if (uSmoke > 0.001) {
    vec2 c = vec2(400.0, 960.0);
    vec2 q = (p-c)/vec2(600.0, 760.0);
    float mask = exp(-dot(q,q)*1.3);
    vec2 w = vec2(fbm4(p*0.0030 + vec2(0.0, uT*0.07)), fbm4(p*0.0030 + vec2(5.2,1.3) - vec2(uT*0.05, 0.0)));
    float s = fbm4(p*0.0042 + 2.3*w + vec2(0.0, uT*0.10));
    float sm = smoothstep(0.34, 0.70, s)*mask*uSmoke;
    vec2 a0 = vec2(60.0, 1400.0), a1 = vec2(740.0, 500.0);
    vec2 dir = normalize(a1-a0); float len = length(a1-a0);
    float v = dot(p-a0, dir)/len + 0.16*(s-0.5);
    float front = uCleanse*1.4 - 0.2;
    float cleansed = smoothstep(front+0.07, front-0.07, v);
    vec3 dark = vec3(0.018,0.026,0.040);
    vec3 cloud = vec3(0.84,0.88,0.94);
    col = mix(col, dark, sm*0.90*(1.0-cleansed));
    col = mix(col, cloud, sm*0.78*cleansed);
    col += vec3(1.0,0.80,0.42)*exp(-abs(v-front)*12.0)*sm*0.35*step(0.001, uCleanse)*(1.0-smoothstep(1.0,1.2,front));
  }
  col *= uBright;
  gl_FragColor = vec4(col, 1.0);
}`;

const FS_EXTRACT = `precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThr;
void main(){ vec2 uv = vec2(vUv.x, 1.0-vUv.y);
  vec3 c = texture2D(uTex, uv+uTexel*vec2(-1.0,-1.0)).rgb + texture2D(uTex, uv+uTexel*vec2(1.0,-1.0)).rgb
         + texture2D(uTex, uv+uTexel*vec2(-1.0,1.0)).rgb + texture2D(uTex, uv+uTexel*vec2(1.0,1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThr, uThr+0.35, l);
  gl_FragColor = vec4(c*k, 1.0); }`;

const FS_BLUR = `precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform vec2 uDir;
void main(){ vec3 s = texture2D(uTex, vUv).rgb*0.2270;
  s += (texture2D(uTex, vUv+uDir*1.3846).rgb + texture2D(uTex, vUv-uDir*1.3846).rgb)*0.3162;
  s += (texture2D(uTex, vUv+uDir*3.2308).rgb + texture2D(uTex, vUv-uDir*3.2308).rgb)*0.0703;
  gl_FragColor = vec4(s, 1.0); }`;

const FS_COMP = `precision highp float; varying vec2 vUv; uniform sampler2D uBase, uB1, uB2; uniform float uT, uBloom, uGrain, uFadeBlack;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec2 uv = vec2(vUv.x, 1.0-vUv.y);
  vec3 c = texture2D(uBase, uv).rgb;
  vec3 b = texture2D(uB1, vUv).rgb*0.65 + texture2D(uB2, vUv).rgb*0.55;
  c += b*uBloom;
  // 轻微 S 曲线与暗部偏蓝
  c = c/(1.0+0.10*c);
  c = mix(c, c*c*(3.0-2.0*c), 0.18);
  c += vec3(0.004, 0.008, 0.016)*(1.0-c);
  vec2 q = vUv-0.5; q.x *= 0.5625;
  float vig = 1.0 - 0.42*pow(length(q)*1.55, 2.4);
  c *= clamp(vig, 0.0, 1.0);
  float g = hash(gl_FragCoord.xy + fract(uT*7.13)*311.0) - 0.5;
  c += g*uGrain;
  c *= 1.0-uFadeBlack;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    console.error(src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
    throw new Error('shader: ' + log);
  }
  return s;
}
function program(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}
function quad(gl) {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}
function target(gl, w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

export class Background {
  constructor(scale = 0.5) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(1080 * scale);
    this.canvas.height = Math.round(1920 * scale);
    const gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.prog = program(gl, FS_BG);
    quad(gl);
  }
  draw(U) {
    const gl = this.gl, { p, u } = this.prog;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(p);
    for (const k of ['uT', 'uCam', 'uYOff', 'uDawn', 'uSmoke', 'uCleanse', 'uBloomHill', 'uBright', 'uGlow', 'uMist'])
      gl.uniform1f(u[k], U[k] ?? 0);
    gl.uniform3fv(u.uMoon, U.uMoon);
    gl.uniform3fv(u.uSun, U.uSun);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}

export class Post {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    this.gl = gl;
    this.canvas = canvas;
    quad(gl);
    this.pX = program(gl, FS_EXTRACT);
    this.pB = program(gl, FS_BLUR);
    this.pC = program(gl, FS_COMP);
    this.base = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.base);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.a1 = target(gl, 270, 480); this.b1 = target(gl, 270, 480);
    this.a2 = target(gl, 135, 240); this.b2 = target(gl, 135, 240);
  }
  run(src, P) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.base);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const pass = (prog, fbo, w, h, setup) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog.p);
      setup(prog.u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const bindTex = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
    // 亮部提取 → 两级模糊
    pass(this.pX, this.a1.fb, 270, 480, (u) => { bindTex(0, this.base); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uTexel, 1 / 1080, 1 / 1920); gl.uniform1f(u.uThr, P.thr); });
    for (let it = 0; it < 2; it++) {
      pass(this.pB, this.b1.fb, 270, 480, (u) => { bindTex(0, this.a1.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, 1 / 270, 0); });
      pass(this.pB, this.a1.fb, 270, 480, (u) => { bindTex(0, this.b1.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, 0, 1 / 480); });
    }
    pass(this.pB, this.a2.fb, 135, 240, (u) => { bindTex(0, this.a1.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, 1 / 135, 0); });
    for (let it = 0; it < 3; it++) {
      pass(this.pB, this.b2.fb, 135, 240, (u) => { bindTex(0, this.a2.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, 0, 1 / 240); });
      pass(this.pB, this.a2.fb, 135, 240, (u) => { bindTex(0, this.b2.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, 1 / 135, 0); });
    }
    pass(this.pC, null, 1080, 1920, (u) => {
      bindTex(0, this.base); gl.uniform1i(u.uBase, 0);
      bindTex(1, this.a1.tex); gl.uniform1i(u.uB1, 1);
      bindTex(2, this.a2.tex); gl.uniform1i(u.uB2, 2);
      gl.uniform1f(u.uT, P.t); gl.uniform1f(u.uBloom, P.bloom); gl.uniform1f(u.uGrain, P.grain); gl.uniform1f(u.uFadeBlack, P.fadeBlack);
    });
    gl.activeTexture(gl.TEXTURE0);
  }
}
