// 効果・トランジション・背景ジェネレーターのGLSL。どれも uv は左上が (0,0)
import { FX2, GEN2, TRANS2 } from './shaders2.js';

export const PRE = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D T,U; uniform vec2 R; uniform float t,a,b,p; uniform vec3 C1,C2,C3; uniform float P1,P2,P3;
#define PI 3.14159265
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h2(vec2 q){q=fract(q*vec2(123.34,456.21));q+=dot(q,q+45.32);return fract(q.x*q.y);}
vec2 h22(vec2 q){float n=h2(q);return vec2(n,h2(q+n+17.3));}
float vn(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 q){float s=0.,w=.5;for(int i=0;i<5;i++){s+=w*vn(q);q=mat2(.8,.6,-.6,.8)*q*2.03+17.1;w*=.5;}return s;}
vec4 S(vec2 q){return texture(T,clamp(q,.0005,.9995));}
vec2 mir(vec2 q){return 1.-abs(mod(q,2.)-1.);}
float L(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
mat2 rot(float x){float c=cos(x),s=sin(x);return mat2(c,-s,s,c);}
float asp(){return R.x/R.y;}
vec3 scr(vec3 x,vec3 y){return 1.-(1.-clamp(x,0.,1.))*(1.-clamp(y,0.,1.));}
`;

/** 効果: [名前, 分類, GLSL, 初期の強さ, 追加項目] — fx(q) が1画素の色を返す */
export const FX = {
  glitch: ['グリッチ', 'デジタル', `vec4 fx(vec2 q){float k=floor(t*12.),on=step(1.-(.3+.6*a),h1(k));float row=floor(q.y*(8.+24.*h1(k+3.)));
float sh=(h2(vec2(row,k))-.5)*step(.72-.3*a,h2(vec2(row+9.,k)))*.24*a*on,sp=(.003+.018*a)*(on*.8+.2);vec2 d=vec2(sh,0);vec4 c=S(q+d);
c.r=S(q+d+vec2(sp,0)).r;c.b=S(q+d-vec2(sp,0)).b;float bl=step(.985-.04*a,h2(vec2(floor(q.y*60.),k)))*on;c.rgb+=bl*.25*vec3(.2,1.,.9)*c.a;return c;}`, 0.6],
  rgb: ['色ずれ', 'デジタル', `vec4 fx(vec2 q){vec2 d=(q-.5)*.05*a+vec2(.006*a,0);vec4 c=S(q);c.r=S(q+d).r;c.b=S(q-d).b;return c;}`, 0.5],
  vhs: ['VHSテープ', 'レトロ', `vec4 fx(vec2 q){float n=vn(vec2(q.y*6.,t*3.))-.5,tear=smoothstep(.06,.0,abs(fract(q.y-t*.12)-.5));
q.x+=n*.007*a+tear*(vn(vec2(q.y*90.,t*20.))-.5)*.05*a+step(.965,q.y)*(vn(vec2(q.y*200.,t*30.))-.5)*.1*a;vec4 c=S(q);vec3 ch=vec3(0);
for(int i=-4;i<=4;i++)ch+=S(q+vec2(float(i)*.004*a+.004*a,0)).rgb;ch/=9.;float Y=L(c.rgb);c.rgb=mix(c.rgb,vec3(Y)+(ch-L(ch))*1.25,a);
c.rgb*=1.-.14*a*(.5+.5*sin(q.y*R.y*1.5));c.rgb+=(h2(q*R+fract(t)*91.)-.5)*.13*a+tear*.05*a;c.rgb=mix(c.rgb,c.rgb*vec3(1.04,.98,1.08)+.025,a);return c;}`, 0.7],
  film: ['古い映画', 'レトロ', `vec4 fx(vec2 q){float k=floor(t*16.);q+=(vec2(h1(k),h1(k+7.))-.5)*.006*a;vec4 c=S(q);float Y=L(c.rgb);c.rgb=mix(c.rgb,Y*vec3(1.08,.95,.76),a*.85);
float x=q.x*asp();for(int i=0;i<3;i++){float s=h1(k*.37+float(i)*9.);float X=h1(floor(k/3.)+float(i)*5.)*asp();c.rgb+=(s>.55?1.:0.)*smoothstep(.0016,.0,abs(x-X-.002*sin(q.y*9.)))*.35*a;}
vec2 g=floor(vec2(x,q.y)*26.);float d=h2(g+k);vec2 f=fract(vec2(x,q.y)*26.)-h22(g+k);if(d>.988)c.rgb-=smoothstep(.16,.02,length(f*vec2(1.,1.+2.*h1(d*9.))))*.7*a;
c.rgb*=1.+(h1(k+3.)-.5)*.16*a;c.rgb+=(h2(q*R+k)-.5)*.14*a;vec2 w=q-.5;c.rgb*=1.-dot(w,w)*1.5*a;return c;}`, 0.7],
  grain: ['フィルム粒子', 'レトロ', `vec4 fx(vec2 q){vec4 c=S(q);float k=floor(t*18.);vec2 g=q*R/max(1.,R.y/900.);float n=vn(g*.9+k*31.)+vn(g*1.7-k*17.)-1.;float Y=L(c.rgb);c.rgb+=n*.28*a*(1.-abs(Y-.45)*1.2)*c.a;return c;}`, 0.4],
  crt: ['ブラウン管', 'レトロ', `vec4 fx(vec2 q){vec2 d=q-.5;float r=dot(d,d);vec2 w=.5+d*(1.+r*.35*a);if(w.x<0.||w.y<0.||w.x>1.||w.y>1.)return vec4(0,0,0,1);vec4 c=S(w);
c.r=S(w+vec2(.0018*a,0)).r;c.b=S(w-vec2(.0018*a,0)).b;float n=min(R.y,540.);c.rgb*=1.-.35*a*pow(.5+.5*sin(w.y*n*PI),2.);vec3 m=vec3(1.-.18*a);int i=int(mod(w.x*n*asp(),3.));m[i]=1.+.12*a;
c.rgb*=m*(1.+.18*a);c.rgb*=1.-smoothstep(.12,.55,r)*a;c.rgb+=.02*a*sin(w.y*6.-t*5.);return c;}`, 0.7],
  mosaic: ['モザイク', '隠す', `vec4 fx(vec2 q){float n=mix(110.,9.,sqrt(a));vec2 g=vec2(n*asp(),n);vec4 s=vec4(0);vec2 i=floor(q*g);for(int x=0;x<3;x++)for(int y=0;y<3;y++)s+=S((i+(vec2(x,y)+.5)/3.)/g);return s/9.;}`, 0.5],
  half: ['ハーフトーン', 'コミック', `vec4 fx(vec2 q){vec4 c=S(q);float n=mix(130.,42.,a);vec2 g=rot(.6)*(vec2(q.x*asp(),q.y)*n);vec2 i=floor(g)+.5;vec2 u=(rot(-.6)*i)/n;vec4 m=S(vec2(u.x/asp(),u.y));float r=sqrt(1.-L(m.rgb))*.72;
float d=smoothstep(r+.09,r-.09,length(g-i));vec3 k=mix(m.rgb*1.25+.12,m.rgb*.28,d);c.rgb=mix(c.rgb,k*c.a,min(1.,a*2.));return c;}`, 0.6],
  comic: ['コミック', 'コミック', `vec4 fx(vec2 q){vec2 e=1.4/vec2(900.*asp(),900.);float gx=0.,gy=0.;for(int i=-1;i<=1;i++){float w=i==0?2.:1.;gx+=w*(L(S(q+vec2(e.x,float(i)*e.y)).rgb)-L(S(q+vec2(-e.x,float(i)*e.y)).rgb));gy+=w*(L(S(q+vec2(float(i)*e.x,e.y)).rgb)-L(S(q+vec2(float(i)*e.x,-e.y)).rgb));}
vec4 c=vec4(0);for(int i=0;i<8;i++){float r=float(i)*.785;c+=S(q+vec2(cos(r),sin(r))*e*2.5);}c/=8.;float Y=L(c.rgb);float s=floor(Y*5.+.5)/5.;c.rgb=mix(vec3(L(c.rgb)),c.rgb,1.35)*(s+.12)/(Y+.12);
float n=95.;vec2 g=rot(.78)*(vec2(q.x*asp(),q.y)*n);float dt=length(fract(g)-.5);if(Y<.42)c.rgb*=mix(1.,.62,smoothstep(.36,.28,dt));float ed=smoothstep(.25,.75,length(vec2(gx,gy))*1.6);vec4 z=S(q);c.rgb=mix(c.rgb,vec3(.03,.02,.06),ed);return mix(z,vec4(c.rgb*z.a,z.a),a);}`, 1],
  sketch: ['鉛筆スケッチ', 'コミック', `vec4 fx(vec2 q){vec2 e=1./vec2(760.*asp(),760.);vec4 z=S(q);float y=L(z.rgb),s=0.;for(int i=0;i<16;i++){float r=float(i)*2.4,d=sqrt(float(i)+.5)*1.7;s+=L(S(q+vec2(cos(r),sin(r))*e*d).rgb);}s/=16.;float k=clamp(y/max(s,.02),0.,1.);k=pow(k,3.5);
float hx=.5+.5*sin((q.x*asp()+q.y)*620.);k*=mix(1.,.72+.28*hx,smoothstep(.55,.15,y));float pa=.94+.06*fbm(q*vec2(asp(),1.)*90.);return mix(z,vec4(vec3(k*pa)*vec3(1.,.985,.96),1.)*z.a,a);}`, 1],
  pop: ['ポップアート', 'コミック', `vec4 fx(vec2 q){vec2 g=floor(q*2.);vec2 u=fract(q*2.);vec4 c=S(u);float y=L(c.rgb);int i=int(g.x+g.y*2.);vec3 A=i==0?vec3(1.,.85,.1):i==1?vec3(.1,.75,.85):i==2?vec3(1.,.35,.5):vec3(.55,.85,.3);vec3 B=i==0?vec3(.85,.1,.35):i==1?vec3(.95,.3,.1):i==2?vec3(.1,.2,.6):vec3(.6,.1,.6);
vec3 k=y>.55?A:y>.25?B:vec3(.06,.04,.1);return mix(S(q),vec4(k*c.a,c.a),a);}`, 1],
  duo: ['デュオトーン', 'カラー', `vec4 fx(vec2 q){vec4 c=S(q);float y=smoothstep(.02,.95,L(c.rgb/max(c.a,.001)));return vec4(mix(c.rgb,mix(C1,C2,y)*c.a,a),c.a);}`, 1, { c1: '#1b1464', c2: '#ffd36e' }],
  neon: ['ネオン輪郭', 'カラー', `vec4 fx(vec2 q){vec2 e=1.3/vec2(720.*asp(),720.);vec3 gx=S(q+vec2(e.x,0)).rgb-S(q-vec2(e.x,0)).rgb,gy=S(q+vec2(0,e.y)).rgb-S(q-vec2(0,e.y)).rgb;float g=length(gx)+length(gy);vec3 h=.5+.5*cos(6.28*(q.y*.6+q.x*.3+t*.12+vec3(0,.33,.67)));vec4 c=S(q);vec3 n=h*pow(g,1.2)*3.2;return vec4(mix(c.rgb,c.rgb*.18+n,a),c.a);}`, 1],
  invert: ['ネガ反転', 'カラー', `vec4 fx(vec2 q){vec4 c=S(q);return vec4(mix(c.rgb,c.a-c.rgb,a),c.a);}`, 1],
  bloom: ['発光', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec3 s=vec3(0);float w=0.;for(int i=0;i<44;i++){float r=float(i)*2.39996,d=sqrt(float(i)/44.);vec3 k=S(q+vec2(cos(r)/asp(),sin(r))*d*.075).rgb;float g=exp(-d*d*2.2);s+=max(k-.42,0.)*g;w+=g;}return vec4(scr(c.rgb,s/w*3.6*a),c.a);}`, 0.6],
  mist: ['ソフトフォーカス', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec4 s=vec4(0);for(int i=0;i<36;i++){float r=float(i)*2.39996,d=sqrt(float(i)/36.);s+=S(q+vec2(cos(r)/asp(),sin(r))*d*.035);}s/=36.;vec3 k=scr(c.rgb,s.rgb*.55);return vec4(mix(c.rgb,mix(k,s.rgb,.25)*.93,a),c.a);}`, 0.6],
  leak: ['光漏れ', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec2 u=vec2(q.x*asp(),q.y);float n=fbm(u*1.3+vec2(t*.22,-t*.13)),m=fbm(u*.9+vec2(-t*.17,t*.2)+9.);float e=smoothstep(.55,0.,q.x+.25*sin(t*.5))+smoothstep(.5,1.05,q.x+.2*sin(t*.37+2.));
vec3 k=mix(vec3(1.,.28,.08),vec3(1.,.72,.3),n)*smoothstep(.32,.78,n)*e+vec3(.9,.15,.35)*smoothstep(.45,.85,m)*.6*e;c.rgb=scr(c.rgb,k*1.35*a);return c;}`, 0.7],
  flare: ['レンズフレア', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec2 s=vec2(.24+.05*sin(t*.4),.2+.02*cos(t*.3)),A=vec2(asp(),1.);vec2 d=(q-s)*A;float r=length(d);vec3 k=vec3(1.,.85,.6)*(.012/(r*r+.012))*.8;k+=vec3(1.,.7,.4)*exp(-abs(d.y)*70.)*exp(-abs(d.x)*2.2)*.7;
for(int i=1;i<6;i++){float f=float(i);vec2 g=s+(vec2(.5)-s)*(f*.42+.15);float z=length((q-g)*A),w=.03+.035*h1(f*3.);k+=(.5+.5*cos(f*2.+vec3(0,2,4)))*smoothstep(w,w*.82,z)*.09;}k+=vec3(.4,.6,1.)*smoothstep(.02,0.,abs(r-.42))*.06;c.rgb=scr(c.rgb,k*a);return c;}`, 0.8],
  bokeh: ['玉ボケ', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec3 k=vec3(0);for(int l=0;l<3;l++){float f=float(l),z=3.2+f*1.6;vec2 u=vec2(q.x*asp(),q.y)*z+vec2(t*.05*(f+1.),-t*.09*(1.+f*.4))+f*7.3;vec2 i=floor(u);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=i+vec2(x,y);vec2 r=h22(g+f*3.);if(h2(g+5.)<.55)continue;float d=length(u-g-.2-.6*r),w=.16+.24*r.x;
k+=mix(vec3(1.,.66,.28),vec3(1.,.4,.55),r.y)*smoothstep(w,w-.05,d)*(.35+.65*smoothstep(w*.55,w,d))*(.35+.3*sin(t*1.3+r.x*20.));}}c.rgb=scr(c.rgb,k*.75*a);return c;}`, 0.8],
  spot: ['スポットライト', '光', `vec4 fx(vec2 q){vec4 c=S(q);vec2 d=(q-vec2(.5,.46))*vec2(asp(),1.);float m=smoothstep(.52,.14,length(d)/min(1.,asp()*1.25));c.rgb*=mix(1.,.1+m*1.12,a);return c;}`, 0.8],
  zoomblur: ['集中ブラー', 'ぼかし', `vec4 fx(vec2 q){vec4 s=vec4(0);vec2 d=(q-.5)*.34*a;float j=h2(q*R)*.5;for(int i=0;i<24;i++)s+=S(q-d*(float(i)+j)/24.);return s/24.;}`, 0.5],
  tilt: ['ミニチュア', 'ぼかし', `vec4 fx(vec2 q){float w=smoothstep(.1,.42,abs(q.y-.52))*a;vec4 s=vec4(0);for(int i=0;i<40;i++){float r=float(i)*2.39996,d=sqrt(float(i)/40.);s+=S(q+vec2(cos(r)/asp(),sin(r))*d*.028*w);}s/=40.;float y=L(s.rgb);s.rgb=mix(vec3(y),s.rgb,1.+.35*a);return s;}`, 0.8],
  motion: ['残像ブラー', 'ぼかし', `vec4 fx(vec2 q){vec4 s=vec4(0);for(int i=0;i<20;i++)s+=S(q+vec2((float(i)/19.-.5)*.12*a,0));return s/20.;}`, 0.5],
  shake: ['手ブレ', '動き', `vec4 fx(vec2 q){vec2 n=vec2(vn(vec2(t*9.,1.)),vn(vec2(t*9.,7.)))-.5;float r=(vn(vec2(t*7.,13.))-.5)*.05*a;vec2 A=vec2(asp(),1.);q=(rot(r)*((q-.5)*A))/A/(1.+.09*a)+.5+n*.07*a;return S(q);}`, 0.5],
  pulse: ['ビートズーム', '動き', `vec4 fx(vec2 q){float k=b;float z=1.+k*.16*a;vec4 c=vec4(0);vec2 d=(q-.5);for(int i=0;i<8;i++)c+=S(.5+d/(z+float(i)*.007*k*a));return c/8.;}`, 0.7],
  strobe: ['フラッシュ', '動き', `vec4 fx(vec2 q){vec4 c=S(q);c.rgb=mix(c.rgb,vec3(c.a),b*a*.85);return c;}`, 0.7],
  wave: ['水面のゆらぎ', '動き', `vec4 fx(vec2 q){vec2 u=vec2(q.x*asp(),q.y);vec2 d=vec2(vn(u*5.+vec2(0,t*1.2)),vn(u*5.+vec2(9.,-t*1.1)))-.5;d+=.5*(vec2(vn(u*13.+t*1.7),vn(u*13.-t*1.5+4.))-.5);return S(q+d*.045*a);}`, 0.5],
  ripple: ['波紋', '動き', `vec4 fx(vec2 q){vec2 d=(q-.5)*vec2(asp(),1.);float r=length(d);float w=sin(r*42.-t*7.)*exp(-r*2.6);return S(q+normalize(d+1e-5)*w*.022*a);}`, 0.6],
  fisheye: ['魚眼', 'ゆがみ', `vec4 fx(vec2 q){vec2 d=(q-.5)*vec2(asp(),1.);float r=length(d),m=length(vec2(asp(),1.))*.5;float k=mix(r,m*tan(r/m*1.15)/tan(1.15),a);return S(.5+d/max(r,1e-4)*k/vec2(asp(),1.));}`, 0.7],
  swirl: ['うずまき', 'ゆがみ', `vec4 fx(vec2 q){vec2 A=vec2(asp(),1.),d=(q-.5)*A;float r=length(d);float k=smoothstep(.5,0.,r);return S((rot(k*k*5.*a)*d)/A+.5);}`, 0.5],
  kaleido: ['万華鏡', 'ゆがみ', `vec4 fx(vec2 q){vec2 A=vec2(asp(),1.),d=(q-.5)*A;float r=length(d),g=atan(d.y,d.x)+t*.12;float n=6.;g=abs(mod(g,2.*PI/n)-PI/n);vec2 u=vec2(cos(g),sin(g))*r;vec4 k=S(mir(u/A*1.15+vec2(.5,.42)));return mix(S(q),k,a);}`, 1],
  mirror: ['ミラー', 'ゆがみ', `vec4 fx(vec2 q){vec2 u=q;u.x=u.x>.5?1.-u.x:u.x;return mix(S(q),S(u+vec2(.12,0)),step(.02,a));}`, 1],
  quad: ['4分割', 'ゆがみ', `vec4 fx(vec2 q){float n=a>.66?3.:2.;return S(fract(q*n));}`, 0.5],
  snow: ['雪', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);float s=0.;for(int l=0;l<6;l++){float f=float(l),z=5.+f*4.5;vec2 u=vec2(q.x*asp(),q.y)*z;u.y-=t*(1.1+.25*f);u.x+=sin(t*.6+f*2.+u.y*.35)*.5;vec2 i=floor(u);vec2 r=h22(i+f*13.);float d=length(fract(u)-.2-.6*r);s+=step(.45,h2(i+f*3.7))*smoothstep(.13+.07*r.x,.02,d)*(1.-f*.12);}c.rgb=scr(c.rgb,vec3(s)*a);return c;}`, 0.9],
  rain: ['雨', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);c.rgb=mix(c.rgb,c.rgb*vec3(.78,.86,.98),a);float s=0.;for(int l=0;l<4;l++){float f=float(l);vec2 u=vec2(q.x*asp()+q.y*.09,q.y);u*=vec2(34.+f*16.,2.2+f*.7);float cx=floor(u.x);u.y-=t*(7.+f*1.6)+h1(cx+f*9.)*30.;vec2 i=vec2(cx,floor(u.y));float r=h2(i+f*5.);vec2 g=fract(u);s+=step(.62,r)*smoothstep(.5,.0,abs(g.x-.5)*2.4)*smoothstep(0.,.5,g.y)*smoothstep(1.,.72,g.y)*(.42-f*.07);}c.rgb+=vec3(.75,.85,1.)*s*a*.75;return c;}`, 0.8],
  sakura: ['桜吹雪', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);for(int l=0;l<4;l++){float f=float(l),z=3.2+f*1.7;vec2 u=vec2(q.x*asp(),q.y)*z;u+=vec2(t*(.35+f*.06)+sin(u.y*.8+t+f)*.3,-t*(.55+.12*f));vec2 i=floor(u);vec2 r=h22(i+f*7.);if(h2(i*1.7+f)<.42)continue;vec2 g=rot(t*(1.+r.x*2.)+r.y*6.28)*(fract(u)-.3-.4*r);g.y*=1.+1.6*abs(sin(t*(1.5+r.y)+r.x*9.));
float w=.1+.04*r.x;float d=length(g*vec2(1.25,1.))-w;d=max(d,-(length(g-vec2(0,w*1.05))-w*.34));float m=smoothstep(.012,-.004,d);vec3 k=mix(vec3(1.,.72,.8),vec3(1.,.9,.93),clamp(.5+g.y/w*.5,0.,1.));c=mix(c,vec4(k,1.),m*a*(1.-.13*f));}return c;}`, 1],
  confetti: ['紙吹雪', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);for(int l=0;l<4;l++){float f=float(l),z=5.+f*2.4;vec2 u=vec2(q.x*asp(),q.y)*z;u+=vec2(sin(t*.8+f+u.y*.5)*.4,-t*(1.5+.3*f));vec2 i=floor(u);vec2 r=h22(i+f*11.);if(h2(i*1.3+f*2.)<.45)continue;vec2 g=rot(r.x*6.28+t*(r.y*4.-2.))*(fract(u)-.3-.4*r);float w=abs(cos(t*(3.+3.*r.x)+r.y*6.));float m=step(abs(g.x),.12)*step(abs(g.y),.07*w+.008);vec3 k=.55+.45*cos(6.28*(r.x+vec3(0,.33,.67)));c=mix(c,vec4(k*(.7+.4*w),1.),m*a);}return c;}`, 1],
  spark: ['きらきら', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);vec3 k=vec3(0);for(int l=0;l<3;l++){float f=float(l),z=4.+f*3.;vec2 u=vec2(q.x*asp(),q.y)*z+f*5.1;vec2 i=floor(u);vec2 r=h22(i+floor(t*.9+h2(i)*3.)*7.);vec2 g=abs(fract(u)-.25-.5*r);float ph=fract(t*.9+h2(i)*3.),w=sin(ph*PI);float s=(.0035/(g.x*g.y+.0035))*smoothstep(.34,0.,max(g.x,g.y))*w*step(.5,h2(i+3.));k+=s*mix(vec3(1.,.93,.7),vec3(.8,.92,1.),r.x);}c.rgb=scr(c.rgb,k*a);return c;}`, 0.9],
  firefly: ['ホタル', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);vec3 k=vec3(0);for(int i=0;i<18;i++){float f=float(i);vec2 w=vec2(vn(vec2(f*3.,t*.12+f)),vn(vec2(f*5.+9.,t*.1+f*2.)))*1.3-.15;float d=length((q-w)*vec2(asp(),1.));k+=vec3(.85,1.,.35)*(.00016/(d*d+.00016))*(.5+.5*sin(t*(1.+h1(f))+f*7.));}c.rgb=scr(c.rgb*(1.-.15*a),k*a);return c;}`, 0.9],
  hearts: ['ハート', '天気・粒子', `vec4 fx(vec2 q){vec4 c=S(q);for(int l=0;l<3;l++){float f=float(l),z=3.6+f*1.8;vec2 u=vec2(q.x*asp(),q.y)*z;u+=vec2(sin(t*.7+u.y+f*2.)*.18,t*(.5+.14*f));vec2 i=floor(u);vec2 r=h22(i+f*4.);if(h2(i+f*2.3)<.5)continue;vec2 g=(fract(u)-.3-.4*r)*rot((r.x-.5)*.8)/(.13+.06*r.y);g.y=-g.y;float e=g.x*g.x+g.y*g.y-1.;float d=e*e*e-g.x*g.x*g.y*g.y*g.y;float m=smoothstep(.1,-.1,d);c=mix(c,vec4(mix(vec3(1.,.25,.42),vec3(1.,.55,.68),r.x),1.),m*a*.92);}return c;}`, 1],
  speed: ['集中線', 'コミック', `vec4 fx(vec2 q){vec4 c=S(q);vec2 d=(q-.5)*vec2(asp(),1.);float r=length(d/vec2(min(1.,asp())*.95+.05,1.));float g=atan(d.y,d.x),k=floor(t*12.);float n=vn(vec2(g*26.,k*3.7))*.6+vn(vec2(g*70.,k*1.9))*.4;float e=mix(.62,.24,a)+.2*vn(vec2(g*11.,k));float m=smoothstep(.52,.6,n)*smoothstep(e,e+.05+.2*(1.-n),r);return mix(c,vec4(C1,1.),m);}`, 0.6, { c1: '#000000' }],
  letter: ['シネマスコープ', '枠', `vec4 fx(vec2 q){vec4 c=S(q);float hh=clamp(asp()/mix(asp()*1.02,asp()>1.2?max(2.39,asp()*1.33):asp()*1.34,a),0.,1.)*.5;return abs(q.y-.5)>hh?vec4(C1,1.):c;}`, 1, { c1: '#000000' }],
  frame: ['ふちどり枠', '枠', `vec4 fx(vec2 q){float w=.02+.06*a;vec2 A=vec2(asp(),1.),d=abs(q-.5)*A,hf=.5*A-w;float r=.0+.05*b;vec2 k=max(d-hf+r,0.);float s=length(k)-r;return mix(S(.5+(q-.5)/(1.-2.*w)),vec4(C1,1.),smoothstep(-.001,.001,s));}`, 0.3, { c1: '#ffffff' }],
  viewfinder: ['撮影画面', '枠', `vec4 fx(vec2 q){vec4 c=S(q);vec2 A=vec2(asp(),1.),d=abs(q-.5)*A,e=.5*A-.05;float l=.0028;float m=0.;m=max(m,step(abs(d.x-e.x),l)*step(e.y-.07,d.y)*step(d.y,e.y+l));m=max(m,step(abs(d.y-e.y),l)*step(e.x-.07,d.x)*step(d.x,e.x+l));m=max(m,step(max(d.x*step(d.y,.0014)+9.*step(.0014,d.y),0.),.022));m=max(m,step(max(d.y*step(d.x,.0014)+9.*step(.0014,d.x),0.),.022));
c.rgb=mix(c.rgb,vec3(1.),m*a);vec2 u=(q-vec2(0,0))*A-vec2(.09,.085);c.rgb=mix(c.rgb,vec3(.95,.12,.1),smoothstep(.013,.011,length(u))*step(.5,fract(t))*a);return c;}`, 1],
  stripe: ['スキャンライン', 'デジタル', `vec4 fx(vec2 q){vec4 c=S(q);float y=q.y*mix(420.,160.,a);c.rgb*=mix(1.,.55+.45*step(.5,fract(y+t*2.)),a);c.rgb+=smoothstep(.06,0.,abs(fract(q.y-t*.35)-.5))*.12*a;return c;}`, 0.5],
};

