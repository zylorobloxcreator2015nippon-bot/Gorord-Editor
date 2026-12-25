// WebGL2 合成エンジン：1フレームをレイヤーごとに重ねる
import { PRE, FX, TRPRE, TRANS, GEN } from './shaders.js';
import { rgb01 } from './util.js';

const VS = `#version 300 es
in vec2 q; out vec2 v; uniform mat3 M;
void main(){v=q;vec3 r=M*vec3(q,1.);gl_Position=vec4(r.xy,0.,r.z);}`;
const FULL = [2, 0, 0, 0, 2, 0, -1, -1, 1];
const FLIP = [2, 0, 0, 0, -2, 0, -1, 1, 1];

export const BLENDS = {
  normal: '通常', multiply: '乗算', screen: 'スクリーン', overlay: 'オーバーレイ', soft: 'ソフトライト', hard: 'ハードライト',
  dodge: '覆い焼き', burn: '焼き込み', darken: '比較（暗）', lighten: '比較（明）', add: '加算', subtract: '減算',
  difference: '差の絶対値', exclusion: '除外', hue: '色相', sat: '彩度', color: 'カラー', lum: '輝度',
};
const BI = Object.fromEntries(Object.keys(BLENDS).map((k, i) => [k, i]));

const LAYER = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 v; out vec4 o;
uniform sampler2D T; uniform vec4 crop; uniform vec2 px,sz,res; uniform float op;
#ifdef SHARP
uniform float sharp;
#endif
#ifdef LOCAL
uniform sampler2D LB; uniform float clar,haze;
#endif
#ifdef GRADE
uniform vec3 gain,lift,gam,mul; uniform vec4 tone,mx; uniform float fade,hueR;
#endif
#ifdef HSL
uniform vec3 hsl[8];
#endif
#ifdef CURVE
uniform sampler2D CV;
#endif
#ifdef HUEC
uniform sampler2D HC;
#endif
#ifdef SEC
uniform vec4 q0,q1,q2,q3;
#endif
#ifdef VIG
uniform vec4 vg;
#endif
#ifdef LUT
uniform sampler3D LT; uniform float lutA;
#endif
#ifdef LUT2
uniform sampler3D LT2; uniform float lutB;
#endif
#ifdef KEY
uniform vec3 keyC; uniform vec4 keyP;
#endif
#ifdef CUT
uniform sampler2D CT; uniform vec2 cpx; uniform vec4 cutP; uniform int cutM; uniform vec3 cutC,strC; uniform sampler2D BB; uniform float strW;
#endif
#ifdef PMASK
uniform sampler2D PM; uniform float pmI;
#endif
#ifdef VMASK
uniform sampler2D VM;
#endif
#ifdef MASK
uniform int mT; uniform vec4 mB; uniform vec3 mP;
#endif
#ifdef ROUND
uniform float rad,brd; uniform vec3 brC;
#endif
#ifdef BLEND
uniform sampler2D D; uniform int bm;
#endif
const vec3 LW=vec3(.2126,.7152,.0722);
float L(vec3 c){return dot(c,LW);}
vec3 h2r(float h){return clamp(abs(fract(h+vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);}
vec3 r2h(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-7)),d/(q.x+1e-7),q.x);}
vec3 hsv(vec3 c){return c.z*mix(vec3(1.),h2r(c.x),c.y);}
#ifdef GRADE
vec3 grade(vec3 c){
  vec3 l=pow(max(c,0.),vec3(2.2))*gain;c=pow(l,vec3(1./2.2));
  float Y=L(c);
  float hw=smoothstep(.28,1.,Y),sw=1.-smoothstep(.0,.62,Y);
  c=tone.x<0.?mix(c,c*(1.-.42*hw)+.10*hw*Y,-tone.x):c+(1.-min(c,1.))*tone.x*hw*.75;
  c=tone.y>0.?mix(c,pow(max(c,0.),vec3(.58)),tone.y*sw):mix(c,c*c*1.15,-tone.y*sw);
  c*=1.+tone.z*.32*smoothstep(.55,1.,Y);
  c+=tone.w*.13*(1.-smoothstep(0.,.42,Y));
  c=pow(max(c,0.),vec3(exp2(-mx.y*.9)));
  if(mx.x>0.){vec3 s=clamp(c,0.,1.);s=s*s*(3.-2.*s);s=mix(s,s*s*(3.-2.*s),mx.x*.45);c=mix(c,s,mx.x);}else c=mix(c,.42+(c-.42)*.42,-mx.x);
  c=pow(max(c*mul+lift*(1.-c),0.),gam);
  Y=L(c);float mxx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),st=mxx-mn;
  float skin=smoothstep(.0,.25,c.r-c.b)*smoothstep(-.05,.1,c.r-c.g);
  c=mix(vec3(Y),c,max(0.,1.+mx.z+mx.w*(1.-st)*(1.-.45*skin*step(0.,mx.w))));
  if(hueR!=0.){vec3 h=r2h(clamp(c,0.,1.));h.x=fract(h.x+hueR);c=hsv(h);}
  return mix(c,c*.80+.115,fade);
}
#endif
#ifdef HSL
vec3 hslAdj(vec3 c){const float hc[8]=float[8](0.,.083,.167,.333,.5,.639,.75,.889);const float hw[8]=float[8](.075,.075,.11,.14,.13,.12,.11,.11);
vec3 h=r2h(clamp(c,0.,1.));vec3 s=vec3(0);float w=0.;for(int i=0;i<8;i++){float d=abs(h.x-hc[i]);d=min(d,1.-d);float k=max(0.,1.-d/hw[i]);s+=hsl[i]*k;w+=k;}
s/=max(w,1e-4);float g=smoothstep(.03,.22,h.y);h.x=fract(h.x+s.x*.09*g);h.y=clamp(h.y*(1.+s.y*g),0.,1.);vec3 r=hsv(h);return clamp(r*(1.+s.z*.75*g),0.,1.);}
#endif
#ifdef HUEC
float hcv(float x,float r){return (texture(HC,vec2(x*.99609+.00195,r)).r*255.-128.)/127.;}
vec3 hueCv(vec3 c){c=clamp(c,0.,1.);vec3 h=r2h(c);float g=smoothstep(.02,.16,h.y)*smoothstep(.01,.1,h.z);
float a=hcv(h.x,.1),b=hcv(h.x,.3),l=hcv(h.x,.5),m=hcv(L(c),.7),n=hcv(h.y,.9);
h.x=fract(h.x+b*.25*g);h.y=clamp(h.y*(1.+a*g*(a>0.?1.6:1.))*(1.+m)*(1.+n),0.,1.);vec3 r=hsv(h);return clamp(l>0.?mix(r,1.-(1.-r)*(1.-r),l*g):r*(1.+l*.85*g),0.,1.);}
#endif
#ifdef SEC
vec3 sec(vec3 c){c=clamp(c,0.,1.);vec3 h=r2h(c);float Y=L(c),f=q0.z,d=abs(h.x-q0.x);d=min(d,1.-d);
float a=q0.y>=.495?1.:(1.-smoothstep(q0.y,q0.y+f*.4+.004,d))*smoothstep(.02,.1,h.y);
a*=smoothstep(q1.x-f-.004,q1.x,h.y)*(1.-smoothstep(q1.y,q1.y+f+.004,h.y))*smoothstep(q1.z-f-.004,q1.z,Y)*(1.-smoothstep(q1.w,q1.w+f+.004,Y));
a=mix(a,1.-a,q0.w);vec3 r=c*vec3(1.+q2.x*.24,1.-q2.y*.18,1.-q2.x*.28);r*=exp2(q2.z*1.5);r=.5+(r-.5)*(1.+q2.w*.85);r=mix(vec3(L(r)),r,max(0.,1.+q3.x*(q3.x>0.?1.5:1.)));
if(q3.y!=0.){vec3 z=r2h(clamp(r,0.,1.));z.x=fract(z.x+q3.y*.5);r=hsv(z);}r=mix(c,clamp(r,0.,1.),a);return q3.z>.5?mix(vec3(L(r)*.35+.12),r,a):r;}
#endif
#ifdef VIG
vec3 vign(vec3 c,vec2 q){vec2 d=abs(q-.5)*2.;d*=mix(vec2(1.),sz/max(sz.x,sz.y)*1.1,max(vg.z,0.));float p=mix(7.,2.,clamp(vg.z+1.,0.,1.)),r=pow(pow(d.x+1e-4,p)+pow(d.y+1e-4,p),1./p),R=mix(.35,1.4,vg.y),f=mix(.04,.85,vg.w),k=smoothstep(R-f,R+f,r);
return vg.x<0.?c*(1.+vg.x*k*.95):mix(c,vec3(1.),vg.x*k*.95);}
#endif
#ifdef MASK
float shape(vec2 q){vec2 d=(q-mB.xy)*sz;float c=cos(mP.x),s=sin(mP.x);d=mat2(c,-s,s,c)*d;vec2 e=max(mB.zw*sz*.5,1.);float f=max(mP.y*min(sz.x,sz.y)*.35,.75);float k;
if(mT==1)k=-d.y;else if(mT==2)k=e.y-abs(d.y);else if(mT==3)k=(1.-length(d/e))*min(e.x,e.y);
else if(mT==4){vec2 g=abs(d)-e+mP.z*min(e.x,e.y);k=mP.z*min(e.x,e.y)-length(max(g,0.))-min(max(g.x,g.y),0.);}
else if(mT==5){vec2 g=d/e*1.18;g.y=-g.y+.12;float z=g.x*g.x+g.y*g.y-1.;k=-(z*z*z-g.x*g.x*g.y*g.y*g.y)*min(e.x,e.y)*.4;}
else{vec2 g=d/e;float an=atan(g.x,-g.y),r=length(g);float w=6.2831853/5.;float z=abs(mod(an+w*.5,w)-w*.5);k=(.5*cos(.314159*2.)/cos(w*.5-z)*1.236-r)*min(e.x,e.y);}
return smoothstep(-f,f,k);}
#endif
#ifdef BLEND
float sl(float b,float s){return s<.5?2.*b*s+b*b*(1.-2.*s):sqrt(b)*(2.*s-1.)+2.*b*(1.-s);}
vec3 setL(vec3 c,float l){c+=l-L(c);float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)),y=L(c);if(n<0.)c=y+(c-y)*y/(y-n);if(x>1.)c=y+(c-y)*(1.-y)/(x-y);return c;}
float sa(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}
vec3 setS(vec3 c,float s){float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));return x>n?(c-n)*s/(x-n):vec3(0);}
vec3 bl(vec3 b,vec3 s){
if(bm==1)return b*s;if(bm==2)return b+s-b*s;if(bm==3)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));if(bm==4)return vec3(sl(b.r,s.r),sl(b.g,s.g),sl(b.b,s.b));
if(bm==5)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));if(bm==6)return min(b/max(1.-s,.001),1.);if(bm==7)return 1.-min((1.-b)/max(s,.001),1.);if(bm==8)return min(b,s);if(bm==9)return max(b,s);
if(bm==10)return min(b+s,1.);if(bm==11)return max(b-s,0.);if(bm==12)return abs(b-s);if(bm==13)return b+s-2.*b*s;
if(bm==14)return setL(setS(s,sa(b)),L(b));if(bm==15)return setL(setS(b,sa(s)),L(b));if(bm==16)return setL(s,L(b));if(bm==17)return setL(b,L(s));return s;}
#endif
#ifdef CUT
float cutA(vec2 q,vec3 g){float s=0.,w=0.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 d=vec2(x,y)*cpx*1.1;vec3 k=texture(T,q+d).rgb-g;float e=exp(-dot(k,k)*42.-float(x*x+y*y)*.16);s+=e*texture(CT,q+d).r;w+=e;}return smoothstep(cutP.x-cutP.y,cutP.x+cutP.y,s/w);}
#endif
void main(){
  vec2 uv=mix(crop.xy,crop.zw,v);
  vec4 c=texture(T,uv);
  vec3 k=c.a>.0005?c.rgb/c.a:vec3(0);
  float m=c.a;
#ifdef SHARP
  vec3 n=(texture(T,uv+vec2(px.x,0)).rgb+texture(T,uv-vec2(px.x,0)).rgb+texture(T,uv+vec2(0,px.y)).rgb+texture(T,uv-vec2(0,px.y)).rgb)*.25;
  k=clamp(k+(c.rgb-n)*sharp,0.,1.);
#endif
#ifdef LOCAL
  vec3 lb=texture(LB,uv).rgb;float yl=L(lb),y0=L(k);
  k=clamp(k+(y0-yl)*clar*1.15*(1.-abs(y0-.5)*1.1),0.,1.);
  float dk=min(lb.r,min(lb.g,lb.b))*.88*haze;k=haze>0.?clamp((k-dk*.72)/(1.-dk*.72),0.,1.):mix(k,vec3(.82,.85,.88),-haze*.5*(1.-.4*y0));
#endif
#ifdef KEY
  float cb=-.1687*k.r-.3313*k.g+.5*k.b,cr=.5*k.r-.4187*k.g-.0813*k.b,kb=-.1687*keyC.r-.3313*keyC.g+.5*keyC.b,kr=.5*keyC.r-.4187*keyC.g-.0813*keyC.b;
  float kd=distance(vec2(cb,cr),vec2(kb,kr));m*=smoothstep(keyP.x,keyP.x+keyP.y+.001,kd);
  float sp=pow(clamp(1.-kd/(keyP.x+keyP.z+.001),0.,1.),1.2);vec3 dsp=k;if(keyC.g>keyC.b&&keyC.g>keyC.r)dsp.g=min(k.g,(k.r+k.b)*.52);else if(keyC.b>keyC.r)dsp.b=min(k.b,(k.r+k.g)*.52);else dsp.r=min(k.r,(k.g+k.b)*.52);
  k=mix(k,dsp,clamp(sp*2.+keyP.z,0.,1.));
#endif
#ifdef GRADE
  k=grade(k);
#endif
#ifdef HSL
  k=hslAdj(k);
#endif
#ifdef CURVE
  k=clamp(k,0.,1.);k=vec3(texture(CV,vec2(k.r*.99609+.00195,.5)).r,texture(CV,vec2(k.g*.99609+.00195,.5)).g,texture(CV,vec2(k.b*.99609+.00195,.5)).b);
#endif
#ifdef HUEC
  k=hueCv(k);
#endif
#ifdef LUT
  k=clamp(k,0.,1.);{float n=float(textureSize(LT,0).x);k=mix(k,texture(LT,k*(n-1.)/n+.5/n).rgb,lutA);}
#endif
#ifdef LUT2
  k=clamp(k,0.,1.);{float n=float(textureSize(LT2,0).x);k=mix(k,texture(LT2,k*(n-1.)/n+.5/n).rgb,lutB);}
#endif
#ifdef SEC
  k=sec(k);
#endif
#ifdef VIG
  k=vign(clamp(k,0.,1.),v);
#endif
#ifdef CUT
  float ca=cutA(uv,c.rgb);
  if(cutM==0)m*=ca;
  else if(cutM==1)k=mix(texture(BB,uv).rgb,k,ca);
  else if(cutM==2)k=mix(cutC,k,ca);
  else if(cutM==3)k=mix(vec3(L(k)),k,ca);
  else if(cutM==4)k=mix(k*.32,k,ca);
  else if(cutM==5)m*=1.-ca;
  if(strW>0.&&(cutM==0||cutM==2)){float e=0.;vec2 as=vec2(sz.y/sz.x,1.)*strW;for(int i=0;i<20;i++){float r=float(i)*.31416;vec2 d=vec2(cos(r),sin(r))*as;e=max(e,texture(CT,uv+d*(crop.zw-crop.xy)).r);e=max(e,texture(CT,uv+d*.55*(crop.zw-crop.xy)).r);}
    float s=smoothstep(.45,.6,e);k=mix(strC,k,ca);m=cutM==0?max(m,s*c.a):m;if(cutM==2)k=mix(mix(cutC,strC,s),k,ca);}
#endif
  k=clamp(k,0.,1.);
#ifdef PMASK
  float pm=texture(PM,uv).r;m*=mix(pm,1.-pm,pmI);
#endif
#ifdef VMASK
  m*=texture(VM,v).a;
#endif
#ifdef MASK
  {float s=shape(v);m*=mB.z<0.?1.-s:s;}
#endif
#ifdef ROUND
  {vec2 e=sz*.5,d=abs(v*sz-e)-e+rad;float s=length(max(d,0.))+min(max(d.x,d.y),0.)-rad;float al=clamp(.5-s,0.,1.);if(brd>0.){float bk=clamp(s+brd+.5,0.,1.);k=mix(k,brC,bk);m=max(m,bk);}m*=al;}
#else
  {vec2 d=min(v,1.-v)*sz;m*=clamp(min(d.x,d.y)+.5,0.,1.);}
#endif
  m*=op;
#ifdef BLEND
  vec4 d=texture(D,gl_FragCoord.xy/res);vec3 cb0=d.a>.0005?d.rgb/d.a:vec3(0);
  o=vec4(k*m*(1.-d.a)+cb0*d.a*(1.-m)+m*d.a*bl(cb0,k),m+d.a-m*d.a);
#else
  o=vec4(k*m,m);
#endif
}`;

const BLUR = PRE + `uniform vec2 dir;void main(){vec4 s=texture(T,v)*.1964825;vec2 d1=dir*1.41176,d2=dir*3.29412,d3=dir*5.17647;s+=(texture(T,v+d1)+texture(T,v-d1))*.2969069;s+=(texture(T,v+d2)+texture(T,v-d2))*.0944703;s+=(texture(T,v+d3)+texture(T,v-d3))*.0103813;o=s;}`;
const COPY = PRE + `void main(){o=texture(T,v)*a;}`;
const SKIN = PRE + `uniform float amt;void main(){vec4 c=texture(T,v);vec3 k=c.rgb/max(c.a,.001);float cb=-.169*k.r-.331*k.g+.5*k.b,cr=.5*k.r-.419*k.g-.081*k.b;float sk=smoothstep(.012,.05,cr)*smoothstep(.24,.17,cr)*smoothstep(.02,-.03,cb)*smoothstep(-.26,-.2,cb);
vec3 s=c.rgb;float w=1.;for(int i=0;i<40;i++){float r=float(i)*2.39996,d=sqrt(float(i)+.5)*1.25;vec2 u=v+vec2(cos(r),sin(r))*d*R*b;vec3 x=texture(T,u).rgb;vec3 e=x-c.rgb;float g=exp(-dot(e,e)*170.);s+=x*g;w+=g;}s/=w;vec3 fin=mix(s,c.rgb,.16);o=vec4(mix(c.rgb,fin*(1.+.035*sk),amt*(.25+.75*sk)),c.a);}`;
const SHADOW = PRE + `uniform vec2 sz;uniform float rad,sf,op;void main(){vec2 e=sz*.5,d=abs(v*(sz+sf*4.)-e-sf*2.)-e+rad;float s=length(max(d,0.))+min(max(d.x,d.y),0.)-rad;float k=smoothstep(sf*1.6,-sf*1.1,s)*op;o=vec4(C1*k,k);}`;
const MIXMASK = PRE + `uniform sampler2D K;void main(){float k=texture(K,v).r*a;o=mix(texture(T,v),texture(U,v),k);}`;
const MASKONLY = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform vec2 sz;uniform int mT;uniform vec4 mB;uniform vec3 mP;uniform float inv;
SHAPE
void main(){float s=shape(v);o=vec4(vec3(inv>.5?1.-s:s),1.);}`;

