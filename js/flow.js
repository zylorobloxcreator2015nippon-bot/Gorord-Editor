// コマの補間：2枚の絵の間で物がどう動いたかを見積もり、間のコマを作る。滑らかなつなぎ（モーフ）にも使う
import { Engine } from './gl.js';
import { PRE } from './shaders.js';

const FULL = [2, 0, 0, 0, 2, 0, -1, -1, 1];
/** T,U=2枚の絵（縮小版） K=前の段の動き。動きは画面の幅・高さを1とした長さで持つ */
const MATCH = PRE + `uniform sampler2D K;uniform vec2 px;uniform float rad,first,st;
float sad(vec2 q,vec2 f){float s=0.,w=0.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 d=vec2(x,y)*px;vec2 z=q+d+f;float in_=step(0.,z.x)*step(0.,z.y)*step(z.x,1.)*step(z.y,1.);vec3 e=abs(texture(T,q+d).rgb-texture(U,z).rgb);float g=1.-.09*float(x*x+y*y);s+=(dot(e,vec3(.4,.5,.3))+(1.-in_)*.35)*g;w+=g;}return s/w;}
void main(){vec2 b0=vec2(0);float bs=sad(v,vec2(0))-.004;
if(first<.5){vec2 c[6];vec2 k=1./vec2(textureSize(K,0));c[0]=texture(K,v).xy;c[1]=texture(K,v+vec2(k.x,0)).xy;c[2]=texture(K,v-vec2(k.x,0)).xy;c[3]=texture(K,v+vec2(0,k.y)).xy;c[4]=texture(K,v-vec2(0,k.y)).xy;c[5]=vec2(0);for(int i=0;i<5;i++){float s=sad(v,c[i])+length(c[i]-c[0])*.05-(i==0?.0015:0.);if(s<bs){bs=s;b0=c[i];}}}
int r=int(rad);vec2 c0=b0;for(int y=-r;y<=r;y++)for(int x=-r;x<=r;x++){if(x==0&&y==0)continue;vec2 f=c0+vec2(x,y)*px*st;float s=sad(v,f)+length(vec2(x,y))*.0007;if(s<bs){bs=s;b0=f;}}o=vec4(b0,bs,1.);}`;
/** 仲間外れの動きを、まわりに合わせる */
const SMOOTH = PRE + `uniform vec2 px;void main(){vec3 c[9];int n=0;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){c[n]=texture(T,v+vec2(x,y)*px).xyz;n++;}float best=1e9;vec3 b0=c[4];for(int i=0;i<9;i++){float s=0.;for(int j=0;j<9;j++)s+=distance(c[i].xy,c[j].xy);s*=1.+c[i].z*2.;if(s<best){best=s;b0=c[i];}}vec2 a0=vec2(0);float w=0.;for(int i=0;i<9;i++){float g=exp(-distance(c[i].xy,b0.xy)*220.);a0+=c[i].xy*g;w+=g;}o=vec4(a0/w,b0.z,1.);}`;
/** 前後の動きから、k（0〜1）の時刻の絵を作る */
const WARP = PRE + `uniform sampler2D F,G;uniform float k;void main(){vec3 f=texture(F,v).xyz,g=texture(G,v).xyz;vec2 z0=-(1.-k)*k*f.xy+k*k*g.xy,z1=(1.-k)*(1.-k)*f.xy-k*(1.-k)*g.xy;vec2 u0=v+z0,u1=v+z1;vec4 x=texture(T,clamp(u0,.0005,.9995)),y=texture(U,clamp(u1,.0005,.9995));
float i0=step(0.,u0.x)*step(0.,u0.y)*step(u0.x,1.)*step(u0.y,1.),i1=step(0.,u1.x)*step(0.,u1.y)*step(u1.x,1.)*step(u1.y,1.);vec2 bk=texture(G,v+f.xy).xy,fk=texture(F,v+g.xy).xy;float ca=exp(-distance(-bk,f.xy)*45.)*i0+.02,cb=exp(-distance(-fk,g.xy)*45.)*i1+.02;
float w0=(1.-k)*ca,w1=k*cb;vec4 m=(x*w0+y*w1)/(w0+w1);float e=distance(x.rgb,y.rgb);vec4 alt=k<.5?texture(T,v):texture(U,v);vec4 keep=ca>cb?x:y;m=mix(m,keep,smoothstep(.22,.5,e)*step(.3,max(ca,cb)));m=mix(m,alt,smoothstep(.42,.75,e)*(1.-step(.3,max(ca,cb))));o=m;}`;