/** トランジション: A(q) から B(q) へ、進み p は 0〜1 */
export const TRPRE = `vec4 A(vec2 q){return texture(T,clamp(q,.0005,.9995));}vec4 B(vec2 q){return texture(U,clamp(q,.0005,.9995));}
float io(float x){return x<.5?4.*x*x*x:1.-pow(-2.*x+2.,3.)*.5;}vec4 Z(sampler2D s,vec2 q){return texture(s,mir(q));}
`;
export const TRANS = {
  fade: ['クロスフェード', '基本', `vec4 tr(vec2 q){return mix(A(q),B(q),smoothstep(0.,1.,p));}`],
  black: ['黒フェード', '基本', `vec4 tr(vec2 q){vec4 k=vec4(0,0,0,1);return p<.5?mix(A(q),k,smoothstep(0.,1.,p*2.)):mix(k,B(q),smoothstep(0.,1.,p*2.-1.));}`],
  white: ['白フラッシュ', '基本', `vec4 tr(vec2 q){vec4 c=p<.5?A(q):B(q);float k=pow(1.-abs(p*2.-1.),1.5);return vec4(mix(c.rgb,vec3(1.),k),1.);}`],
  blur: ['ぼかし', '基本', `vec4 tr(vec2 q){float k=(1.-abs(p*2.-1.))*.09;vec4 s=vec4(0);for(int i=0;i<28;i++){float r=float(i)*2.4,d=sqrt(float(i)/28.);vec2 u=q+vec2(cos(r)/asp(),sin(r))*d*k;s+=mix(A(u),B(u),smoothstep(.3,.7,p));}return s/28.;}`],
  push: ['プッシュ', 'スライド', `vec4 tr(vec2 q){float k=io(p);vec2 u=q+vec2(k,0);return u.x<1.?A(u):B(u-vec2(1,0));}`],
  pushup: ['上へ送る', 'スライド', `vec4 tr(vec2 q){float k=io(p);vec2 u=q+vec2(0,k);return u.y<1.?A(u):B(u-vec2(0,1));}`],
  cover: ['かぶせる', 'スライド', `vec4 tr(vec2 q){float k=1.-io(p);if(q.x>k)return B(q-vec2(k,0));vec4 c=A(q+vec2((1.-k)*.25,0));c.rgb*=1.-.45*smoothstep(.12,0.,k-q.x)*step(.001,p);return c;}`],
  whip: ['ホイップパン', 'スライド', `vec4 tr(vec2 q){float k=io(p),v=(1.-abs(p*2.-1.));v*=v;vec4 s=vec4(0);for(int i=0;i<18;i++){vec2 u=q+vec2(k*2.+(float(i)/17.-.5)*.55*v,0);float m=u.x;s+=m<1.?Z(T,u):Z(U,u);}return s/18.;}`],
  whipv: ['縦ホイップ', 'スライド', `vec4 tr(vec2 q){float k=io(p),v=(1.-abs(p*2.-1.));v*=v;vec4 s=vec4(0);for(int i=0;i<18;i++){vec2 u=q+vec2(0,k*2.+(float(i)/17.-.5)*.55*v);s+=u.y<1.?Z(T,u):Z(U,u);}return s/18.;}`],
  zoom: ['ズームイン', 'カメラ', `vec4 tr(vec2 q){float k=io(p),v=1.-abs(p*2.-1.);vec4 s=vec4(0);vec2 d=q-.5;for(int i=0;i<16;i++){float j=float(i)/16.*.32*v;vec2 a1=.5+d/(1.+k*2.2+j*(1.+k*2.)),b1=.5+d*(1.+(1.-k)*.0)/(.45+.55*k+j*.5);s+=mix(A(a1),Z(U,b1),smoothstep(.38,.62,p));}return s/16.;}`],
  zoomout: ['ズームアウト', 'カメラ', `vec4 tr(vec2 q){float k=io(p),v=1.-abs(p*2.-1.);vec4 s=vec4(0);vec2 d=q-.5;for(int i=0;i<16;i++){float j=float(i)/16.*.3*v;vec2 a1=.5+d*(1.+k*1.4+j),b1=.5+d*(.38+.62*k+j*.4);s+=mix(Z(T,a1),B(b1),smoothstep(.38,.62,p));}return s/16.;}`],
  spin: ['スピン', 'カメラ', `vec4 tr(vec2 q){vec2 R1=vec2(asp(),1.),d=(q-.5)*R1;float k=io(p),v=1.-abs(p*2.-1.);vec4 s=vec4(0);for(int i=0;i<16;i++){float j=(float(i)/16.-.5)*.5*v;vec2 u=(rot(k*PI+j)*d)/(1.+.35*v)/R1+.5,w=(rot((k-1.)*PI+j)*d)/(1.+.35*v)/R1+.5;s+=p<.5?Z(T,u):Z(U,w);}return s/16.;}`],
  shakecut: ['衝撃', 'カメラ', `vec4 tr(vec2 q){float v=pow(1.-abs(p*2.-1.),2.);vec2 n=(vec2(h1(floor(p*18.)),h1(floor(p*18.)+5.))-.5)*.16*v;vec2 u=.5+(q-.5)/(1.+.18*v)+n;vec4 c=p<.5?Z(T,u):Z(U,u);vec2 e=vec2(.02*v,0);c.r=(p<.5?Z(T,u+e):Z(U,u+e)).r;c.b=(p<.5?Z(T,u-e):Z(U,u-e)).b;return c;}`],
  wipe: ['ワイプ', '形', `vec4 tr(vec2 q){return mix(B(q),A(q),smoothstep(-.02,.02,q.x-(1.-p)*0.-p*1.04+.02));}`],
  diag: ['斜めワイプ', '形', `vec4 tr(vec2 q){float d=(q.x+q.y)*.5;float k=p*1.1-.05;vec4 c=mix(B(q),A(q),step(k,d));float e=abs(d-k);if(e<.012&&p>.01&&p<.99)c=vec4(1.);return c;}`],
  circle: ['円ひらき', '形', `vec4 tr(vec2 q){float r=length((q-.5)*vec2(asp(),1.)),m=length(vec2(asp(),1.))*.5;return mix(B(q),A(q),smoothstep(-.006,.006,r-io(p)*m*1.02));}`],
  heart: ['ハート', '形', `vec4 tr(vec2 q){float k=pow(io(p),1.6)*3.6+.0001;vec2 g=(q-vec2(.5,.47))*vec2(asp(),1.)/k/.32;g.y=-g.y;float e=g.x*g.x+g.y*g.y-1.;float d=e*e*e-g.x*g.x*g.y*g.y*g.y;return d<0.?B(q):A(q);}`],
  split: ['左右にひらく', '形', `vec4 tr(vec2 q){float k=io(p)*.5;float d=abs(q.x-.5);if(d<k)return B(q);return A(q+vec2(q.x<.5?k:-k,0));}`],
  blinds: ['ブラインド', '形', `vec4 tr(vec2 q){float n=9.;return fract(q.x*n)<smoothstep(0.,1.,p*1.6-floor(q.x*n)/n*.6)?B(q):A(q);}`],
  tiles: ['タイル', '形', `vec4 tr(vec2 q){vec2 n=vec2(floor(6.*asp()+.5),6.);vec2 g=floor(q*n);float s=clamp(p*2.-(g.x/n.x+g.y/n.y)*.5,0.,1.);vec2 f=abs(fract(q*n)-.5);return max(f.x,f.y)<s*.5+.001*step(.99,s)?B(q):A(q);}`],
  dissolve: ['ざらざら', '質感', `vec4 tr(vec2 q){float n=fbm(vec2(q.x*asp(),q.y)*5.);float k=smoothstep(p*1.3-.22,p*1.3-.12,n);return mix(B(q),A(q),k);}`],
  burn: ['フィルム焼け', '質感', `vec4 tr(vec2 q){float n=fbm(vec2(q.x*asp(),q.y)*2.6+3.);float e=n-(p*1.35-.2);vec4 c=e>0.?A(q):B(q);float g=smoothstep(.14,0.,abs(e))*smoothstep(0.,.08,p)*smoothstep(1.,.92,p);c.rgb=scr(c.rgb,vec3(1.,.45,.12)*g*1.6+vec3(1.,.9,.6)*pow(g,4.));return c;}`],
  leakt: ['光漏れ', '質感', `vec4 tr(vec2 q){vec4 c=mix(A(q),B(q),smoothstep(.35,.65,p));float v=1.-abs(p*2.-1.);float n=fbm(vec2(q.x*asp(),q.y)*1.4+vec2(p*2.4,1.));vec3 k=mix(vec3(1.,.25,.05),vec3(1.,.85,.5),n)*smoothstep(.75-.75*v,1.05-.6*v,n+.35*v);c.rgb=scr(c.rgb,k*1.5*v);return c;}`],
  ink: ['インク', '質感', `vec4 tr(vec2 q){vec2 u=vec2(q.x*asp(),q.y);float r=length(u-vec2(asp(),1.)*.5);float n=fbm(u*4.+fbm(u*6.)*1.4);float k=r*.75+n*.55-p*1.75+.22;return mix(B(q),A(q),smoothstep(0.,.03,k));}`],
  water: ['水面', '質感', `vec4 tr(vec2 q){vec2 d=(q-.5)*vec2(asp(),1.);float r=length(d),v=1.-abs(p*2.-1.);vec2 w=normalize(d+1e-5)*sin(r*28.-p*16.)*.035*v;return mix(A(q+w),B(q+w),smoothstep(.25,.75,p));}`],
  glitcht: ['グリッチ', 'デジタル', `vec4 tr(vec2 q){float v=1.-abs(p*2.-1.),k=floor(p*14.);float row=floor(q.y*(6.+22.*h1(k)));float s=(h2(vec2(row,k))-.5)*.5*v*step(.45,h2(vec2(row,k+3.)));vec2 u=q+vec2(s,0),e=vec2(.03*v,0);float m=step(h2(vec2(row,k+8.)),p);vec4 c=mix(A(u),B(u),m);c.r=mix(A(u+e),B(u+e),m).r;c.b=mix(A(u-e),B(u-e),m).b;return c;}`],
  pixel: ['ピクセル', 'デジタル', `vec4 tr(vec2 q){float v=1.-abs(p*2.-1.);float n=mix(260.,9.,pow(v,.45));vec2 g=vec2(floor(n*asp()),floor(n))+.0001;vec2 u=(floor(q*g)+.5)/g;return mix(A(u),B(u),smoothstep(.4,.6,p));}`],
  film: ['コマ送り', 'デジタル', `vec4 tr(vec2 q){float k=io(p)*3.;float y=q.y+k;float f=floor(y);vec2 u=vec2(q.x,fract(y));float g=smoothstep(.012,.02,u.y)*smoothstep(.988,.98,u.y);vec4 c=f<1.?A(u):f>=3.?B(u):(mod(f,2.)<1.?A(u):B(u));c.rgb*=g;return vec4(c.rgb,1.);}`],
};