export class Engine {
  constructor(canvas) {
    this.cv = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error('webgl2');
    this.progs = {}; this.pool = []; this.cache = new Map(); this.frame = 0; this.luts = new Map();
    this.maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.white = this.tex(1, 1, new Uint8Array([255, 255, 255, 255]));
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }
  // ---- 低レベル ----
  tex(w, h, data = null, linear = true) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.params(gl.TEXTURE_2D, linear);
    return t;
  }
  params(target, linear = true, mip = false) {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  }
  prog(key, fs) {
    let p = this.progs[key];
    if (p) return p;
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`シェーダー ${key}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const id = gl.createProgram();
    gl.attachShader(id, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(id, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(id, 0, 'q');
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`シェーダー ${key}: ${gl.getProgramInfoLog(id)}`);
    const u = {};
    const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(id, i); u[a.name.replace('[0]', '')] = { loc: gl.getUniformLocation(id, a.name), type: a.type }; }
    return (this.progs[key] = { id, u });
  }
  /** 四角形を1枚描く。uniform は型に合わせて自動で設定 */
  draw(p, uni, target, blend = false) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.cv.width, target ? target.h : this.cv.height);
    gl.useProgram(p.id);
    let unit = 0;
    for (const [k, val] of Object.entries(uni)) {
      const u = p.u[k];
      if (!u || val === undefined || val === null) continue;
      switch (u.type) {
        case gl.FLOAT: val.length ? gl.uniform1fv(u.loc, val) : gl.uniform1f(u.loc, +val); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, val); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, val); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, val); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, val); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, val); break;
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, val.tex || val); gl.uniform1i(u.loc, unit++); break;
        case gl.SAMPLER_3D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, val); gl.uniform1i(u.loc, unit++); break;
      }
    }
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }
  rt(w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const i = this.pool.findIndex((r) => !r.busy && r.w === w && r.h === h);
    let r = this.pool[i];
    if (!r) {
      const gl = this.gl;
      r = { w, h, tex: this.tex(w, h), fbo: gl.createFramebuffer() };
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, r.tex, 0);
      this.pool.push(r);
    }
    r.busy = true; r.used = this.frame;
    return r;
  }
  free(...rs) { for (const r of rs) if (r) r.busy = false; }
  clear(rt, c = [0, 0, 0, 0]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt ? rt.fbo : null);
    gl.clearColor(c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  /** フレームの終わりに、しばらく使っていない作業用テクスチャを捨てる */
  sweep() {
    this.frame++;
    const gl = this.gl, old = this.frame - 90;
    this.pool = this.pool.filter((r) => { if (r.busy || r.used > old) return true; gl.deleteTexture(r.tex); gl.deleteFramebuffer(r.fbo); return false; });
    if (this.cache.size > 60) for (const [k, e] of this.cache) if (e.used < this.frame - 400) this.drop(k);
  }
  // ---- 素材テクスチャ ----
  /** key ごとに保持。ver が変わったときだけ送り直す */
  upload(key, src, w, h, ver = 0, mip = false) {
    const gl = this.gl;
    let e = this.cache.get(key);
    if (e && e.ver === ver && ver !== -1) { e.used = this.frame; return e; }
    if (!e) { e = { tex: gl.createTexture(), w: 0, h: 0 }; this.cache.set(key, e); }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (e.w === w && e.h === h && !mip) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    if (!e.w || e.mip !== mip) this.params(gl.TEXTURE_2D, true, mip);
    Object.assign(e, { w, h, ver, mip, used: this.frame });
    return e;
  }
  /** 1チャンネルのマスク */
  uploadMask(key, data, w, h, ver) {
    const gl = this.gl;
    let e = this.cache.get(key);
    if (e && e.ver === ver) { e.used = this.frame; return e; }
    if (!e) { e = { tex: gl.createTexture() }; this.cache.set(key, e); }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    this.params(gl.TEXTURE_2D);
    Object.assign(e, { w, h, ver, used: this.frame });
    return e;
  }
  drop(key) { const e = this.cache.get(key); if (e) { this.gl.deleteTexture(e.tex); this.cache.delete(key); } }
  lut3d(key, n, data) {
    let t = this.luts.get(key);
    if (t) return t;
    const gl = this.gl;
    t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.params(gl.TEXTURE_3D);
    this.luts.set(key, t);
    return t;
  }
  // ---- まとまった処理 ----
  /** ガウスぼかし。大きい半径は縮小してから */
  blur(src, w, h, r) {
    const k = Math.min(1, Math.max(0.06, 5 / Math.max(r, 1)));
    const W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
    const p = this.prog('blur', BLUR);
    let A = this.rt(W, H), B = this.rt(W, H);
    this.draw(this.prog('copy', COPY), { M: FULL, T: src, a: 1 }, A);
    const s = (r * k) / 2.4;
    const n = Math.min(5, Math.max(1, Math.ceil((s * s) / 1.9)));
    const st = Math.max(0.35, s / Math.sqrt(n) / 1.25);
    for (let i = 0; i < n; i++) {
      this.draw(p, { M: FULL, T: A, dir: [st / W, 0] }, B);
      this.draw(p, { M: FULL, T: B, dir: [0, st / H] }, A);
    }
    this.free(B);
    return A;
  }
  gen(id, w, h, t, props = {}) {
    const g = GEN[id] || GEN.solid, r = this.rt(w, h), d = { ...g[3], ...props };
    this.draw(this.prog('gen.' + id, PRE + g[2] + 'void main(){o=gen(v);}'), { M: FULL, R: [w, h], t, a: 1, b: d.b || 0, C1: rgb01(d.c1), C2: rgb01(d.c2), C3: rgb01(d.c3), T: this.white, U: this.white }, r);
    return r;
  }
  /** 効果を1つかけて新しい RT を返す（元は解放） */
  fx(src, f, t, beat = 0) {
    const d = FX[f.id];
    if (!d) return src;
    const a = f.a ?? d[3];
    if (f.id === 'gauss') { const r = this.blur(src, src.w, src.h, a * src.h * 0.06); this.free(src); return r; }
    const out = this.rt(src.w, src.h), c = { ...d[4], ...f };
    this.draw(this.prog('fx.' + f.id, PRE + d[2] + 'void main(){o=fx(v);}'), { M: FULL, T: src, U: this.white, R: [src.w, src.h], t: t * (f.sp || 1), a, b: beat, C1: rgb01(c.c1), C2: rgb01(c.c2), P1: f.p1 ?? d[5]?.[0]?.[3] ?? 0.5, P2: f.p2 ?? d[5]?.[1]?.[3] ?? 0.5, P3: f.p3 ?? d[5]?.[2]?.[3] ?? 0.5 }, out);
    if (f.mask?.type) { const m = this.shapeMask(Math.round(src.w / 2), Math.round(src.h / 2), f.mask), r = this.mixMask(src, out, m, 1); this.free(src, out, m); return r; } // 効果の範囲をマスクでしぼる
    this.free(src);
    return out;
  }
  trans(A, B, id, p, out) {
    const d = TRANS[id] || TRANS.fade;
    this.draw(this.prog('tr.' + (TRANS[id] ? id : 'fade'), PRE + TRPRE + d[2] + 'void main(){o=tr(v);}'), { M: FULL, T: A, U: B, R: [out.w, out.h], p, t: p, a: 1 }, out);
  }
  /** マスクの形を白黒の RT にする */
  shapeMask(w, h, m) {
    const r = this.rt(w, h);
    const body = LAYER.slice(LAYER.indexOf('float shape('), LAYER.indexOf('#endif\n#ifdef BLEND\nfloat sl'));
    this.draw(this.prog('maskonly', MASKONLY.replace('SHAPE', body)), { M: FULL, sz: [w, h], ...maskUni(m), inv: m.inv ? 1 : 0 }, r);
    return r;
  }
  /** マスク a に、b を足す（add）・引く（sub）・重なった所だけ残す（and） */
  combine(a, b, mode) { const r = this.rt(a.w, a.h); this.draw(this.prog('comb', PRE + 'uniform int md;void main(){float x=texture(T,v).a,y=texture(U,v).a;float k=md==1?x*(1.-y):md==2?x*y:max(x,y);o=vec4(k);}'), { M: FULL, T: a, U: b, md: mode === 'sub' ? 1 : mode === 'and' ? 2 : 0 }, r); return r; }
  /** アルファを反転する */
  invA(a) { const r = this.rt(a.w, a.h); this.draw(this.prog('inva', PRE + 'void main(){o=vec4(1.-texture(T,v).a);}'), { M: FULL, T: a }, r); this.free(a); return r; }
  /** 色を白黒マスクの値に（トラックマット用） */
  toMask(a, luma) { const r = this.rt(a.w, a.h); this.draw(this.prog('tomask', PRE + 'uniform float lu;void main(){vec4 c=texture(T,v);o=vec4(lu>.5?L(c.rgb):c.a);}'), { M: FULL, T: a, lu: luma ? 1 : 0 }, r); return r; }
  /** dst の上に、マスクの範囲だけ src を重ねた新しい RT */
  mixMask(dst, src, mask, a = 1) {
    const r = this.rt(dst.w, dst.h);
    this.draw(this.prog('mixmask', MIXMASK), { M: FULL, T: dst, U: src, K: mask, a }, r);
    return r;
  }
  /** 上に、mask の形（または明るさ）で src を切り抜いたものを返す */
  matte(src, mask, luma, inv) { const r = this.rt(src.w, src.h); this.draw(this.prog('matte', PRE + 'uniform float lm,iv;void main(){vec4 s=texture(T,v),m=texture(U,v);float a=lm>.5?dot(m.rgb,vec3(.2126,.7152,.0722)):m.a;o=s*mix(a,1.-a,iv);}'), { M: FULL, T: src, U: mask, R: [src.w, src.h], lm: luma ? 1 : 0, iv: inv ? 1 : 0 }, r); return r; }
  copy(src, out, a = 1, blend = false) { this.draw(this.prog('copy', COPY), { M: FULL, T: src, a }, out, blend); }
  /** 左に a、右に b を並べて見せる */
  wipe(a, b, x = 0.5, vert = false) { const r = this.rt(a.w, a.h); this.draw(this.prog('wipe', PRE + 'uniform float x,vt;void main(){float d=(vt>.5?v.y:v.x)-x;float w=1.2/(vt>.5?R.y:R.x);o=abs(d)<w?vec4(1.):d<0.?texture(T,v):texture(U,v);}'), { M: FULL, T: a, U: b, R: [a.w, a.h], x, vt: vert ? 1 : 0 }, r); return r; }
  present(rt) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.draw(this.prog('copy', COPY), { M: FLIP, T: rt, a: 1 }, null); }
  read(rt) {
    const gl = this.gl, d = new Uint8Array(rt.w * rt.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
    gl.readPixels(0, 0, rt.w, rt.h, gl.RGBA, gl.UNSIGNED_BYTE, d);
    return d;
  }

  /**
   * 1枚のレイヤーを dst に重ねる
   * s: {tex,w,h} 素材  g: {m 行列, w,h 表示サイズpx}  o: 見た目の設定
   */
  layer(dst, s, g, o) {
    let src = s.tex ? s : { tex: s }, tmp = [];
    let crop = o.crop ? [o.crop.l, o.crop.t, 1 - o.crop.r, 1 - o.crop.b] : [0, 0, 1, 1];
    const pw = Math.min(s.w, Math.max(8, Math.round(g.w / Math.max(0.05, crop[2] - crop[0]))));
    const ph = Math.min(s.h, Math.max(8, Math.round(g.h / Math.max(0.05, crop[3] - crop[1]))));
    if (o.skin > 0) {
      const w = Math.min(pw, 1440), h = Math.min(ph, 1440), r = this.rt(w, h);
      this.draw(this.prog('skin', SKIN), { M: FULL, T: src, R: [1 / w, 1 / h], b: Math.max(1, Math.min(w, h) / 620), amt: o.skin }, r);
      tmp.push(r); src = r;
    }
    if (o.blur > 0) { const r = this.blur(src, pw, ph, o.blur * Math.min(g.w, g.h) * 0.09); tmp.push(r); src = r; }
    if (o.flipH) crop = [crop[2], crop[1], crop[0], crop[3]];
    if (o.flipV) crop = [crop[0], crop[3], crop[2], crop[1]];
    // 効果つきのレイヤーは、いったん単体で仕上げてから変形する
    const multi = o.fx && o.fx.length;
    const def = [], u = { T: src, crop, px: [1 / s.w, 1 / s.h], sz: [g.w, g.h], res: [dst.w, dst.h], op: multi ? 1 : o.op ?? 1 };
    const G = o.grade || {};
    if (o.sharp || G.sharp) { def.push('SHARP'); u.sharp = (o.sharp || G.sharp) * 2.4; u.px = [Math.max(1 / s.w, 0.8 / g.w), Math.max(1 / s.h, 0.8 / g.h)]; }
    if (G.clarity || G.dehaze) { const b = this.blur(src, pw, ph, Math.min(g.w, g.h) * 0.05); tmp.push(b); def.push('LOCAL'); Object.assign(u, { LB: b, clar: G.clarity || 0, haze: G.dehaze || 0 }); }
    if (GKEYS.some((k) => G[k]) || o.wheels) { def.push('GRADE'); Object.assign(u, gradeUni(G, o.wheels)); }
    if (o.hsl) { def.push('HSL'); u.hsl = o.hsl; }
    if (o.curve) { def.push('CURVE'); u.CV = o.curve; }
    if (o.huec) { def.push('HUEC'); u.HC = o.huec; }
    if (o.sec) { const q = o.sec; def.push('SEC'); u.q0 = [q.h, q.w, q.soft ?? 0.15, q.inv ? 1 : 0]; u.q1 = [q.s0, q.s1, q.l0, q.l1]; u.q2 = [q.temp || 0, q.tint || 0, q.exp || 0, q.con || 0]; u.q3 = [q.sat || 0, q.hue || 0, q.show ? 1 : 0, 0]; }
    if (o.vig) { def.push('VIG'); u.vg = o.vig; }
    if (o.look) { def.push('LUT'); u.LT = o.look.tex; u.lutA = o.look.a; }
    if (o.lut) { def.push('LUT2'); u.LT2 = o.lut.tex; u.lutB = o.lut.a; }
    if (o.key) { def.push('KEY'); u.keyC = rgb01(o.key.color); u.keyP = [o.key.sim, o.key.smooth, o.key.spill, 0]; }
    if (o.cut) {
      def.push('CUT');
      let bb = this.white;
      if (o.cut.mode === 1) { bb = this.blur(src, pw, ph, (o.cut.amt ?? 0.5) * Math.min(g.w, g.h) * 0.07); tmp.push(bb); }
      Object.assign(u, { CT: o.cut.tex, cpx: [1 / o.cut.w, 1 / o.cut.h], cutP: [0.5 - (o.cut.grow || 0) * 0.4, 0.06 + (o.cut.soft ?? 0.3) * 0.42, 0, 0], cutM: o.cut.mode, cutC: rgb01(o.cut.color || '#ffffff'), BB: bb, strW: o.cut.stroke || 0, strC: rgb01(o.cut.strokeColor || '#ffffff') });
    }
    if (o.pmask) { def.push('PMASK'); u.PM = o.pmask.tex; u.pmI = o.pmask.inv ? 1 : 0; }
    if (o.vmask) { def.push('VMASK'); u.VM = o.vmask.tex; }
    if (o.mask) { def.push('MASK'); Object.assign(u, maskUni(o.mask)); if (o.mask.inv) u.mB = [u.mB[0], u.mB[1], -Math.abs(u.mB[2]), u.mB[3]]; }
    if (o.radius || o.border) { def.push('ROUND'); u.rad = (o.radius || 0) * Math.min(g.w, g.h) * 0.5; u.brd = (o.border || 0) * Math.min(g.w, g.h); u.brC = rgb01(o.borderColor || '#ffffff'); }
    if (o.shadow && !multi) this.shadow(dst, g, o);
    const bm = BI[o.blend] || 0;
    if (multi) {
      const k = Math.min(1, 1600 / Math.max(g.w, g.h, 1));
      let L = this.rt(Math.max(4, g.w * k), Math.max(4, g.h * k));
      this.clear(L);
      this.draw(this.lp(def), { ...u, M: FULL, sz: [L.w, L.h] }, L, true);
      for (const f of o.fx) L = this.fx(L, f, o.t || 0, o.beat || 0);
      tmp.push(L);
      if (o.shadow) this.shadow(dst, g, o);
      const d2 = [], u2 = { T: L, crop: [0, 0, 1, 1], px: [1 / L.w, 1 / L.h], sz: [g.w, g.h], res: [dst.w, dst.h], op: o.op ?? 1, M: g.m };
      this.finish(dst, d2, u2, bm, tmp);
    } else this.finish(dst, def, { ...u, M: g.m }, bm, tmp);
    this.free(...tmp);
  }
  lp(def) { const k = 'layer.' + def.join('.'); return this.progs[k] || this.prog(k, LAYER.replace('precision highp float;', def.map((d) => `\n#define ${d}`).join('') + '\nprecision highp float;')); }
  finish(dst, def, u, bm, tmp) {
    if (!bm) return this.draw(this.lp(def), u, dst, true);
    const D = this.rt(dst.w, dst.h);
    this.copy(dst, D);
    tmp.push(D);
    this.draw(this.lp([...def, 'BLEND']), { ...u, D, bm }, dst, false);
  }
  shadow(dst, g, o) {
    const s = o.shadow, sf = Math.max(1, s.blur * Math.min(g.w, g.h) * 0.25), k = [(g.w + sf * 4) / g.w, (g.h + sf * 4) / g.h];
    const m = g.m.slice();
    const ox = (s.x || 0) * Math.min(g.w, g.h), oy = (s.y || 0) * Math.min(g.w, g.h);
    const M = mul(translate((ox / dst.w) * 2, (oy / dst.h) * 2), mul(m, [k[0], 0, 0, 0, k[1], 0, (1 - k[0]) / 2, (1 - k[1]) / 2, 1]));
    this.draw(this.prog('shadow', SHADOW), { M, sz: [g.w, g.h], rad: (o.radius || 0) * Math.min(g.w, g.h) * 0.5, sf, op: (s.op ?? 0.5) * (o.op ?? 1), C1: rgb01(s.color || '#000000') }, dst, true);
  }
  /** 下にある絵全体に色調整をかける（調整レイヤー） */
  adjust(dst, o, mask) {
    const src = this.rt(dst.w, dst.h);
    this.copy(dst, src);
    const tmp = this.rt(dst.w, dst.h);
    this.clear(tmp);
    this.layer(tmp, { tex: src.tex, w: src.w, h: src.h }, { m: FULL, w: dst.w, h: dst.h }, { ...o, blend: 'normal', op: 1, mask: null, pmask: null, vmask: null });
    if (mask) { const r = this.mixMask(src, tmp, mask, o.op ?? 1); this.copy(r, dst); this.free(r); }
    else { this.copy(src, dst); this.copy(tmp, dst, o.op ?? 1, true); }
    this.free(src, tmp);
  }
}