Object.assign(Engine.prototype, {
  /** 小数の入る作業用テクスチャ。使えない端末では null */
  half() { if (this._hf === undefined) this._hf = !!(this.gl.getExtension('EXT_color_buffer_float') || this.gl.getExtension('EXT_color_buffer_half_float')); return this._hf; },
  frt(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); const P = (this.fpool ||= []); let r = P.find((x) => !x.busy && x.w === w && x.h === h); if (r) { r.busy = true; return r; }
    const gl = this.gl, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); this.params(gl.TEXTURE_2D, true); r = { w, h, tex, fbo: gl.createFramebuffer(), busy: true }; gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this._hf = false; return null; } P.push(r); return r;
  },
  /** A→B と B→A の動き。{F, G} */
  flow(A, B, long = 420) {
    if (!this.half()) return null; const k = Math.min(1, long / Math.max(A.w, A.h)), W = Math.max(16, Math.round(A.w * k)), H = Math.max(16, Math.round(A.h * k)), L = [], pyr = (s) => { let cur = s, l = []; let w = W, h = H; const pre = []; let cw = s.w, ch = s.h; while (cw > W * 2.2) { cw /= 2; ch /= 2; const r = this.rt(cw, ch); this.copy(cur, r); pre.push(r); cur = r; } for (let i = 0; i < 6; i++) { const r = this.rt(w, h); this.copy(cur, r); l.push(r); cur = r; w = Math.round(w / 2); h = Math.round(h / 2); if (Math.min(w, h) < 9) break; } this.free(...pre); return l; };
    const a = pyr(A), b = pyr(B), pm = this.prog('fl.match', MATCH), ps = this.prog('fl.smooth', SMOOTH); void L;
    const run = (x, y) => { let f = null; for (let i = x.length - 1; i >= 0; i--) { const w = x[i].w, h = x[i].h, r = this.frt(w, h); if (!r) return null; const px = [1 / w, 1 / h]; this.draw(pm, { M: FULL, T: x[i], U: y[i], K: f || this.white, px, rad: i === x.length - 1 ? 3 : i > 1 ? 2 : 1, first: f ? 0 : 1, st: 1 }, r); if (i < 2) { const r2 = this.frt(w, h); this.draw(pm, { M: FULL, T: x[i], U: y[i], K: r, px, rad: 1, first: 0, st: 0.5 }, r2); this.ffree(r); const s = this.frt(w, h); this.draw(ps, { M: FULL, T: r2, px }, s); this.ffree(r2, f); f = s; continue; } const s = this.frt(w, h); this.draw(ps, { M: FULL, T: r, px }, s); this.ffree(r, f); f = s; } return f; };
    const F = run(a, b), G = F && run(b, a); this.free(...a, ...b); return G ? { F, G } : null;
  },
  ffree(...l) { for (const r of l) if (r) r.busy = false; },
  /** k の時刻のコマを作って新しい RT を返す */
  between(A, B, fl, k, w = A.w, h = A.h) { const r = this.rt(w, h); if (fl) this.draw(this.prog('fl.warp', WARP), { M: FULL, T: A, U: B, F: fl.F, G: fl.G, k }, r); else this.draw(this.prog('fl.mix', PRE + 'uniform float k;void main(){o=mix(texture(T,v),texture(U,v),k);}'), { M: FULL, T: A, U: B, k }, r); return r; },
  /** 2枚がどれくらい違うか（0〜1）。場面が変わったかどうかの判断に使う */
  differ(A, B) { const a = this.rt(64, 36), b = this.rt(64, 36), r = this.rt(8, 8); this.copy(A, a); this.copy(B, b); this.draw(this.prog('fl.diff', PRE + 'void main(){vec3 s=vec3(0);for(int y=0;y<5;y++)for(int x=0;x<8;x++){vec2 d=v+(vec2(x,y)/vec2(8.,5.)-.5)/8.;s+=abs(texture(T,d).rgb-texture(U,d).rgb);}o=vec4(s/40.,1.);}'), { M: FULL, T: a, U: b }, r); const p = this.read(r); this.free(a, b, r); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1] + p[i + 2]; return s / (p.length * 0.75) / 255; },
});
/** 切り替え「モーフ」：前後の絵の動きをつないで、切れ目を目立たなくする */
const trans = Engine.prototype.trans;
Engine.prototype.trans = function (A, B, id, p, out) { if (id !== 'morph') return trans.call(this, A, B, id, p, out); const fl = this.flow(A, B, 260), k = p * p * (3 - 2 * p), r = this.between(A, B, fl, k); this.copy(r, out); this.free(r); if (fl) this.ffree(fl.F, fl.G); };