/** 背景ジェネレーター: gen(q) が不透明な色を返す。t は秒 */
export const GEN = {
  solid: ['単色', '無地', `vec4 gen(vec2 q){return vec4(C1,1.);}`, { c1: '#f2f2f2' }],
  grad: ['グラデーション', '無地', `vec4 gen(vec2 q){float k=dot(q-.5,vec2(sin(b*6.2832),cos(b*6.2832)))+.5;vec3 c=mix(C1,C2,smoothstep(0.,1.,k));return vec4(c+(h2(q*R)-.5)/255.,1.);}`, { c1: '#ff8a5c', c2: '#2d3a8c', b: 0 }],
  fluid: ['流れるグラデ', '無地', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y)*1.1;float s=t*.11;vec2 w=vec2(fbm(u+s),fbm(u+vec2(5.2,1.3)-s));vec2 z=vec2(fbm(u+2.4*w+vec2(1.7,9.2)+s*.7),fbm(u+2.4*w+vec2(8.3,2.8)-s*.6));float f=fbm(u+2.2*z);vec3 c=mix(C1,C2,smoothstep(.2,.75,f));c=mix(c,C3,smoothstep(.35,.85,z.x)*.75);return vec4(c*(.86+.35*f),1.);}`, { c1: '#0f4c5c', c2: '#ff9f6e', c3: '#ffe3b8' }],
  sea: ['夕日の海', '風景', `