const GKEYS = ['exposure', 'contrast', 'bright', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'sat', 'vib', 'fade', 'hue'];
function gradeUni(g, w) {
  const e = 2 ** ((g.exposure || 0) * 2), t = g.temp || 0, n = g.tint || 0;
  const W = w || {}, l = W.l || [0, 0, 0, 0], m = W.m || [0, 0, 0, 0], h = W.h || [0, 0, 0, 0];
  return {
    gain: [e * 2 ** (t * 0.55 + n * 0.12), e * 2 ** (-n * 0.35), e * 2 ** (-t * 0.75 + n * 0.12)],
    tone: [g.highlights || 0, g.shadows || 0, g.whites || 0, g.blacks || 0],
    mx: [g.contrast || 0, g.bright || 0, g.sat || 0, g.vib || 0],
    fade: g.fade || 0, hueR: (g.hue || 0) * 0.5,
    lift: [0, 1, 2].map((i) => l[i] * 0.28 + l[3] * 0.2),
    gam: [0, 1, 2].map((i) => 2 ** (-(m[i] * 0.9 + m[3] * 0.9))),
    mul: [0, 1, 2].map((i) => 1 + h[i] * 0.45 + h[3] * 0.4),
  };
}
const MT = { linear: 1, mirror: 2, circle: 3, rect: 4, heart: 5, star: 6 };
const maskUni = (m) => ({ mT: MT[m.type] || 3, mB: [0.5 + (m.x || 0), 0.5 + (m.y || 0), m.w ?? 0.6, m.h ?? 0.6], mP: [((m.rot || 0) * Math.PI) / 180, m.feather ?? 0.1, m.round ?? 0] });

