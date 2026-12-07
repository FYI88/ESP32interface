/* ==========================================================================
   Smart Motor Guardian — moteur 3D (WebGL 2)
   Porté de smg-3d-lab.html. La scène n'a plus de simulation propre :
   elle affiche ce que app.js lui transmet via set().
   API : const s = SMG3D.create(canvas) -> null si WebGL 2 indisponible.
   ========================================================================== */
(() => {
  'use strict';

  function create(cv, opts = {}) {
    const gl = cv.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) return null;

    const { sin, cos, PI, min, max, tan } = Math;

    /* ---------- environnement : éclairage de laboratoire ---------- */
    const hx = (s) => [1, 3, 5].map((i) => Math.pow(parseInt(s.substr(i, 2), 16) / 255, 2.2));
    const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    const SUN_S = nrm([0.5, 0.8, 0.4]);
    const ENV = {
      zen: hx('#0b0f13'), mid: hx('#151b22'), hor: hx('#28303a'), sunCol: [1.5, 1.45, 1.35],
      skyAmb: hx('#6a7a90'), gndAmb: hx('#161a20'), cLit: [1, 1, 1], cShd: [0.3, 0.3, 0.3],
      glow: [0, 0, 0], stars: 0, exp: 1, sun: SUN_S, L: SUN_S,
    };

    /* ---------- maths ---------- */
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const persp = (fv, a, n, f) => { const q = 1 / tan(fv / 2); return [q / a, 0, 0, 0, 0, q, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; };
    const look = (e, t) => { const z = nrm(sub(e, t)), x = nrm(cr([0, 1, 0], z)), y = cr(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; };
    const mul = (a, b) => { const o = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };

    /* ---------- shaders (inchangés, à l'exception du ton OLED) ---------- */
    const H = '#version 300 es\nprecision highp float;\n';
    const E = `uniform vec3 uEye,uSunDir,uLightDir,uSunCol,uSkyAmb,uGndAmb,uZen,uMid,uHor,uGlow,uCL,uCS;uniform float uExp,uStars,uTime;
vec3 skyBase(vec3 d){float h=max(d.y,0.);vec3 c=mix(uHor,uMid,smoothstep(0.,.2,h));c=mix(c,uZen,smoothstep(.1,.72,h));float s=max(dot(d,uSunDir),0.);return c+uGlow*(pow(s,6.)*.12+pow(s,30.)*.42);}
vec3 tone(vec3 c){float x=min(c.r,min(c.g,c.b));float off=x<.08?x-6.25*x*x:.04;c-=off;float p=max(c.r,max(c.g,c.b));float s=.72;if(p<s)return c;float d=1.-s;float np=1.-d*d/(p+d-s);c*=np/p;float g=1.-1./(.07*(p-np)+1.);return mix(c,vec3(np),g);}
vec3 fin(vec3 c){c*=uExp;c=tone(c);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.05);c=pow(clamp(c,0.,1.),vec3(1./2.2));return mix(c,c*c*(3.-2.*c),.16);}
vec3 fogTo(vec3 c,vec3 p,float k){vec3 v=p-uEye;float f=1.-exp(-pow(length(v)*k,1.6));return mix(c,skyBase(normalize(vec3(v.x,max(v.y,0.)+.02,v.z))),f);}
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float nz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*nz(p);p=p*2.03+7.1;a*=.5;}return s;}`;
    const SKY = [H + `out vec2 vU;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vU=p;gl_Position=vec4(p*2.-1.,1.,1.);}`,
      H + E + `in vec2 vU;uniform vec3 uR,uU,uF;out vec4 o;void main(){vec2 p=vU*2.-1.;vec3 d=normalize(uF+uR*p.x+uU*p.y);vec3 c=skyBase(d);o=vec4(fin(c),1);}`];
    const MESH = [H + `layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec4 aC;layout(location=3)in float aT;layout(location=4)in vec2 aM;
uniform mat4 uVP;uniform float uRot,uMass,uPack;uniform vec3 uVib;out vec3 vP;out vec3 vN;out vec4 vC;out vec2 vM;out float vT;
void main(){vec3 p=aP,n=aN;bool rot=(aT>.5&&aT<1.5)||(aT>3.5&&aT<4.5);if(rot){float c=cos(uRot),s=sin(uRot);p=vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c);n=vec3(n.x,n.y*c-n.z*s,n.y*s+n.z*c);}
if(aT<2.5||aT>3.5)p+=uVib;if((aT>3.5&&aT<4.5&&uMass<.5)||(aT>4.5&&uPack<.5))p=vec3(0.);vP=p;vN=n;vC=aC;vM=aM;vT=aT;gl_Position=uVP*vec4(p,1.);}`,
      H + E + `in vec3 vP;in vec3 vN;in vec4 vC;in vec2 vM;in float vT;uniform vec3 uLed;uniform float uHeat;out vec4 o;
void main(){vec3 n=normalize(vN),a=vC.rgb,em=vec3(0.);float e=vC.a,me=vM.x,ro=max(vM.y,.06);
if(e>.5&&e<1.5){a=mix(a,vec3(1.,.28,.05),uHeat);em=vec3(1.,.3,.05)*uHeat*uHeat*.7;}
else if(e>1.5){int i=int(e+.5)-2;float on=uLed[i];vec3 lc=i==0?vec3(.1,1.,.5):i==1?vec3(1.,.7,.1):vec3(1.,.15,.15);a=mix(a*.25,lc,on);em=lc*on*2.5;}
vec3 v=normalize(uEye-vP);if(dot(n,v)<0.)n=-n;vec3 L=uLightDir;float nl=max(dot(n,L),0.),nv=max(dot(n,v),0.);vec3 h=normalize(L+v);float nh=max(dot(n,h),0.);
float sh=1.;if(vT>2.5&&vT<3.5&&vP.y<-.93){vec2 q=(vP.xz-L.xz/max(L.y,.25)*.9-vec2(.35,.1))/vec2(3.4,1.3);sh=1.-.62*smoothstep(1.,.3,length(q))*smoothstep(-.05,.3,L.y);}
float pw=2./(ro*ro+.004)-2.;float spec=pow(nh,pw)*(pw+8.)/22.;vec3 F0=mix(vec3(.04),a,me);vec3 Fs=F0+(1.-F0)*pow(1.-nv,5.);
float ao=mix(.5,1.,smoothstep(-1.1,.5,vP.y))*mix(.72,1.,n.y*.5+.5);
vec3 amb=mix(uGndAmb,uSkyAmb,n.y*.5+.5);vec3 R=reflect(-v,n);
vec3 envc=mix(uGndAmb*1.3,skyBase(normalize(vec3(R.x,R.y+.06,R.z))),smoothstep(-.2,.2,R.y));
vec3 c=a*(1.-me)*(uSunCol*nl*sh+amb)*ao+uSunCol*spec*sh*Fs*nl+envc*Fs*(1.-ro*.8)*ao*(.35+.65*me)+em;
c=fogTo(c,vP,.012);o=vec4(fin(c),1.);}`];
    const PL = [H + `layout(location=0)in vec2 aP;uniform mat4 uVP;uniform float uPY;out vec3 vP;void main(){vP=vec3(aP.x,uPY,aP.y);gl_Position=uVP*vec4(vP,1.);}`,
      H + E + `in vec3 vP;uniform float uPM;out vec4 o;void main(){vec3 c;float k=.0055;
if(uPM<1.5){float n=fbm(vP.xz*.9)*.6+fbm(vP.xz*6.)*.4;vec3 b=vec3(.34,.35,.37)*(.75+.5*n);vec2 g=abs(fract(vP.xz/4.+.5)-.5);b*=1.-.35*smoothstep(.02,0.,min(g.x,g.y)*4.-.01);c=b*(uSunCol*max(uLightDir.y,0.)*.9+uSkyAmb);c*=mix(.6,1.,smoothstep(7.,0.,length(vP.xz-vec2(0.,1.2))));}
else{k=.012;vec2 g=abs(fract(vP.xz/1.5-.5)-.5)*1.5;float ln=smoothstep(.02,0.,min(g.x,g.y));float r=length(vP.xz-vec2(.6,1.));c=vec3(.035,.04,.05)+vec3(.05,.07,.1)*smoothstep(14.,0.,r);c+=vec3(1.,.65,.17)*ln*.22*smoothstep(26.,4.,r);}
c=fogTo(c,vP,k);o=vec4(fin(c),1.);}`];
    const PT = [H + `layout(location=0)in vec3 aP;layout(location=1)in vec2 aU;uniform mat4 uVP;out vec2 vU;void main(){vU=aU;gl_Position=uVP*vec4(aP,1.);}`,
      H + E + `in vec2 vU;uniform sampler2D uTex;out vec4 o;void main(){vec3 t=texture(uTex,vU).rgb;t*=.92+.08*sin(vU.y*160.);o=vec4(fin(t*1.5+vec3(0.,.004,.01)),1.);}`];

    function prog(s) {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, s[0]], [gl.FRAGMENT_SHADER, s[1]]].forEach(([t, c]) => {
        const h = gl.createShader(t); gl.shaderSource(h, c); gl.compileShader(h);
        if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(h));
        gl.attachShader(p, h);
      });
      gl.linkProgram(p); p.l = {}; return p;
    }
    const PS = prog(SKY), PM = prog(MESH), PC = prog(PL), PO = prog(PT);
    function U(p, n, v) {
      if (!(n in p.l)) p.l[n] = gl.getUniformLocation(p, n);
      const l = p.l[n]; if (!l) return;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 16) gl.uniformMatrix4fv(l, false, v);
      else gl.uniform3fv(l, v);
    }

    /* ---------- géométrie ---------- */
    let V = [], MT = [0.1, 0.6];
    const mat = (m, r) => { MT = [m, r]; };
    const vt = (p, n, c, t) => V.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3], t, MT[0], MT[1]);
    const lin = (h, e = 0) => [...hx(h), e];
    function box(x, y, z, sx, sy, sz, c, t = 0, rx = 0) {
      const h = [sx / 2, sy / 2, sz / 2], cs = cos(rx), sn = sin(rx), R = (q) => [q[0], q[1] * cs - q[2] * sn, q[1] * sn + q[2] * cs];
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
        const j = (i + 1) % 3, k = (i + 2) % 3, n = [0, 0, 0]; n[i] = s; const nn = R(n);
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = [0, 0, 0]; p[i] = s * h[i]; p[j] = a * h[j]; p[k] = b * h[k]; const r = R(p); return [x + r[0], y + r[1], z + r[2]]; });
        [0, 1, 2, 0, 2, 3].forEach((ii) => vt(q[ii], nn, c, t));
      }
    }
    function tube(a, b, r, c, t = 0, S = 18, cap = 1, r2 = r) {
      const d = sub(b, a), L = Math.hypot(...d), w = d.map((x) => x / L), u = nrm(cr(w, Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cr(w, u);
      const P = (o, k, rad) => o.map((x, i) => x + (u[i] * cos(k) + v[i] * sin(k)) * rad), N = (k) => u.map((x, i) => x * cos(k) + v[i] * sin(k)), nb = w, na = w.map((x) => -x);
      for (let i = 0; i < S; i++) {
        const k0 = i / S * 2 * PI, k1 = (i + 1) / S * 2 * PI;
        vt(P(a, k0, r), N(k0), c, t); vt(P(b, k0, r2), N(k0), c, t); vt(P(b, k1, r2), N(k1), c, t); vt(P(a, k0, r), N(k0), c, t); vt(P(b, k1, r2), N(k1), c, t); vt(P(a, k1, r), N(k1), c, t);
        if (cap) { vt(a, na, c, t); vt(P(a, k1, r), na, c, t); vt(P(a, k0, r), na, c, t); vt(b, nb, c, t); vt(P(b, k0, r2), nb, c, t); vt(P(b, k1, r2), nb, c, t); }
      }
    }
    function ring(x0, x1, y, z, r0, r1, c, t = 0, S = 56) {
      for (let i = 0; i < S; i++) {
        const A = [cos(i / S * 2 * PI), sin(i / S * 2 * PI)], B = [cos((i + 1) / S * 2 * PI), sin((i + 1) / S * 2 * PI)];
        const p = (x, q, r) => [x, y + q[0] * r, z + q[1] * r], n = (q, s) => [0, q[0] * s, q[1] * s];
        const wall = (r, s) => { const nA = n(A, s), nB = n(B, s); vt(p(x0, A, r), nA, c, t); vt(p(x1, A, r), nA, c, t); vt(p(x1, B, r), nB, c, t); vt(p(x0, A, r), nA, c, t); vt(p(x1, B, r), nB, c, t); vt(p(x0, B, r), nB, c, t); };
        wall(r1, 1); wall(r0, -1);
        for (const [x, s] of [[x0, -1], [x1, 1]]) { const m = [s, 0, 0]; vt(p(x, A, r0), m, c, t); vt(p(x, A, r1), m, c, t); vt(p(x, B, r1), m, c, t); vt(p(x, A, r0), m, c, t); vt(p(x, B, r1), m, c, t); vt(p(x, B, r0), m, c, t); }
      }
    }
    function wire(P0, P1, P2, r, c, n = 14) {
      let prev = P0;
      for (let i = 1; i <= n; i++) { const t = i / n, q = P0.map((v, j) => (1 - t) * (1 - t) * v + 2 * (1 - t) * t * P1[j] + t * t * P2[j]); tube(prev, q, r, c, 3, 8, 0); prev = q; }
    }
    const C = {
      zinc: lin('#aeb6c0', 1), label: lin('#e9eef3', 1), dark: lin('#2a2e35'), black: lin('#14161a'), steel: lin('#d4dae0'), brass: lin('#d1993a'), gold: lin('#e8c35a'), red: lin('#d9362b'), white: lin('#f4f4f0'),
      pcbG: lin('#12683f'), pcbB: lin('#0c3a82'), pcbK: lin('#10161f'), purple: lin('#2438a8'), blue: lin('#2056c8'), wood: lin('#a4753f'), cu: lin('#c27a2c'),
    };
    const GT = -0.95;
    function motor() {
      mat(0.9, 0.38); tube([-1.25, 0, 0], [0.95, 0, 0], 0.8, C.zinc, 0, 64);
      mat(0.1, 0.7); tube([-0.62, 0, 0], [0.38, 0, 0], 0.803, C.label, 0, 64, 0);
      mat(0.5, 0.5); box(-0.1, 0.803, 0, 0.4, 0.02, 0.5, lin('#ffa62b', 1), 0);
      mat(0.8, 0.5); [-0.95, 0.62].forEach((x) => tube([x - 0.02, 0, 0], [x + 0.02, 0, 0], 0.81, C.dark, 0, 64, 0));
      mat(0.7, 0.42); tube([0.95, 0, 0], [1.2, 0, 0], 0.84, C.dark, 0, 64); tube([-1.5, 0, 0], [-1.25, 0, 0], 0.8, C.dark, 0, 64);
      mat(0.95, 0.25); tube([1.2, 0, 0], [1.4, 0, 0], 0.3, C.steel, 0, 32); tube([-1.72, 0, 0], [-1.5, 0, 0], 0.26, C.steel, 0, 28);
      mat(0.95, 0.3); for (const y of [-0.62, 0.62]) for (const z of [-0.62, 0.62]) tube([1.2, y, z], [1.27, y, z], 0.07, C.steel, 0, 6);
      mat(0.6, 0.4); for (const s of [-1, 1]) { tube([-1.38, 0, s * 0.78], [-1.38, 0, s * 1.02], 0.17, C.brass, 0, 24); tube([-1.38, 0, s * 1.02], [-1.38, 0, s * 1.06], 0.1, C.dark, 0, 12); }
      mat(0.9, 0.3); box(-1.6, 0.5, 0.22, 0.26, 0.07, 0.12, C.brass, 0); box(-1.6, 0.5, -0.22, 0.26, 0.07, 0.12, C.brass, 0);
      mat(0.95, 0.2); tube([1.4, 0, 0], [3.7, 0, 0], 0.13, C.steel, 1, 24); tube([1.42, 0, 0], [1.6, 0, 0], 0.22, C.dark, 0, 24);
      mat(0.9, 0.3); tube([2.15, 0, 0], [2.5, 0, 0], 0.27, C.brass, 1, 32); box(2.33, 0.28, 0, 0.08, 0.1, 0.1, C.steel, 1);
      ring(2.25, 2.38, 0, 0, 0.5, 0.98, lin('#caa24a'), 1, 64); [0, PI / 3, 2 * PI / 3].forEach((a) => box(2.315, 0, 0, 0.13, 1.05, 0.16, lin('#caa24a'), 1, a));
      mat(0.1, 0.3); box(2.4, 0.76, 0, 0.03, 0.24, 0.34, C.white, 1);
      mat(0.3, 0.5); tube([2.38, 0.84, 0], [2.74, 0.84, 0], 0.2, C.red, 4, 24); mat(0.9, 0.3); tube([2.74, 0.84, 0], [2.86, 0.84, 0], 0.07, C.steel, 4, 8);
      mat(0.8, 0.45); [-0.7, 0.55].forEach((x) => { ring(x - 0.09, x + 0.09, 0, 0, 0.8, 0.88, lin('#55606c'), 0, 56); box(x, -0.88, 0, 0.5, 0.08, 1.6, lin('#55606c'), 0); for (const z of [-0.66, 0.66]) tube([x, -0.84, z], [x, -0.76, z], 0.07, C.steel, 0, 6); });
      mat(0.1, 0.5); box(0, GT + 0.03, 0, 3.4, 0.06, 1.8, lin('#b9c1ca', 1), 3);
      mat(0.1, 0.6); box(0.2, 0.8, 0, 0.5, 0.03, 0.3, C.cu, 0); mat(0.9, 0.25); tube([0.2, 0.8, 0], [0.2, 1.12, 0], 0.07, C.steel, 0, 16);
      mat(0.1, 0.4); box(-0.45, 0.1, 0.87, 0.52, 0.58, 0.05, C.purple, 0); mat(0.2, 0.4); box(-0.4, 0.15, 0.91, 0.16, 0.16, 0.03, C.black, 0); box(-0.62, -0.12, 0.92, 0.2, 0.05, 0.05, C.black, 0);
      mat(0.9, 0.3); for (const [x, y] of [[-0.64, 0.34], [-0.26, 0.34], [-0.64, -0.14], [-0.26, -0.14]]) tube([x, y, 0.89], [x, y, 0.93], 0.03, C.gold, 0, 6);
      mat(0.1, 0.5); box(2.7, 0.76, 0, 0.26, 0.3, 0.4, C.black, 3); box(2.56, 0.82, 0.1, 0.04, 0.1, 0.1, lin('#1b2a4a'), 3); box(2.56, 0.82, -0.1, 0.04, 0.1, 0.1, lin('#0a0a0a'), 3);
      mat(0.6, 0.5); box(2.7, 0.76, -0.5, 0.14, 0.14, 0.7, C.dark, 3); box(2.7, -0.1, -0.88, 0.14, 1.7, 0.14, C.dark, 3); box(2.7, GT + 0.05, -0.88, 0.6, 0.1, 0.6, C.dark, 3);
      mat(0.1, 0.5); box(0, GT + 0.1, 3.1, 2.6, 0.06, 1.2, C.pcbK, 3); mat(0.95, 0.3); box(-0.45, GT + 0.2, 3.1, 0.95, 0.16, 0.68, lin('#c9d0d8'), 3);
      mat(0.8, 0.4); for (let i = 0; i < 6; i++) box(0.95 + (i % 2) * 0.17, GT + 0.15, 2.78 + i * 0.12, 0.25, 0.02, 0.05, C.gold, 3);
      mat(0.9, 0.3); box(-1.45, GT + 0.17, 3.1, 0.34, 0.16, 0.4, C.steel, 3); mat(0.1, 0.5); for (let i = 0; i < 15; i++) for (const z of [2.55, 3.65]) box(-1.1 + i * 0.15, GT + 0.17, z, 0.07, 0.14, 0.07, C.black, 3);
      mat(0.2, 0.3); box(0.45, GT + 0.15, 3.0, 0.3, 0.04, 0.3, C.black, 3);
      mat(0.1, 0.5); box(1.5, -0.45, 2.6, 1.15, 0.7, 0.07, C.pcbB, 3); mat(0.5, 0.5); box(1.15, GT + 0.18, 2.6, 0.07, 0.5, 0.07, C.dark, 3); box(1.85, GT + 0.18, 2.6, 0.07, 0.5, 0.07, C.dark, 3);
      mat(0.1, 0.45); box(-2.7, GT + 0.1, 2.5, 1.3, 0.06, 0.85, C.pcbB, 3); mat(0.2, 0.4); box(-2.7, GT + 0.17, 2.5, 0.5, 0.1, 0.4, C.black, 3); mat(0.9, 0.3); box(-2.7, GT + 0.17, 2.5, 0.12, 0.12, 0.5, C.gold, 3);
      mat(0.1, 0.4); box(-3.3, GT + 0.22, 2.5, 0.34, 0.28, 0.6, C.blue, 3); box(-2.1, GT + 0.22, 2.5, 0.34, 0.28, 0.6, C.blue, 3);
      mat(0.1, 0.5); box(0, GT + 0.09, 4.35, 2, 0.06, 0.75, C.pcbG, 3); mat(0.15, 0.15); [2, 3, 4].forEach((e, i) => { const x = -0.6 + i * 0.6; tube([x, GT + 0.1, 4.35], [x, GT + 0.38, 4.35], 0.13, lin('#555', e), 3, 20, 1, 0.1); });
      mat(0.1, 0.5); for (let i = 0; i < 3; i++) box(-0.6 + i * 0.6, GT + 0.13, 4.1, 0.22, 0.05, 0.08, lin('#cfd0d2'), 3);
      mat(0.2, 0.5); tube([1.7, GT + 0.08, 4.3], [1.7, GT + 0.4, 4.3], 0.3, C.black, 3, 28); tube([1.7, GT + 0.4, 4.3], [1.7, GT + 0.41, 4.3], 0.08, lin('#000'), 3, 12);
      mat(0, 0.5); wire([-1.6, 0.55, 0.22], [-2.3, 0.6, 1.6], [-2.9, GT + 0.4, 2.3], 0.04, lin('#d11')); wire([-1.6, 0.55, -0.22], [-2.6, 0.8, 1.0], [-3.2, GT + 0.4, 2.2], 0.04, lin('#111'));
      wire([0.2, 1.12, 0], [0.3, 1.9, 1.5], [-0.2, GT + 0.3, 2.8], 0.025, lin('#222')); wire([-0.62, -0.2, 0.93], [-0.9, -0.5, 2.0], [-0.8, GT + 0.2, 2.6], 0.02, lin('#e8c35a'), 10);
      wire([-1.2, GT + 0.15, 3.6], [-1.4, GT + 0.3, 3.9], [-0.6, GT + 0.2, 4.2], 0.02, lin('#3a9'), 8);
      const B = (x, y, z, a, b, c, k) => box(x, y, z, a, b, c, k, 3);
      mat(0.1, 0.45); B(3.4, GT + 0.1, 3.1, 1.7, 0.06, 1.3, C.pcbB); mat(0.9, 0.35); for (const z of [2.75, 3.45]) B(3.3, GT + 0.22, z, 0.9, 0.2, 0.4, lin('#aab2bb'));
      mat(0.6, 0.4); for (let i = 0; i < 4; i++) B(4.05, GT + 0.2, 2.6 + i * 0.3, 0.3, 0.26, 0.26, lin('#1f9d55'));
      mat(0.9, 0.5); B(-1.8, GT + 0.4, -2.7, 1.9, 0.8, 1.1, lin('#b8c0c8')); mat(0.2, 0.6); for (let i = 0; i < 6; i++) B(-2.4 + i * 0.24, GT + 0.81, -2.7, 0.08, 0.01, 0.9, C.dark); B(-2.77, GT + 0.35, -2.7, 0.06, 0.3, 0.8, lin('#1f9d55'));
      mat(0.1, 0.45); B(0.5, GT + 0.1, -2.7, 0.9, 0.05, 0.5, C.pcbB); mat(0.8, 0.4); tube([0.3, GT + 0.12, -2.7], [0.3, GT + 0.34, -2.7], 0.17, C.dark, 3, 20); B(0.78, GT + 0.17, -2.55, 0.14, 0.1, 0.14, lin('#2a7fff'));
      mat(0.2, 0.5); B(1.6, GT + 0.12, -2.7, 0.6, 0.22, 0.3, C.black); B(2.2, GT + 0.2, -2.7, 0.3, 0.34, 0.1, lin('#c9a46a'));
      mat(0, 0.5); wire([-0.85, GT + 0.45, -2.7], [0, GT + 1, -2.2], [1.3, GT + 0.2, -2.7], 0.045, lin('#d11'), 10); wire([2.4, GT + 0.2, -2.7], [4.4, GT + 0.1, -0.5], [4.05, GT + 0.3, 2.55], 0.045, lin('#d11'), 14);
      mat(0.1, 0.5); B(-2.8, GT + 0.04, 4.3, 1.5, 0.05, 0.95, lin('#c8a45c')); for (const x of [-3.2, -2.4]) { B(x, GT + 0.12, 4.2, 0.26, 0.12, 0.26, C.dark); tube([x, GT + 0.18, 4.2], [x, GT + 0.27, 4.2], 0.09, x < -3 ? C.red : C.blue, 3, 14); }
      for (const z of [4.55, 4.7]) tube([-3.35, GT + 0.1, z], [-2.95, GT + 0.1, z], 0.04, lin('#d9b98a'), 3, 8);
      mat(0.1, 0.15); const G_ = lin('#9fd8ff'); for (const x of [2, 3.2]) for (const z of [-1.45, 1.45]) B(x, 0.28, z, 0.07, 2.45, 0.07, G_);
      for (const x of [2, 3.2]) B(x, 1.5, 0, 0.07, 0.07, 2.97, G_); for (const z of [-1.45, 1.45]) B(2.6, 1.5, z, 1.27, 0.07, 0.07, G_);
      mat(0, 0.6); box(-0.95, 0.86, 0, 0.9, 0.1, 1.3, lin('#1e4fd0'), 5);
    }
    function bench() {
      mat(0, 0.7); box(0, -1.25, 0.3, 11, 0.6, 8, C.wood, 3); mat(0, 0.9); box(0, GT, 0.3, 10, 0.04, 7.2, lin('#1f6b4e'), 3);
      mat(0, 0.6); for (let i = -5; i <= 5; i++) box(i, GT + 0.025, 0.3, 0.025, 0.005, 7.2, lin('#cfe3d8'), 3); for (let k = -3; k <= 4; k++) box(0, GT + 0.025, k + 0.3, 10, 0.005, 0.025, lin('#cfe3d8'), 3);
      mat(0.8, 0.45); for (const x of [-5.2, 5.2]) for (const z of [-3.5, 4.1]) box(x, -4.3, z, 0.35, 5.5, 0.35, lin('#4a5560'), 3); box(0, -1.75, -3.5, 10.4, 0.3, 0.3, lin('#4a5560'), 3); box(0, -1.75, 4.1, 10.4, 0.3, 0.3, lin('#4a5560'), 3);
    }
    function studio() {
      mat(0.6, 0.35); box(0, -1.25, 0.3, 11, 0.6, 8, lin('#171b20'), 3); box(0, GT - 0.01, 0.3, 10.6, 0.04, 7.6, lin('#20262d'), 3);
      mat(0, 0.4); box(0, -1.0, 4.35, 10.6, 0.04, 0.08, lin('#ffa62b'), 3); box(0, -1.0, -3.75, 10.6, 0.04, 0.08, lin('#ffa62b'), 3);
    }
    function upload(fn) {
      V = []; fn();
      const f = new Float32Array(V), vao = gl.createVertexArray(), b = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW);
      [[0, 3, 0], [1, 3, 12], [2, 4, 24], [3, 1, 40], [4, 2, 44]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 52, o); });
      return { vao, n: f.length / 13 };
    }
    const GM = upload(motor), GD = [null, upload(bench), upload(studio)];
    const qv = gl.createVertexArray(), qb = gl.createBuffer(); gl.bindVertexArray(qv); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-900, -900, 900, -900, 900, 900, -900, -900, 900, 900, -900, 900]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ov = gl.createVertexArray(), ob = gl.createBuffer(); gl.bindVertexArray(ov); gl.bindBuffer(gl.ARRAY_BUFFER, ob);
    { const x = 1.5, y = -0.45, z = 2.64, w = 0.52, h = 0.27; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x - w, y - h, z, 0, 0, x + w, y - h, z, 1, 0, x + w, y + h, z, 1, 1, x - w, y - h, z, 0, 0, x + w, y + h, z, 1, 1, x - w, y + h, z, 0, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12); }

    /* ---------- écran OLED : même maquette que le miroir HTML ---------- */
    const oc = document.createElement('canvas'); oc.width = 256; oc.height = 128;
    const ox = oc.getContext('2d'), tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));
    const NM = ['NORMAL', 'WARNING', 'CRITICAL'];

    const S = {
      d: { temp: 38, vib: 0.12, cur: 0.8, vol: 12, rpm: 296 }, g: 0, sc: 0,
      rot: 0, yaw: 0.75, pit: 0.3, dist: opts.dist || 15.5, orbit: true, idle: 0, plat: opts.platform || 1,
      interactive: false, enabled: true, visible: true, fps: 0,
    };

    function drawOled() {
      const d = S.d;
      ox.fillStyle = '#020a10'; ox.fillRect(0, 0, 256, 128);
      ox.fillStyle = '#8fd8ff'; ox.font = '600 21px ui-monospace,Menlo,Consolas,monospace';
      ox.fillText(`T ${d.temp.toFixed(1)}C  U ${d.vol.toFixed(1)}V`, 10, 30);
      ox.fillText(`I ${d.cur.toFixed(2)}A  N ${d.rpm.toFixed(0)}`, 10, 58);
      ox.fillText(`VIB ${d.vib.toFixed(2)}g`, 10, 86);
      ox.fillRect(0, 97, 256, 31); ox.fillStyle = '#020a10'; ox.fillText('ETAT ' + NM[S.g], 10, 119);
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, oc);
    }
    drawOled();

    /* ---------- interaction ---------- */
    const rnd = (a) => (Math.random() - 0.5) * a;
    let drag = null, moved = 0;
    cv.addEventListener('pointerdown', (e) => {
      if (!S.interactive && e.pointerType === 'touch') return; // laisse défiler la page
      drag = [e.clientX, e.clientY]; moved = 0;
      try { cv.setPointerCapture(e.pointerId); } catch { /* pointeur synthétique */ }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 4) {
        S.orbit = false; cv.classList.add('is-dragging');
        S.yaw -= dx * 0.006; S.pit = max(-0.15, min(1.35, S.pit + dy * 0.005));
      }
      drag = [e.clientX, e.clientY];
    });
    const endDrag = () => {
      if (!drag) return;
      const wasClick = moved <= 4;
      drag = null; cv.classList.remove('is-dragging'); S.idle = performance.now();
      if (wasClick && !S.interactive && opts.onActivate) opts.onActivate();
    };
    cv.addEventListener('pointerup', endDrag);
    cv.addEventListener('pointercancel', () => { drag = null; cv.classList.remove('is-dragging'); });
    cv.addEventListener('wheel', (e) => {
      if (!S.interactive) return;
      e.preventDefault(); S.dist = max(5, min(40, S.dist * (1 + e.deltaY * 0.001)));
    }, { passive: false });
    cv.addEventListener('keydown', (e) => {
      const k = e.key;
      if (k === 'Enter' || k === ' ') { if (!S.interactive && opts.onActivate) { e.preventDefault(); opts.onActivate(); } return; }
      const step = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, -0.08], ArrowDown: [0, 0.08] }[k];
      if (step) { e.preventDefault(); S.orbit = false; S.idle = performance.now(); S.yaw += step[0]; S.pit = max(-0.15, min(1.35, S.pit + step[1])); }
      if (k === '+' || k === '=') S.dist = max(5, S.dist * 0.9);
      if (k === '-') S.dist = min(40, S.dist * 1.1);
    });

    /* ---------- rendu ---------- */
    let last = performance.now(), raf = 0, frames = 0, fpsAt = last;
    const T0 = last;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

    function frame(now) {
      raf = 0;
      if (!S.enabled || !S.visible || document.hidden) return;
      const dt = min(0.05, (now - last) / 1000); last = now;
      frames += 1; if (now - fpsAt > 1000) { S.fps = Math.round(frames * 1000 / (now - fpsAt)); frames = 0; fpsAt = now; }

      const D = min(window.devicePixelRatio || 1, 2);
      const w = max(2, Math.round(cv.clientWidth * D)), h = max(2, Math.round(cv.clientHeight * D));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);

      if (!S.orbit && !drag && now - S.idle > 6000) S.orbit = true;
      if (S.orbit && !reduce.matches) S.yaw += dt * 0.07;

      const as = w / h, fov = as < 1.3 ? 0.94 - (0.94 - 0.6) * min(1, max(0, (as - 0.45) / 0.85)) : 0.6;
      const tg = [0.6, -0.3, 1.4];
      const eye = [tg[0] + S.dist * cos(S.pit) * sin(S.yaw), tg[1] + S.dist * sin(S.pit), tg[2] + S.dist * cos(S.pit) * cos(S.yaw)];
      const vp = mul(persp(fov, as, 0.3, 3600), look(eye, tg)), f = nrm(sub(tg, eye)), rr = nrm(cr(f, [0, 1, 0])), uu = cr(rr, f), th = tan(fov / 2);
      const t = (now - T0) / 1000;
      if (!reduce.matches) S.rot += S.d.rpm / 60 * 2 * PI * dt * 0.6;
      const A = reduce.matches ? 0 : max(0, S.d.vib - 0.1) * 0.09;
      const vib = [rnd(A) * 0.5, cos(S.rot) * A * 0.6 + rnd(A) * 0.5, sin(S.rot) * A * 0.6 + rnd(A) * 0.5];
      const env = (p) => { U(p, 'uEye', eye); U(p, 'uSunDir', ENV.sun); U(p, 'uLightDir', ENV.L); U(p, 'uSunCol', ENV.sunCol); U(p, 'uSkyAmb', ENV.skyAmb); U(p, 'uGndAmb', ENV.gndAmb); U(p, 'uZen', ENV.zen); U(p, 'uMid', ENV.mid); U(p, 'uHor', ENV.hor); U(p, 'uGlow', ENV.glow); U(p, 'uCL', ENV.cLit); U(p, 'uCS', ENV.cShd); U(p, 'uExp', ENV.exp); U(p, 'uStars', ENV.stars); U(p, 'uTime', t); };

      gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.useProgram(PS); env(PS); U(PS, 'uF', f); U(PS, 'uR', rr.map((v) => v * th * as)); U(PS, 'uU', uu.map((v) => v * th)); gl.bindVertexArray(qv); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(PC); env(PC); U(PC, 'uVP', vp); U(PC, 'uPM', S.plat); U(PC, 'uPY', [-7, -7, -1.56][S.plat]); gl.bindVertexArray(qv); gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.useProgram(PM); env(PM); U(PM, 'uVP', vp); U(PM, 'uRot', S.rot); U(PM, 'uVib', vib); U(PM, 'uMass', S.sc === 1 ? 1 : 0); U(PM, 'uPack', S.sc === 2 ? 1 : 0);
      U(PM, 'uHeat', max(0, min(1, (S.d.temp - 40) / 34))); U(PM, 'uLed', [0, 1, 2].map((i) => (i === S.g ? 1 : 0)));
      gl.bindVertexArray(GM.vao); gl.drawArrays(gl.TRIANGLES, 0, GM.n); const G = GD[S.plat]; gl.bindVertexArray(G.vao); gl.drawArrays(gl.TRIANGLES, 0, G.n);
      gl.useProgram(PO); env(PO); U(PO, 'uVP', vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(gl.getUniformLocation(PO, 'uTex'), 0); gl.bindVertexArray(ov); gl.drawArrays(gl.TRIANGLES, 0, 6);

      schedule();
    }
    function schedule() { if (!raf && S.enabled && S.visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    document.addEventListener('visibilitychange', schedule);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => { S.visible = entries[entries.length - 1].isIntersecting; schedule(); }).observe(cv);
    }
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); S.enabled = false; if (opts.onLost) opts.onLost(); });
    schedule();

    return {
      set(d, level, scenario) {
        S.d = d; S.g = level; S.sc = scenario; drawOled();
      },
      setPlatform(i) { S.plat = i; },
      get platform() { return S.plat; },
      setInteractive(on) { S.interactive = on; S.dist = on ? 17 : (opts.dist || 15.5); S.orbit = true; },
      setEnabled(on) { S.enabled = on; schedule(); },
      resetView() { S.yaw = 0.75; S.pit = 0.3; S.dist = S.interactive ? 17 : (opts.dist || 15.5); S.orbit = true; },
      zoom(f) { S.dist = max(5, min(40, S.dist * f)); },
      camera() { return { yaw: S.yaw, pit: S.pit, dist: S.dist, fps: S.fps, orbit: S.orbit }; },
      kick() { schedule(); },
    };
  }

  window.SMG3D = { create };
})();