vec3 sky(vec2 u,vec2 s){float y=max(u.y,0.);vec3 c=mix(vec3(1.,.70,.40),vec3(.93,.40,.30),smoothstep(0.,.16,y));c=mix(c,vec3(.46,.27,.45),smoothstep(.12,.36,y));c=mix(c,vec3(.10,.15,.34),smoothstep(.3,.85,y));float d=length(u-s);
c+=vec3(1.,.62,.28)*exp(-d*4.2)*.75;c+=vec3(1.,.86,.55)*exp(-d*15.)*.9;float n=fbm(vec2(u.x*1.6+t*.012,u.y*6.5+2.)),m=fbm(vec2(u.x*3.4-t*.02,u.y*13.+7.));float k=smoothstep(.46,.78,n*.68+m*.36)*smoothstep(.02,.14,y)*smoothstep(.85,.3,y);
vec3 lit=mix(vec3(1.,.66,.38),vec3(.55,.24,.32),smoothstep(0.,.55,d));c=mix(c,lit*(.75+.5*m),k*.85);c=mix(c,vec3(1.,.95,.78)*1.25,smoothstep(.052,.048,d)*(1.-k*.6));return c;}
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),.56-q.y);vec2 s=vec2(.08,.105);vec3 c;if(u.y>0.)c=sky(u,s);else{float d=.055/(-u.y+.0025);vec2 w=vec2(u.x*d*9.,d*22.);float r=0.,am=1.;for(int i=0;i<4;i++){float f=float(i);r+=am*(vn(w*vec2(1.,1.6)+vec2(t*(.5+.3*f),-t*(1.1+.4*f)))-.5);w=rot(.35)*w*1.9;am*=.6;}
float at=smoothstep(12.,.6,d);vec2 rf=vec2(u.x+r*.05*at,-u.y*.92+abs(r)*.17*at+.004);c=sky(rf,s)*vec3(.80,.70,.76);float fr=clamp(.32+r*.55*at,0.,1.);c=mix(vec3(.06,.10,.20),c,.42+.5*fr);float gl=exp(-abs(u.x-s.x)*(7.+at*2.))*smoothstep(.16,.62,r*at+.36);c+=vec3(1.,.72,.38)*gl*(1.15-at*.35);c=mix(c,vec3(.96,.62,.42),smoothstep(.02,0.,-u.y)*.55);}
c=c/(1.+max(c-.8,0.)*.5);return vec4(pow(clamp(c,0.,1.),vec3(1.05)),1.);}`, {}],
  mount: ['山並みの朝', '風景', `