// ---- 行列（列優先の3×3） ----
export function mul(a, b) {
  const r = new Array(9);
  for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) r[c * 3 + i] = a[i] * b[c * 3] + a[3 + i] * b[c * 3 + 1] + a[6 + i] * b[c * 3 + 2];
  return r;
}
export const translate = (x, y) => [1, 0, 0, 0, 1, 0, x, y, 1];
/** 中心(cx,cy)、大きさ(w,h)、角度deg の四角形 → 画面座標 */
export function quad(W, H, cx, cy, w, h, deg = 0, pin) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const pt = (x, y) => { const X = (x - 0.5) * w, Y = (y - 0.5) * h; return [cx + X * c - Y * s, cy + X * s + Y * c]; };
  const clip = [2 / W, 0, 0, 0, 2 / H, 0, -1, -1, 1];
  if (pin) {
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y], i) => pt(x + pin[i][0], y + pin[i][1]));
    return { m: mul(clip, square2quad(q)), w, h, pts: q };
  }
  const pts = [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)];
  const m = [w * c, w * s, 0, -h * s, h * c, 0, pts[0][0], pts[0][1], 1];
  return { m: mul(clip, m), w: Math.max(1, w), h: Math.max(1, h), pts };
}
function square2quad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const d = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d;
  return [x1 - x0 + g * x1, y1 - y0 + g * y1, g, x3 - x0 + h * x3, y3 - y0 + h * y3, h, x0, y0, 1];
}