float rd(float x,float s){float y=0.,w=.5;x+=s*37.;for(int i=0;i<6;i++){float n=vn(vec2(x,s*9.+float(i)));y+=w*(1.-abs(n*2.-1.));x*=2.07;w*=.49;}return y;}
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),1.-q.y);vec2 s=vec2(.18,.63);float d=length(u-s);vec3 c=mix(vec3(1.,.80,.62),vec3(.96,.62,.55),smoothstep(.42,.72,u.y));c=mix(c,vec3(.36,.47,.70),smoothstep(.6,1.12,u.y));c+=vec3(1.,.78,.5)*exp(-d*5.)*.6;c=mix(c,vec3(1.,.97,.88),smoothstep(.052,.046,d));
float cl=fbm(vec2(u.x*2.+t*.02,u.y*9.));c=mix(c,vec3(1.,.86,.78),smoothstep(.5,.85,cl)*.45*smoothstep(.55,.75,u.y));
for(int i=0;i<6;i++){float f=float(i);float z=1.1+f*.55;float x=u.x*z+t*.008*(f+1.);float hh=.62-f*.105+(rd(x*.9,f+1.)-.52)*(.30-.018*f);float e=hh-u.y;if(e>0.){vec3 fr=mix(vec3(.82,.58,.62),vec3(.07,.13,.22),pow(f/5.,.72));float sn=smoothstep(.0,.05,.055-e+.05*vn(vec2(x*22.,u.y*40.)))*(1.-smoothstep(.5,2.6,f));vec3 k=mix(fr,vec3(1.,.90,.86),sn*.7);float mist=smoothstep(0.,.26,e)*(1.-f*.11);vec3 mc=mix(vec3(1.,.80,.70),vec3(.62,.68,.78),f/5.);k=mix(k,mc,mist*(.72+.2*fbm(vec2(x*2.+t*.05,u.y*5.))));c=k;}}
return vec4(clamp(c,0.,1.),1.);}`, {}],
  city: ['夜景の玉ボケ', '風景', `
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),q.y);vec3 c=mix(vec3(.030,.035,.085),vec3(.11,.065,.10),smoothstep(.1,.75,q.y));c=mix(c,vec3(.035,.03,.05),smoothstep(.7,1.,q.y));
for(int l=0;l<5;l++){float f=float(l);float z=9.-f*1.55;vec2 w=u*z;w.x+=t*(.10+.09*f)+f*3.7;w.y-=f*.4;vec2 i=floor(w);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=i+vec2(x,y);vec2 r=h22(g+f*17.);float row=(g.y+f*.4)/z;float pr=smoothstep(.12,.45,row)*smoothstep(1.02,.62,row);if(h2(g*1.31+f*7.)>pr*.72)continue;float d=length(w-g-.15-.7*r);float rd=.24+.24*r.y;float dk=smoothstep(rd,rd-.055,d);float rim=smoothstep(rd-.17,rd-.02,d);float hue=h2(g+3.3);
vec3 k=hue<.42?vec3(1.,.60,.22):hue<.62?vec3(1.,.30,.20):hue<.78?vec3(1.,.86,.62):hue<.9?vec3(.32,.62,1.):vec3(.25,.95,.72);float tw=.75+.25*sin(t*(1.+3.*r.x)+r.y*30.);c+=k*dk*(.26+.42*rim)*tw*(.42+.13*f);}}
float rf=smoothstep(.80,.84,q.y);c=mix(c,c*vec3(.55,.6,.7)+vec3(.02,.02,.03),rf);c+=vec3(.9,.45,.2)*exp(-abs(q.y-.62)*9.)*.09;return vec4(1.-exp(-c*1.55),1.);}`, {}],
  stars: ['星空', '風景', `
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),q.y);vec3 c=mix(vec3(.012,.022,.075),vec3(.07,.11,.25),pow(q.y,1.6));c+=vec3(.55,.30,.22)*pow(q.y,7.)*.55;float b1=abs((rot(.62)*(u-vec2(0.,.42))).y);float mw=fbm(u*3.1+4.)*exp(-b1*b1*22.);c+=vec3(.42,.40,.62)*mw*.55+vec3(.7,.45,.4)*pow(mw,3.)*1.1;
for(int l=0;l<4;l++){float f=float(l),z=26.+f*24.;vec2 w=rot(t*.004)*(u-vec2(0,.1))*z+f*9.;vec2 i=floor(w);vec2 r=h22(i+f);float m=step(.70-.12*exp(-b1*b1*14.),h2(i*1.7+f*3.));float d=length(fract(w)-.15-.7*r);float sz=.02+.075*pow(r.x,7.);c+=mix(vec3(.75,.85,1.),vec3(1.,.85,.7),r.y)*m*(sz*sz/(d*d+sz*sz*.35))*.55*(.65+.35*sin(t*(1.5+4.*r.x)+r.y*40.));}
float sh=fract(t*.16);if(sh<.12){float k=sh/.12;float id=floor(t*.16);vec2 st=vec2((h1(id)-.6)*asp()*.8,.08+.2*h1(id+4.));vec2 dr=normalize(vec2(.86,.42));vec2 e=u-st-dr*k*.75;float al=dot(e,-dr),pe=length(e+dr*al);c+=vec3(.9,.95,1.)*smoothstep(.0042,0.,pe)*smoothstep(.30,0.,al)*step(0.,al)*sin(k*PI)*1.4;}
float x=u.x*2.2;float hh=.86-.10*vn(vec2(x,1.))-.045*vn(vec2(x*3.1,4.))-.012*vn(vec2(x*19.,8.));c=mix(c,vec3(.006,.010,.026),smoothstep(-.002,.002,q.y-hh));return vec4(clamp(c,0.,1.),1.);}`, {}],
  fire: ['花火', '風景', `
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),q.y);vec3 c=mix(vec3(.010,.012,.045),vec3(.055,.05,.12),q.y);for(int i=0;i<4;i++){float f=float(i),T1=t*.42+f*.77,id=floor(T1),k=fract(T1);vec2 r=h22(vec2(id,f*7.+2.));vec2 s=vec2((r.x-.5)*asp()*.75,.2+.26*r.y);vec2 d=u-s;d.y-=k*k*.1;float ds=length(d),an=atan(d.y,d.x);float n=34.+floor(18.*r.x);float ai=(an/(2.*PI)+.5)*n;float ci=floor(ai);float jr=h1(ci+id*3.1+f);
float ex=1.-pow(1.-min(k*1.35,1.),3.);for(int z=0;z<2;z++){float R0=(.25+.11*r.y)*ex*(z==0?.86+.14*jr:.52+.12*jr);float w=abs(fract(ai)-.5)*2.*PI/n*ds*2.;float tr=smoothstep(R0-.13*ex,R0,ds)*smoothstep(R0+.004,R0,ds);float fade=pow(1.-k,1.35)*(.7+.3*sin(k*70.+ci*5.)*step(.55,k));vec3 hu=.55+.45*cos(6.28*(h1(id+f*2.)+(z==0?0.:.18)+vec3(0,.33,.67)));c+=hu*tr*smoothstep(.0085,0.,w)*fade*2.2;c+=(hu*.6+.4)*exp(-pow(length(vec2(w,ds-R0))/.0068,2.))*fade*2.;}c+=vec3(1.,.85,.6)*exp(-ds*ds*600.)*smoothstep(.09,0.,k)*2.;c+=vec3(.3,.25,.4)*exp(-ds*5.)*pow(1.-k,4.)*.22;}
float w=u.x*4.;float hh=.90-.05*step(.5,vn(vec2(floor(w*2.),3.)))-.04*vn(vec2(floor(w*5.),7.));float g=smoothstep(-.001,.001,q.y-hh);vec2 wi=fract(vec2(u.x*70.,q.y*60.));float lit=step(.80,h2(floor(vec2(u.x*70.,q.y*60.))))*step(.3,wi.x)*step(.35,wi.y);c=mix(c,vec3(.012,.012,.03)+vec3(.95,.62,.28)*lit*.42*smoothstep(1.,.93,q.y),g);return vec4(1.-exp(-c*1.5),1.);}`, {}],
  aurora: ['オーロラ', '風景', `
vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),q.y);vec3 c=mix(vec3(.010,.020,.065),vec3(.03,.10,.16),q.y);vec2 w=u*42.;vec2 i=floor(w);vec2 r=h22(i);c+=step(.86,h2(i+2.))*smoothstep(.11,.0,length(fract(w)-.2-.6*r))*.75;for(int l=0;l<4;l++){float f=float(l);float x=u.x*(1.5+.3*f)+f*3.;float y0=.30+.07*f+.15*(vn(vec2(x+t*.07,f*5.))-.5)+.05*sin(x*2.3+t*.21+f);float d=q.y-y0;float ray=.45+.55*vn(vec2(x*15.+sin(q.y*3.)*.6,t*.42+f*9.));float k=smoothstep(.02,-.015,d)*exp(d*(6.5-f*.6))*ray;vec3 col=mix(vec3(.12,1.,.52),vec3(.52,.26,.95),clamp(-d*3.4,0.,1.));c+=col*k*(.62-.09*f);}
float hh=.84-.07*vn(vec2(u.x*3.,2.))-.03*vn(vec2(u.x*9.,5.));float g=smoothstep(-.002,.002,q.y-hh);c=mix(c,vec3(.01,.02,.035)+vec3(.05,.22,.16)*smoothstep(.05,0.,q.y-hh)*.4,g);return vec4(1.-exp(-c*1.55),1.);}`, {}],
  clouds: ['空と雲', '風景', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y);vec3 c=mix(vec3(.16,.42,.78),vec3(.68,.86,.97),pow(q.y,.9));float d=fbm(u*2.1+vec2(t*.035,0.)+fbm(u*1.2+t*.02)*.9);float s=fbm(u*2.1+vec2(t*.035+.05,-.07)+fbm(u*1.2+t*.02)*.9);float k=smoothstep(.44,.74,d);vec3 cl=mix(vec3(.66,.73,.83),vec3(1.),clamp(.62+(d-s)*4.2,0.,1.));return vec4(mix(c,cl,k),1.);}`, {}],
  synth: ['ネオングリッド', 'デザイン', `vec4 gen(vec2 q){vec2 u=vec2((q.x-.5)*asp(),q.y-.55);vec3 c;if(u.y<0.){c=mix(vec3(.98,.35,.42),vec3(.09,.05,.22),smoothstep(0.,.5,-u.y));float d=length(u+vec2(0,.17));float cut=step(.35,fract(u.y*26.+.2))+step(u.y,-.19);vec3 s=mix(vec3(1.,.86,.30),vec3(1.,.28,.45),clamp((u.y+.36)*2.9,0.,1.));c=mix(c,s,smoothstep(.192,.188,d)*min(cut,1.));c+=vec3(1.,.3,.4)*exp(-d*5.)*.3;}else{float z=.12/(u.y+.004);vec2 g=vec2(u.x*z*7.,z*7.+t*1.6);vec2 f=abs(fract(g)-.5);float w=.028*z+.012;float l=max(smoothstep(.5-w,.5,f.x),smoothstep(.5-w,.5,f.y));c=mix(vec3(.05,.02,.13),vec3(.18,.88,.95),l*exp(-z*.13));c+=vec3(.9,.25,.45)*exp(-u.y*16.)*.55;}return vec4(clamp(c,0.,1.),1.);}`, {}],
  seigaiha: ['青海波', 'デザイン', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y)*8.;u.y+=t*.12;float best=0.;vec3 c=C1;for(int k=2;k>=-1;k--){float row=floor(u.y*2.)+float(k);float ox=mod(row,2.)*.5;float cx=floor(u.x-ox+.5)+ox;vec2 d=u-vec2(cx,row*.5+.5);float r=length(d);if(r<.5&&best<.5){float w=abs(fract(r*8.)-.5);c=mix(C2,C1,smoothstep(.13,.19,w));best=1.;}}return vec4(c,1.);}`, { c1: '#1f4e79', c2: '#f4f1e8' }],
  asanoha: ['麻の葉', 'デザイン', `float ln(vec2 q,vec2 x,vec2 y){vec2 d=y-x;return length(q-x-d*clamp(dot(q-x,d)/dot(d,d),0.,1.));}vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y)*4.6;vec2 s=vec2(1.,1.7320508);vec2 a1=mod(u,s)-s*.5,b1=mod(u+s*.5,s)-s*.5;vec2 g=dot(a1,a1)<dot(b1,b1)?a1:b1;float d=9.;for(int i=0;i<6;i++){float r=float(i)*PI/3.;vec2 w=rot(r)*g;d=min(d,ln(w,vec2(0),vec2(0,.57735)));d=min(d,ln(w,vec2(0),vec2(0.,.57735)*.5+vec2(.0,.0)));d=min(d,ln(w,vec2(0),vec2(.0,.0)));vec2 A1=vec2(.5,.288675),B1=vec2(0,.57735),M=vec2(1./6.*1.,.288675*1.);d=min(d,ln(w,vec2(0.),vec2(.25,.1443)*1.));d=min(d,ln(w,B1,vec2(.166667,.288675)));d=min(d,ln(w,vec2(0.),vec2(.166667,.288675)));d=min(d,ln(w,A1,vec2(.166667,.288675)));d=min(d,ln(w,A1,B1));}return vec4(mix(C2,C1,smoothstep(.010,.018,d)),1.);}`, { c1: '#8c2f39', c2: '#f6ead7' }],
  dots: ['水玉', 'デザイン', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y)*9.+vec2(t*.25,t*.25);float k=mod(floor(u.y),2.);u.x+=k*.5;float d=length(fract(u)-.5);return vec4(mix(C2,C1,smoothstep(.27,.29,d)),1.);}`, { c1: '#ffd84a', c2: '#ffffff' }],
  stripes: ['ストライプ', 'デザイン', `vec4 gen(vec2 q){float k=fract((q.x*asp()+q.y)*7.+t*.35);return vec4(mix(C1,C2,smoothstep(.48,.5,k)*smoothstep(1.,.98,k)),1.);}`, { c1: '#ff6b57', c2: '#ffe9de' }],
  burst: ['放射', 'デザイン', `vec4 gen(vec2 q){vec2 d=(q-vec2(.5,.52))*vec2(asp(),1.);float g=atan(d.y,d.x)/(2.*PI)*22.+t*.35;float k=smoothstep(.47,.5,fract(g))*smoothstep(1.,.97,fract(g));vec3 c=mix(C1,C2,k);c*=1.02-.12*length(d);return vec4(c,1.);}`, { c1: '#f5462f', c2: '#ffd23f' }],
  paper: ['紙', '質感', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y);float n=fbm(u*3.)*.5+fbm(u*60.)*.35+h2(floor(q*R))*.15;float f=smoothstep(.75,.8,vn(u*vec2(240.,18.)))*.04;vec3 c=C1*(.9+.17*n)-f;vec2 d=q-.5;return vec4(c*(1.-dot(d,d)*.28),1.);}`, { c1: '#f1ede4' }],
  noise: ['砂嵐', '質感', `vec4 gen(vec2 q){float n=h2(floor(q*R/2.)+floor(t*24.)*7.);n=n*.8+.1*sin(q.y*30.-t*9.);return vec4(vec3(n),1.);}`, {}],
  caustic: ['水面の光', '質感', `vec4 gen(vec2 q){vec2 u=vec2(q.x*asp(),q.y)*3.2;float s=0.;for(int i=0;i<3;i++){float f=float(i);vec2 w=u*(1.+f*.35)+vec2(sin(t*.35+f*2.),cos(t*.3+f))*1.1;vec2 g=floor(w);float d=1.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 r=h22(g+vec2(x,y));r=.5+.5*sin(t*.75+6.28*r);d=min(d,length(vec2(x,y)+r-fract(w)));}s+=pow(d,3.2);}vec3 c=mix(C1,C2,clamp(s*.62,0.,1.));return vec4(c+pow(clamp(s*.55,0.,1.),4.)*.5,1.);}`, { c1: '#0b6e8a', c2: '#9fe8ea' }],
};

Object.assign(FX, FX2); Object.assign(TRANS, TRANS2); Object.assign(GEN, GEN2);
/** 効果の細かい項目 [[キー, 名前, 最小, 最大, 初期], …] */
export const fxParams = (id) => (FX[id]?.[5] || []).map(([n, a, b, d], i) => ['p' + (i + 1), n, a, b, d]).filter((x) => x[1]);
