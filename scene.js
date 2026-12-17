/* Nur AI сахнасы: сөзден қаланған тас, оның артындағы нұр және атып келе жатқан таң.
   Кітапханасыз WebGL2. Модельге қатысы жоқ: тек нақты мәтіндер мен нақты сандарды көрсетеді.
   Сыртқа шығаратыны: window.NUR (төменгі жағында сипатталған). */
(function () {
'use strict';

const N = 704;      // тас саны (корпуста 664 мәтін)
const ST = 14;      // бір тастың күйі: x y z · rx ry rz · hx hy hz · жарық реңк · тікбұрыш мәтін_биіктігі · кідіріс
const PI = Math.PI;
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const smoother = t => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hex = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); });

// ── Матрицалар (бағана бойынша) ──
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lookAt(e, t) {
  const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
}
function perspective(fov, asp, n, f, ox, oy) {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -ox, -oy, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
}
function ortho(r, n, f) { return new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]); }
function invert(m) {
  const [a, b, c, d, e, f, g, h, i, j, k, l, p, q, r, s] = m;
  const A = a * f - b * e, B = a * g - c * e, C = a * h - d * e, D = b * g - c * f, E = b * h - d * f, F = c * h - d * g;
  const G = i * q - j * p, H = i * r - k * p, I = i * s - l * p, J = j * r - k * q, K = j * s - l * q, L = k * s - l * r;
  const v = 1 / (A * L - B * K + C * J + D * I - E * H + F * G);
  return new Float32Array([(f * L - g * K + h * J) * v, (c * K - b * L - d * J) * v, (q * F - r * E + s * D) * v, (k * E - j * F - l * D) * v,
    (g * I - e * L - h * H) * v, (a * L - c * I + d * H) * v, (r * C - p * F - s * B) * v, (i * F - k * C + l * B) * v,
    (e * K - f * I + h * G) * v, (b * I - a * K - d * G) * v, (p * E - q * C + s * A) * v, (j * C - i * E - l * A) * v,
    (f * H - e * J - g * G) * v, (a * J - b * H + c * G) * v, (q * B - p * D - r * A) * v, (i * D - j * B + k * A) * v]);
}

// ══ Шейдерлер ══
const SKY = `
uniform vec3 uZen,uMid,uLow,uHor,uCool,uSunC,uSun; uniform float uDay,uGlow;
vec3 sky(vec3 d){
  float h=d.y;
  float az=pow(clamp(dot(normalize(d.xz+1e-5),normalize(uSun.xz+1e-5))*.5+.5,0.,1.),2.6);
  vec3 c=mix(mix(uCool,uHor,az),uLow,smoothstep(0.,mix(.075,.12,uDay),h));
  c=mix(c,uMid,smoothstep(.03,.24,h));
  c=mix(c,uZen,smoothstep(.22,.85,h));
  float s=max(dot(d,uSun),0.);
  c+=uSunC*(pow(s,9.)*.10+pow(s,70.)*.20+pow(s,1400.)*1.6)*uGlow;
  return c;
}`;
const GROUND = `
float sm(float t){t=clamp(t,0.,1.);return t*t*(3.-2.*t);}
float hgt(vec2 p){
  float r=length(vec2(p.x*.7,p.y));
  float h=sm((r-8.)/34.)*(sin(p.x*.061+1.3)*cos(p.y*.047-.7)*1.1+sin(p.x*.113-p.y*.083)*.45);
  h+=sin(p.x*.9+p.y*.3)*cos(p.y*.8-p.x*.2)*.05;
  h+=sm((-p.y-38.)/70.)*(3.+2.4*sin(p.x*.031+.6)+1.4*sin(p.x*.073+2.2+p.y*.02)+.5*sin(p.x*.19+p.y*.05));
  return h;
}`;
const SHADE = `
uniform sampler2DShadow uSh; uniform mat4 uSVP; uniform float uShK;
float shade(vec3 w){
  vec3 s=(uSVP*vec4(w,1.)).xyz*.5+.5;
  if(uShK<.01||s.x<0.||s.x>1.||s.y<0.||s.y>1.||s.z>1.) return 1.;
  float z=s.z-.0016,t=1./float(textureSize(uSh,0).x),a=texture(uSh,vec3(s.xy,z))*.2;
  a+=.2*(texture(uSh,vec3(s.xy+vec2(1.4,.5)*t,z))+texture(uSh,vec3(s.xy+vec2(-.5,1.4)*t,z))+texture(uSh,vec3(s.xy+vec2(-1.4,-.5)*t,z))+texture(uSh,vec3(s.xy+vec2(.5,-1.4)*t,z)));
  return mix(1.,a,uShK);
}`;
const NOISE = `
float h13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z);}`;
const QUAD = `out vec2 v; void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;

const SRC = {
  sky: [`
uniform mat4 uInv; uniform vec3 uEye; out vec3 vD; out vec2 v;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;vec4 f=uInv*vec4(p*2.-1.,1.,1.);vD=f.xyz/f.w-uEye;gl_Position=vec4(p*2.-1.,1.,1.);}`, SKY + `
in vec3 vD; in vec2 v; out vec4 o; uniform vec2 uL; uniform float uAsp,uLK,uTime; uniform vec3 uLC;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
void main(){
  vec3 d=normalize(vD); vec3 c=sky(d);
  if(uDay<.4&&d.y>.04){ // жұлдыздар: таң атқан сайын сөнеді
    vec2 q=vec2(atan(d.x,-d.z)*52.,d.y*74.),i=floor(q); float r=h21(i);
    vec2 f=fract(q)-.5-(vec2(h21(i+3.1),h21(i+7.7))-.5)*.7;
    c+=step(.945,r)*smoothstep(.09,.0,length(f))*(.35+.65*sin(uTime*(.6+r)+r*90.)*.5+.3)*smoothstep(.04,.3,d.y)*(1.-uDay/.4)*.5;
  }
  float r=length((v-uL)*vec2(uAsp,1.));
  float g=exp(-r*13.)*1.5+exp(-r*4.4)*.13+smoothstep(.045,.0,r)*3.2;
  c+=uLC*g*uLK;
  float sd=max(dot(d,uSun),0.);
  o=vec4(min(c,vec3(8.)),clamp(g*uLK*.75+pow(sd,60.)*.5*uGlow,0.,1.));
}`],
  ground: [GROUND + `
layout(location=0) in vec2 aP; uniform mat4 uVP; out vec3 vW; out vec3 vN;
void main(){float h=hgt(aP);vW=vec3(aP.x,h,aP.y);float e=.4;
  vN=normalize(vec3(h-hgt(aP+vec2(e,0.)),e,h-hgt(aP+vec2(0.,e))));gl_Position=uVP*vec4(vW,1.);}`, SKY + SHADE + NOISE + `
in vec3 vW; in vec3 vN; out vec4 o; uniform vec3 uEye,uRoot,uTip,uAmb,uLW,uLC; uniform float uLK,uFog,uSunI;
void main(){
  vec3 V=vW-uEye; float d=length(V); vec3 n=normalize(vN);
  float a=vn(vec3(vW.xz*.55,1.)),b=vn(vec3(vW.xz*3.1,4.));
  vec3 c=mix(uRoot,uTip,.12+.30*a+.16*b)*(uAmb+uSunC*uSunI*max(dot(n,uSun)*.8+.2,0.)*shade(vW));
  vec3 l=uLW-vW; c+=mix(uRoot,uTip,.5)*uLC*uLK*3./(1.+dot(l,l)*.22);
  vec3 f=sky(normalize(vec3(V.x,max(V.y,d*.004),V.z)));
  o=vec4(mix(c,f,1.-exp(-pow(d*uFog,1.35))),0.);
}`],
  grass: [SKY + SHADE + `
layout(location=0) in vec2 aV; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
uniform mat4 uVP; uniform vec3 uEye,uRoot,uTip,uAmb,uLW,uLC; uniform float uTime,uPix,uLK,uFog,uSunI,uWind,uBack; uniform vec4 uPtr; out vec3 vC;
void main(){
  float t=aV.y,H=iB.x; vec2 wd=normalize(vec2(1.,.32)); float ph=dot(iA.xz,wd);
  float g1=sin(ph*.34-uTime*1.05+sin(iA.z*.19+uTime*.27)*1.4)*.5+.5, g2=sin(ph*1.6-uTime*2.7+iB.z*6.28);
  float bend=iB.y+(g1*g1*.85+g2*.09)*uWind;
  vec2 dir=normalize(wd+vec2(cos(iA.w),sin(iA.w))*.6);
  vec2 pd=iA.xz-uPtr.xz; float pf=exp(-dot(pd,pd)*.42)*uPtr.w; dir=normalize(mix(dir,normalize(pd+1e-4),min(pf,.9))); bend+=pf*1.1;
  float b=min(bend*t,1.35);
  vec3 p=iA.xyz; p.xz+=dir*sin(b)*t*H*.86; p.y+=cos(b)*t*H;
  vec3 V=p-uEye; float d=length(V); V/=d;
  vec3 s=normalize(cross(V,vec3(0.,1.,0.)));
  float w=mix(.020,.004,t)+.016*smoothstep(.35,.7,t)*smoothstep(1.02,.8,t)*iB.w;   // селеудің үкісі
  p+=s*aV.x*max(w,d*uPix*.55);
  float sh=shade(iA.xyz+vec3(0.,H*.6,0.));
  float back=pow(max(dot(V,uSun),0.),5.);
  vec3 base=mix(uRoot,uTip,t*t*(.45+.55*iB.w));
  vec3 c=base*(uAmb*(.35+.65*t)+uSunC*uSunI*sh*(.22+.35*t)*mix(.5,1.,uDay))+uSunC*uGlow*uBack*back*t*t*.55*mix(.25,1.,sh)*(.4+.6*iB.w);
  vec3 l=uLW-p; c+=mix(base,uTip,.5)*uLC*uLK*(2.2*t+.2)/(1.+dot(l,l)*.16);
  vec3 f=sky(normalize(vec3(V.x,max(V.y,.004),V.z)));
  vC=mix(c,f,1.-exp(-pow(d*uFog,1.35)));
  gl_Position=uVP*vec4(p,1.);
}`, `in vec3 vC; out vec4 o; void main(){o=vec4(vC,0.);}`],
  stone: [`
layout(location=0) in vec3 aC; layout(location=1) in vec3 aN;
layout(location=2) in vec3 iP; layout(location=3) in vec4 iQ; layout(location=4) in vec3 iH; layout(location=5) in vec4 iR; layout(location=6) in vec4 iT;
uniform mat4 uVP; out vec3 vW,vN,vP,vL; flat out vec4 fR,fT; flat out vec3 fH; flat out float fS;
vec3 rot(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
void main(){
  float r=min(.045,min(iH.x,min(iH.y,iH.z))*.8);
  vec3 p=aC*(iH-r)+aN*r; vW=iP+rot(iQ,p); vN=rot(iQ,aN); vP=p; vL=aN; fR=iR; fT=iT; fH=iH; fS=float(gl_InstanceID);
  gl_Position=uVP*vec4(vW,1.);
}`, SKY + SHADE + NOISE + `
in vec3 vW,vN,vP,vL; flat in vec4 fR,fT; flat in vec3 fH; flat in float fS; out vec4 o;
uniform sampler2D uAt; uniform vec3 uEye,uLW,uLC,uAmb,uGnd,uStA,uStB,uWarm,uCold; uniform float uLK,uSunI,uSpot,uLetter,uTime,uFog;
void main(){
  vec3 n=normalize(vN),V=normalize(uEye-vW); float seed=h13(vec3(fS,fS*.37,3.));
  float a=vn(vP*5.5+seed*37.),b=vn(vP*34.+seed*11.),c2=vn(vP*13.+seed*71.);
  vec3 alb=mix(uStA,uStB,a*.55+b*.25+seed*.25)*(.80+.30*b)*(.90+.20*c2);
  n=normalize(n+(vec3(a,b,c2)-.5)*vec3(.16,.16,.10));
  float face=smoothstep(.96,.995,abs(vL.z)),sgn=vL.z<0.?-1.:1.;
  vec2 t=vec2(vP.x*sgn,vP.y)/max(vec2(fT.x*fT.y,fT.x),vec2(1e-4));
  vec2 uv=vec2(mix(fR.x,fR.z,t.x*.5+.5),mix(fR.y,fR.w,.5-t.y*.5));
  float in1=face*step(abs(t.x),.995)*step(abs(t.y),.995)*step(1e-3,fT.x);
  vec2 px=1./vec2(textureSize(uAt,0));
  float g=texture(uAt,uv).r*in1, ge=texture(uAt,uv+px*vec2(-2.,-3.)).r*in1;
  float sh=shade(vW+n*.04), ndl=max(dot(n,uSun),0.);
  float ao=mix(.30,1.,smoothstep(-.2,1.6,vW.y));
  vec3 amb=mix(uGnd,uAmb,n.y*.5+.5)*ao;
  vec3 col=alb*(amb+uSunC*uSunI*ndl*sh);
  vec3 hv=normalize(V+uSun); col+=uSunC*uSunI*sh*pow(max(dot(n,hv),0.),38.)*.16*step(0.,dot(n,uSun));
  float fr=pow(1.-max(dot(n,V),0.),3.5);
  col+=mix(uLow,uHor,.5)*fr*.35*ao+uSunC*uGlow*fr*pow(max(dot(-V,uSun),0.),3.)*.7;
  vec3 L=uLW-vW; float ld=dot(L,L);
  vec3 tone=fT.w<0.?mix(uLC,uWarm,smoothstep(0.,.6,-fT.w)):mix(uLC,uCold,smoothstep(0.,.6,fT.w));
  float near=exp(-dot(L.xy,L.xy)/(2.*uSpot*uSpot));
  col+=(alb*.9+.06)*tone*max(dot(n,normalize(L)),0.)*uLK*9./(1.+ld*.75);       // тастар арасындағы саңылау
  float tk=abs(fT.w);
  col+=tone*tk*(alb*.30+face*(.085+.20*near*uLK))*(1.-uDay*.6);
  float em=fT.z*(.40+2.5*near*uLK)*uLetter;
  col=mix(col,col*mix(.34,.5,uDay),g*(1.-clamp(uLetter*.6,0.,1.)));           // қашалған әріп
  col+=(ge-g)*.10*amb*in1*(1.+uDay*3.);
  col+=tone*em*g;
  // Жазусыз тас — шам: ортасынан жарық көрінеді
  float win=0.; if(fT.x<1e-3){float mh=min(fH.x,fH.y),ed=min(fH.x-abs(vP.x),fH.y-abs(vP.y));win=face*smoothstep(mh*.16,mh*.52,ed);
    float fl=.62+.38*sin(uTime*(.5+seed)+seed*60.);
    col=mix(col,col*.45,win*min(fT.z*2.,1.))+tone*win*fT.z*uLetter*(.30+.42*fl+1.5*near*uLK);}
  float d=length(uEye-vW); vec3 f=sky(normalize(vec3(-V.x,max(-V.y,.004),-V.z)));
  col=mix(col,f,1.-exp(-pow(d*uFog*1.1,2.)));
  o=vec4(min(col,vec3(8.)),clamp((g*.9+win*.35)*fT.z*near*uLK*uLetter,0.,1.));
}`],
  depth: [`
layout(location=0) in vec3 aC; layout(location=1) in vec3 aN; layout(location=2) in vec3 iP; layout(location=3) in vec4 iQ; layout(location=4) in vec3 iH; uniform mat4 uVP;
vec3 rot(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
void main(){float r=min(.045,min(iH.x,min(iH.y,iH.z))*.8);gl_Position=uVP*vec4(iP+rot(iQ,aC*(iH-r)+aN*r),1.);}`, `void main(){}`],
  dust: [`
uniform mat4 uVP; uniform vec3 uEye; uniform float uTime,uPx; uniform vec2 uL; uniform float uAsp; out float vA;
float h(float n){return fract(sin(n*127.1)*43758.5453);}
void main(){
  float i=float(gl_VertexID),t=uTime*(.05+.05*h(i+9.));
  vec3 p=vec3(mix(-13.,13.,fract(h(i)+t*.35)),mix(.1,9.5,fract(h(i+1.7)+t*.22)),mix(-6.,11.,h(i+4.1)));
  p.x+=sin(uTime*.4+i)*.4; gl_Position=uVP*vec4(p,1.);
  vec2 s=gl_Position.xy/gl_Position.w*.5+.5; float r=length((s-uL)*vec2(uAsp,1.));
  vA=(.10+1.3*exp(-r*4.5))*(.5+.5*sin(uTime*(.5+h(i+2.))+i*3.)); float d=distance(p,uEye);
  gl_PointSize=clamp(uPx*(.018+.03*h(i+6.))/d,1.5,9.);
}`, `in float vA; out vec4 o; uniform vec3 uLC; uniform float uK; void main(){float d=length(gl_PointCoord-.5);o=vec4(uLC*vA*uK*smoothstep(.5,.05,d),0.);}`],
  mask: [QUAD, `in vec2 v; out vec4 o; uniform sampler2D uT; uniform vec2 uPx;
void main(){vec4 s=vec4(0.);for(int i=0;i<4;i++){vec4 c=texture(uT,v+(vec2(i&1,i>>1)-.5)*uPx);s.rgb+=min(c.rgb,vec3(5.))*c.a*.25;}o=s;}`],
  ray: [QUAD, `in vec2 v; out vec4 o; uniform sampler2D uT; uniform vec2 uL; uniform float uS,uDec;
void main(){vec2 d=(uL-v)*uS;vec3 a=vec3(0.);float w=1.,s=0.;for(int i=0;i<8;i++){a+=texture(uT,v+d*float(i)).rgb*w;s+=w;w*=uDec;}o=vec4(a/s,1.);}`],
  down: [QUAD, `in vec2 v; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform float uTh;
void main(){vec3 a=texture(uT,v).rgb*4.;
  a+=texture(uT,v+uPx*vec2(-1.,-1.)).rgb+texture(uT,v+uPx*vec2(1.,-1.)).rgb+texture(uT,v+uPx*vec2(-1.,1.)).rgb+texture(uT,v+uPx).rgb; a/=8.;
  if(uTh>0.){a=min(a,vec3(6.));float b=max(a.r,max(a.g,a.b));a*=smoothstep(uTh*.6,uTh*1.8,b);}
  o=vec4(a,1.);}`],
  up: [QUAD, `in vec2 v; out vec4 o; uniform sampler2D uT,uB; uniform vec2 uPx; uniform float uK;
void main(){vec3 a=texture(uT,v+uPx*vec2(-2.,0.)).rgb+texture(uT,v+uPx*vec2(2.,0.)).rgb+texture(uT,v+uPx*vec2(0.,2.)).rgb+texture(uT,v+uPx*vec2(0.,-2.)).rgb;
  a+=2.*(texture(uT,v+uPx*vec2(-1.,1.)).rgb+texture(uT,v+uPx).rgb+texture(uT,v-uPx).rgb+texture(uT,v+uPx*vec2(1.,-1.)).rgb);
  o=vec4(texture(uB,v).rgb+a/12.*uK,1.);}`],
  final: [QUAD, `in vec2 v; out vec4 o; uniform sampler2D uT,uB,uR; uniform float uBl,uRy,uTime,uDay,uAsp,uFade; uniform vec4 uDim; uniform vec2 uL,uDp; uniform sampler2D uD;
vec3 neutral(vec3 c){float s=.76,pk=max(c.r,max(c.g,c.b));if(pk<s)return c;float d=1.-s,np=1.-d*d/(pk+d-s);c*=np/pk;return mix(c,vec3(np),1.-1./(.15*(pk-np)+1.));}
float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec2 q=v-.5;float r2=dot(q*vec2(uAsp*.8,1.),q*vec2(uAsp*.8,1.));vec2 ca=q*r2*.0020;
  vec3 c=vec3(texture(uT,v-ca).r,texture(uT,v).g,texture(uT,v+ca).b);
  float df=1.-smoothstep(0.,.135,v.y);                        // алдыңғы шөп фокустан тыс
  if(df>.01&&uDp.x>0.){vec2 e=uDp*(.6+1.3*df);vec3 b=texture(uD,v).rgb*4.;
    b+=2.*(texture(uD,v+vec2(e.x,0.)).rgb+texture(uD,v-vec2(e.x,0.)).rgb+texture(uD,v+vec2(0.,e.y)).rgb+texture(uD,v-vec2(0.,e.y)).rgb);
    b+=texture(uD,v+e).rgb+texture(uD,v-e).rgb+texture(uD,v+vec2(e.x,-e.y)).rgb+texture(uD,v+vec2(-e.x,e.y)).rgb; c=mix(c,b/16.,min(df*1.6,1.));}
  c+=texture(uB,v).rgb*uBl+texture(uR,v).rgb*uRy*exp(-pow(length((v-uL)*vec2(uAsp,1.))*2.1,1.6));
  c*=1.-r2*.42*(1.-uDay*.8);
  c=mix(c,c*uDim.y,(1.-smoothstep(uDim.x-.12,uDim.x+.30,v.x))*uDim.z);
  if(uDim.w>0.) c*=uDim.w>1.5?.40:mix(1.,.30,1.-smoothstep(.20,.62,v.y));   // тік экран: мәтін астын қараңғылату
  c=neutral(max(c,0.)); c=mix(12.92*c,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
  c=mix(c,c*c*(3.-2.*c),.26*(1.-uDay));
  c+=(h(gl_FragCoord.xy+fract(uTime*.73)*311.)-.5)*mix(.030,.014,uDay);
  o=vec4(c*uFade,1.);
}`],
};

// ══ Тәулік бояулары: 0 — таң алды, .5 — күн шыққан сәт, 1 — күндіз ══
const PAL = [
  { zen: '#060c22', mid: '#142150', low: '#403c74', hor: '#e07f54', cool: '#27305f', sun: '#ff9f58', amb: '#2f3f78', gnd: '#0e1328', root: '#0a1130', tip: '#5f6da3', stA: '#3d4258', stB: '#5d5b72', lc: '#ffd79a' },
  { zen: '#1d3670', mid: '#5468a6', low: '#b98199', hor: '#ffb27e', cool: '#7d7aae', sun: '#ffbe80', amb: '#6475ac', gnd: '#3a3450', root: '#1d2148', tip: '#a7a0c2', stA: '#5a5668', stB: '#857a7d', lc: '#ffdca6' },
  { zen: '#86b2dc', mid: '#b9d3e7', low: '#dde8ef', hor: '#eceff0', cool: '#e2eaf0', sun: '#fff0d2', amb: '#b9cbe0', gnd: '#98968a', root: '#7d8668', tip: '#d6cca4', stA: '#a39c92', stB: '#cfc6b6', lc: '#fff0d0' },
].map(p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, hex(v)])));
const WARM = hex('#ff9a45').map(x => x * 1.15), COLD = hex('#5fb6ff').map(x => x * 1.25);

// ══ Аялдамалар: әр бөлімдегі камера, уақыт және тас күйі ══
// R — объект тұратын экран аймағы (NDC ортасы x,y және жарты ені w, h), M — тік экранда
const STOPS = {
  hero:    { state: 'hero',   yaw: -.40, pitch: .015, tgt: [0, 4.0, 0], box: [7.2, 9.2], fov: 34, R: [.44, -.04, .44, .93], M: [0, .47, .84, .35], T: 0, lk: 1, lp: [-.6, 4.6], push: 1, dim: [.30, .55, .8] },
  check:   { state: 'user',   yaw: .22,  pitch: .04,  tgt: [0, 4.0, 0], box: [6.8, 8.8], fov: 31, R: [.56, 0, .36, .84], M: [0, .52, .84, .40], T: .07, lk: .9, lp: [.4, 4.4], push: 1, dim: [.2, .7, .4] },
  result:  { state: 'rhythm', yaw: -.30, pitch: .05,  tgt: [0, 4.0, 0], box: [9.6, 8.6], fov: 33, R: [.40, .02, .37, .74], M: [0, .52, .84, .34], T: .11, lk: .8, lp: [0, 4], push: .9, dim: [.34, .55, .7] },
  explain: { state: 'hero',   yaw: -.86, pitch: .06,  tgt: [0, 3.2, 0], box: [14, 13], fov: 38, R: [.52, -.16, .42, .8], M: [.1, .1, .9, .62], T: .14, lk: .8, lp: [0, 4], push: .6, dim: [.5, .5, .85], veil: 2 },
  read:    { state: 'read',   yaw: -.80, pitch: .16,  tgt: [0, 3.9, 0], box: [11.4, 9.6], fov: 33, R: [.34, 0, .56, .86], M: [0, .30, .92, .46], T: .17, lk: .8, lp: [0, 4], push: .6, dim: [.26, .5, .85] },
  pair:    { state: 'pair',   yaw: .04,  pitch: .03,  tgt: [-.9, 4.2, 0], box: [13.4, 9.2], fov: 31, R: [.40, -.04, .55, .78], M: [0, .32, .90, .46], T: .21, lk: .40, lp: [0, 1.6], push: .7, dim: [.27, .42, .95] },
  hist:    { state: 'hist',   yaw: .34,  pitch: .07,  tgt: [0, 3.7, 0], box: [12.6, 8.6], fov: 33, R: [.37, 0, .57, .82], M: [0, .30, .92, .42], T: .26, lk: .7, lp: [-1, 3.2], push: .7, dim: [.31, .36, 1] },
  corpus:  { state: 'corpus', yaw: -.26, pitch: .05,  tgt: [0, 3.3, 0], box: [16.4, 8.2], fov: 33, R: [.36, 0, .58, .8], M: [0, .30, .93, .46], T: .31, lk: .6, lp: [-2, 4], push: .7, dim: [.25, .42, .95] },
  scale:   { state: 'scale',  yaw: -.16, pitch: .05,  tgt: [0, 4.1, 0], box: [16.8, 9.0], fov: 33, R: [.36, -.02, .58, .78], M: [0, .30, .92, .46], T: .37, lk: .5, lp: [0, 3.0], push: .6, dim: [.28, .32, 1] },
  letters: { state: 'letters', yaw: 0,   pitch: .03,  tgt: [0, 3.3, 0], box: [18, 4.6], fov: 34, R: [0, .20, .90, .40], boxM: [9, 10.6], tgtM: [0, 5, 0], M: [0, .43, .86, .39], T: .48, lk: .85, lp: [0, 2.9], push: .9, dim: [0, 1, 0] },
  day:     { state: 'seed', yaw: 0,   pitch: .02,  tgt: [0, 5.2, 0], box: [26, 9], fov: 36, R: [0, .1, 1, .9], M: [0, .1, 1, .9], T: 1, lk: .1, lp: [0, 3.4], push: .2, dim: [0, 1, 0] },
  mark:    { state: 'mark',   yaw: 0,    pitch: .03,  tgt: [0, 2.9, 0], box: [16, 6], fov: 33, R: [0, .20, .84, .62], M: [0, .30, .88, .5], T: .05, lk: .7, lp: [0, 3], push: 1, dim: [0, 1, 0] },
};

// ══ Жай функциялар: мәтін ══
const FP = 52, CH = 70, PADX = 9;                         // атластағы қаріп өлшемі, жол биіктігі, шеті
const LH = 1.36, TH = CH / FP / 2, PAD = .40;              // тас биіктігі мен ішкі шеті (қаріп өлшеміне шаққанда)
const FONT = w => `${w} ${FP}px "Inter Variable", "Segoe UI", sans-serif`;
const letters = w => (w.match(/\p{L}/gu) || []).length;
// Сөйлемдерге бөлу мен сөз санын талдағыштың өзі береді: [{ text, n }] → сөз + сөйлем нөмірі
const splitWords = sentences => sentences.flatMap((q, s) => q.text.split(/\s+/).filter(Boolean).map(w => ({ w, s, n: q.n })));

// ══ Сахна ══
let gl, canvas, P = {}, atlas, quality, Qi, running = false, ready = false, dead = false, still = false;
const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');

function program(name) {
  const p = gl.createProgram(), head = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler2DShadow;\n';
  SRC[name].forEach((src, i) => {
    const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    gl.shaderSource(s, head + src); gl.compileShader(s); gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  return { p, loc: {}, name };
}
function check(o) {
  if (gl.getProgramParameter(o.p, gl.LINK_STATUS)) return;
  const logs = gl.getAttachedShaders(o.p).map(s => gl.getShaderInfoLog(s)).filter(Boolean).join('\n');
  throw new Error(`Шейдер «${o.name}»: ${logs || gl.getProgramInfoLog(o.p)}`);
}
function use(o, u) {
  gl.useProgram(o.p);
  for (const k in u) {
    const v = u[k]; if (!(k in o.loc)) o.loc[k] = gl.getUniformLocation(o.p, k);
    const l = o.loc[k]; if (l === null) continue;
    if (typeof v === 'number') gl.uniform1f(l, v);
    else if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v);
    else if (v.length === 4) gl.uniform4fv(l, v); else gl.uniformMatrix4fv(l, false, v);
  }
}
function tex(o, k, unit, t, target) {
  if (!(k in o.loc)) o.loc[k] = gl.getUniformLocation(o.p, k);
  if (o.loc[k] === null) return;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target || gl.TEXTURE_2D, t); gl.uniform1i(o.loc[k], unit);
}

// ── Сөз атласы: әр бірегей сөз бір рет салынады ──
function makeAtlas() {
  const size = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 7, gl.R8, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  const row = document.createElement('canvas'); row.width = size; row.height = CH;
  const c = row.getContext('2d', { willReadFrequently: true });
  const rect = [0, 0, 0, 0], asp = [1], map = new Map(), adv = new Map();
  let x = 4, y = 0, dirty = false, changed = false, base = null;
  const reset = () => { c.fillStyle = '#000'; c.fillRect(0, 0, size, CH); c.fillStyle = '#fff'; c.font = FONT(620); c.textBaseline = 'alphabetic'; };
  const upload = () => {
    if (!dirty) return;
    gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, size, CH, gl.RED, gl.UNSIGNED_BYTE, row);
    dirty = false; changed = true;
  };
  reset();
  return {
    t, rect, asp,
    adv(w) { let a = adv.get(w); if (a === undefined) { a = c.measureText(w).width / FP; adv.set(w, a); } return a; },
    id(w) {
      let i = map.get(w); if (i !== undefined) return i;
      const wd = Math.ceil(this.adv(w) * FP) + PADX * 2;
      if (x + wd + 6 > size) { upload(); y += CH + 2; x = 4; reset(); }
      if (y + CH > size || wd > size) return 0;            // орын бітсе: жазусыз тас
      c.fillText(w, x + PADX, CH * .735);
      i = asp.length; map.set(w, i); asp.push(wd / CH); rect.push(x / size, y / size, (x + wd) / size, (y + CH) / size);
      x += wd + 6; dirty = true; return i;
    },
    /* Тұрақты сөздерден кейінгі орынды белгілеу; атлас толса, пайдаланушы сөздері қайта салынады */
    mark() { upload(); y += CH + 2; x = 4; reset(); base = { y, n: asp.length }; },
    makeRoom() { if (y < size * .64) return; for (const [w, i] of map) if (i >= base.n) map.delete(w); asp.length = base.n; rect.length = base.n * 4; y = base.y; x = 4; dirty = false; reset(); },
    flush() { upload(); if (changed) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); changed = false; } },
  };
}

// ── Тас күйлері ──
const rnd = random(20261217), R1 = new Float32Array(N), R2 = new Float32Array(N), R3 = new Float32Array(N), R4 = new Float32Array(N);
for (let j = 0; j < N; j++) { R1[j] = rnd(); R2[j] = rnd(); R3[j] = rnd(); R4[j] = rnd(); }
const STATE = {};
function put(s, j, x, y, z, hx, hy, hz, o = {}) {
  const b = j * ST;
  s[b] = x; s[b + 1] = y; s[b + 2] = z; s[b + 3] = o.rx || 0; s[b + 4] = o.ry || 0; s[b + 5] = o.rz || 0;
  s[b + 6] = hx; s[b + 7] = hy; s[b + 8] = hz; s[b + 9] = o.glow ?? 1; s[b + 10] = o.tone || 0; s[b + 11] = o.rect || 0; s[b + 12] = o.th || 0; s[b + 13] = o.delay ?? R1[j];
}
function finish(s, used, meta) {                           // жұмсалмаған тастар көршісінің ішіне жиналады
  for (let j = used; j < N; j++) {
    const a = used ? (j % used) * ST : 0, b = j * ST;
    for (let i = 0; i < 6; i++) s[b + i] = s[a + i];
    s[b + 6] = s[b + 7] = s[b + 8] = s[b + 9] = s[b + 11] = s[b + 12] = 0; s[b + 10] = s[a + 10]; s[b + 13] = s[a + 13];
  }
  return Object.assign(s, { used, meta: meta || {} });
}
const fresh = () => new Float32Array(N * ST);
const fit = (id, th, hx) => Math.min(th, hx * .95 / atlas.asp[id]);   // жазу тастан шығып кетпеуі үшін

function stele(words, o) {                                 // мәтін → қаланған тас
  const n = Math.min(words.length, N), adv = words.map(w => atlas.adv(w.w)), st = fresh();
  if (!n) return finish(st, 0, { top: 0, rows: 0 });
  const gapOf = s => Math.min(.06, s * .16), taper = o.taper ?? .84;
  let s = o.max, lines = [], L = 14;                       // тас жоғары қарай сәл жіңішкереді
  const wide = r => o.w * (taper + (1 - taper) * clamp(r / Math.max(L - 1, 1)));
  for (let g = 0; g < 90; g++) {
    lines = []; let cur = [], cw = 0; const gap = gapOf(s);
    for (let i = 0; i < n; i++) {
      const w = (adv[i] + PAD) * s;
      if (cur.length && cw + gap + w > wide(lines.length)) { lines.push([cur, cw]); cur = []; cw = 0; }
      cw += (cur.length ? gap : 0) + w; cur.push([i, w]);
    }
    if (cur.length) lines.push([cur, cw]);
    const same = Math.abs(lines.length - L) < 1; L = lines.length;
    if (lines.length * s * LH > o.h) s *= .97; else if (same) break;
  }
  const lh = s * LH, gap = gapOf(s), top = o.base + lines.length * lh;
  lines.forEach(([ln, cw], r) => {
    const rw = wide(r) + (R3[r] - .5) * .16 * s / .5, gaps = (ln.length - 1) * gap, f = r < lines.length - 1 || cw > rw * .55 ? (rw - gaps) / (cw - gaps) : 1;
    let x = -rw / 2 + (R4[r] - .5) * .10 * s / .5;
    for (const [i, w0] of ln) {
      const w = w0 * f, id = atlas.id(words[i].w);
      put(st, i, x + w / 2, top - (r + .5) * lh, (R1[i] - .5) * .16, w / 2, (lh - gap) / 2, .30 + R2[i] * .09,
        { rx: (R3[i] - .5) * .02, ry: (R4[i] - .5) * .025, rz: (R2[i] - .5) * .008, rect: id, th: fit(id, s * TH, w / 2), delay: (1 - (r + .5) / lines.length) * .72 + R1[i] * .28 });
      x += w + gap;
    }
  });
  return finish(st, n, { top, rows: lines.length, s, w: o.w });
}
function exploded(base, words) {                           // әр сөйлем — бөлек қабат
  const st = fresh(); st.set(base); const last = words[base.used - 1].s, mid = last / 2;
  for (let j = 0; j < base.used; j++) {
    const b = j * ST, k = words[j].s - mid;
    st[b] *= 1.05; st[b + 2] = -k * 1.5; st[b + 8] = .17; st[b + 13] = words[j].s / (last + 1) * .6 + R1[j] * .4;
  }
  return finish(st, base.used, { ...base.meta, order: true });
}
function rows(words, o) {                                  // әр жол — сөйлем, әр тас — сөз; ені әріп санына сай
  const list = []; words.slice(0, o.limit || N).forEach((w, i) => (list[w.s] = list[w.s] || []).push(i));
  const rs = list.filter(Boolean), unit = rs.map(r => r.reduce((a, i) => a + atlas.adv(words[i].w) + PAD + .10, 0));
  const u = Math.min(o.w / Math.max(...unit, 1), o.max || 1), rh = Math.min(o.rh || .5, o.h / rs.length);
  return { rs, unit, u, rh };
}
function putRows(st, words, g, o) {
  const top = o.top, info = [], tiny = Math.min(g.u * TH, g.rh * .36) < .10;   // әріптері оқылмайтын тас жазусыз шамға айналады
  g.rs.forEach((r, k) => {
    const width = g.unit[k] * g.u, y = top - (k + .5) * g.rh; let x = o.side < 0 ? o.x - width : o.x;
    info.push({ words: words[r[0]].n, y, x0: x, x1: x + width });
    r.forEach((i, q) => {
      const w = (atlas.adv(words[i].w) + PAD) * g.u, j = o.from + i, id = atlas.id(words[i].w);
      if (j < N) put(st, j, x + w / 2, y, (R1[j] - .5) * .12, w / 2, g.rh * .40, .20, { tone: o.tone, glow: tiny ? .72 : 1, rect: tiny ? 0 : id, th: tiny ? 0 : fit(id, Math.min(g.u * TH, g.rh * .36), w / 2), delay: k / g.rs.length * .55 + q / r.length * .25 + R1[j] * .2 });
      x += w + .10 * g.u;
    });
  });
  return info;
}
function rhythm(words, tone) {
  const st = fresh(), g = rows(words, { w: 9.2, h: 8, rh: .95, max: .34 }), h = g.rs.length * g.rh;
  const info = putRows(st, words, g, { x: -4.6, top: 4 + h / 2 + .1, from: 0, tone, side: 1 });
  return finish(st, Math.min(words.length, N), { rows: info });
}
function pair(a, b) {                                      // ортақ ось: сол жақта адам, оң жақта AI
  const st = fresh(), ga = rows(a, { w: 7.6, h: 8.1, rh: .45 }), gb = rows(b, { w: 7.6, h: 8.1, rh: .45 });
  gb.u = ga.u; gb.rh = ga.rh;
  const ia = putRows(st, a, ga, { x: -.22, top: 8.25, from: 0, tone: -1, side: -1 });
  const ib = putRows(st, b, gb, { x: .22, top: 8.25, from: a.length, tone: 1, side: 1 });
  return finish(st, Math.min(a.length + b.length, N), { human: ia, ai: ib });
}
function histogram(words) {                                // сөздер әріп саны бойынша бағанға жиналады
  const st = fresh(), col = new Map();
  words.forEach((w, i) => { const n = letters(w.w); if (n) (col.get(n) || col.set(n, []).get(n)).push(i); });
  const keys = [...col.keys()].sort((a, b) => a - b), pitch = Math.min(1.02, 12.2 / keys.length), hx = pitch * .45, tall = Math.max(...[...col.values()].map(c => c.length));
  const rh = Math.min(.34, 7.6 / tall), cols = [];
  words.forEach((w, i) => put(st, i, 0, -1, 0, 0, 0, 0, { glow: 0 }));
  keys.forEach((n, k) => {
    const x = (k - (keys.length - 1) / 2) * pitch, c = col.get(n);
    c.forEach((i, r) => { const id = atlas.id(words[i].w); put(st, i, x, .12 + (r + .5) * rh, (R1[i] - .5) * .08, hx, rh * .43, .24, { rect: id, th: Math.min(rh * .40, hx * .9 / atlas.asp[id]), delay: k / keys.length * .6 + r / tall * .4 }); });
    cols.push({ n, count: c.length, x, top: .12 + c.length * rh });
  });
  return finish(st, words.length, { cols });
}
function corpus(sp) {                                      // 664 мәтін: 462 / 100 / 102; жартысы адам, жартысы AI
  const st = fresh(), p = .345, h = .142, sets = [['train', 22], ['validation', 10], ['test', 6]], gap = 1.35, info = [];
  const width = sets.reduce((a, [, c]) => a + c * p, 0) + gap * 2; let x0 = -width / 2, j = 0;
  sets.forEach(([name, c], g) => {
    const [hu, ai] = sp[name], half = c / 2;
    for (let q = 0; q < hu + ai && j < N; q++, j++) {
      const isAi = q >= hu, m = isAi ? q - hu : q, cx = m % half + (isAi ? half : 0), cy = Math.floor(m / half);
      put(st, j, x0 + (cx + .5) * p, .1 + (cy + .5) * p, (R1[j] - .5) * .07, h, h, h, { tone: isAi ? .8 : -.8, glow: .5, delay: g * .22 + cy / 21 * .4 + R1[j] * .2 });
    }
    const rowsN = Math.ceil(hu / half);
    info.push({ name, n: hu + ai, x: x0 + c * p / 2, x0, x1: x0 + c * p, top: .1 + rowsN * p });
    x0 += c * p + gap;
  });
  return finish(st, j, { sets: info });
}
function scaleState(points, sp) {                          // 102 тест мәтіні өз ұпайының тұсында; астында үйрету мәтіндерінен төселген жол
  const st = fresh(), L = 15.4, p = .37, h = .158, X = s => (s - .5) * L, bins = Array.from({ length: 20 }, () => []), wrong = [];
  points.forEach(([l, s]) => bins[Math.min(19, Math.floor(s * 20))].push([l, s]));
  let j = 0;
  bins.forEach((b, k) => b.sort((a, c) => a[0] - c[0]).forEach(([l, s], q) => {
    const layer = Math.floor(q / 2), cx = q % 2, n = b.length;
    const x = X((k + .5) / 20) + (n > 1 ? (cx - .5) * p : 0), z = (R3[j] - .5) * .05, bad = (s >= .5) !== (l === 1);
    const y = 1.62 + (layer + .5) * p * .93;
    put(st, j, x, y, z, h, h * .92, h, { tone: l ? .9 : -.9, glow: .85, ry: (R1[j] - .5) * .14, delay: .12 + layer * .03 + R2[j] * .25 });
    if (bad) wrong.push({ l, s, p: [x, y, z] });
    j++;
  }));
  const rest = Math.min(N, j + sp.train[0] + sp.train[1] + sp.validation[0] + sp.validation[1]) - j, cols = Math.ceil(rest / 6), pr = (L + .5) / cols;
  for (let q = 0; q < rest; q++, j++) {
    const c = Math.floor(q / 6), r = q % 6, x = -L / 2 - .25 + (c + .5) * pr, s = x / L + .5;
    put(st, j, x, .50 + (r + .5) * .185, (R1[j] - .5) * .05, pr * .42, .078, .36, { glow: .34, tone: s < .35 ? -.75 : s > .65 ? .75 : 0, delay: Math.abs(s - .5) * .7 + r * .03 + R1[j] * .12 });
  }
  return finish(st, j, { X, wrong });
}
function sampled(linesOf, o) {                             // жазуды тас торына түсіру
  const cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true }), F = 220;
  c.font = `${o.weight} ${F}px "Inter Variable", "Segoe UI", sans-serif`;
  const meas = linesOf.map(l => l.map(ch => c.measureText(ch).width)), gapPx = F * o.track;
  const wd = Math.max(...meas.map(m => m.reduce((a, b) => a + b, 0) + gapPx * (m.length - 1))), lhp = F * o.lead;
  cv.width = Math.ceil(wd) + 8; cv.height = Math.ceil(lhp * linesOf.length + F * .3);
  c.font = `${o.weight} ${F}px "Inter Variable", "Segoe UI", sans-serif`; c.fillStyle = '#fff';
  linesOf.forEach((l, r) => { let x = (cv.width - meas[r].reduce((a, b) => a + b, 0) - gapPx * (l.length - 1)) / 2; l.forEach((ch, i) => { c.fillText(ch, x, F * .92 + r * lhp); x += meas[r][i] + gapPx; }); });
  const d = c.getImageData(0, 0, cv.width, cv.height).data;
  let cells = [], g = o.cell;
  for (; g < 60; g += .5) {
    cells = [];
    for (let y = g / 2; y < cv.height; y += g) for (let x = g / 2; x < cv.width; x += g) {
      let s = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = Math.round(x + a * g * .28), Y = Math.round(y + b * g * .28); if (X >= 0 && Y >= 0 && X < cv.width && Y < cv.height) s += d[(Y * cv.width + X) * 4 + 3]; }
      if (s > 9 * 128) cells.push([x, y]);
    }
    if (cells.length <= N - 4) break;
  }
  const ys = cells.map(c => c[1]), y1 = Math.max(...ys), y0 = Math.min(...ys), k = o.w / cv.width, st = fresh(), p = g * k;
  cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  cells.forEach(([x, y], j) => put(st, j, (x - cv.width / 2) * k, o.base + (y1 - y + g / 2) * k, (R1[j] - .5) * p * .5, p * .46, p * .46, p * (.5 + R2[j] * .35), { glow: o.glow, ry: (R3[j] - .5) * .04, delay: x / cv.width * .7 + R1[j] * .3 }));
  return finish(st, cells.length, { top: o.base + (y1 - y0 + g) * k });
}
function scattered() {                                     // бастапқы сәт: тастар шөп арасында жатыр
  const st = fresh();
  for (let j = 0; j < N; j++) { const a = R1[j] * PI * 2, r = 2 + R2[j] * 8; put(st, j, Math.cos(a) * r, -.35, Math.sin(a) * r * .6 + 1, .16, .09, .12, { rx: R3[j] * 3, ry: R4[j] * 6, rz: R1[j] * 3, glow: 0, delay: R1[j] }); }
  return finish(st, N);
}

// ── Геометрия ──
function vao(setup) { const a = gl.createVertexArray(); gl.bindVertexArray(a); const r = setup(); gl.bindVertexArray(null); return { a, ...r }; }
function buffer(data, target, mode) { const b = gl.createBuffer(); gl.bindBuffer(target || gl.ARRAY_BUFFER, b); gl.bufferData(target || gl.ARRAY_BUFFER, data, mode || gl.STATIC_DRAW); return b; }
function attr(loc, size, stride, off, div) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4); if (div) gl.vertexAttribDivisor(loc, div); }
const IS = 18;                                             // дана буфері: pos3 quat4 half3 rect4 misc4
const inst = new Float32Array(N * IS);
let G = {};
function boxGeometry() {
  const v = [], ix = [], k = 2, m = 2 * (k + 1);
  const e = i => i <= k ? [-1, (k - i) / k] : [1, (i - k - 1) / k];
  for (let f = 0; f < 6; f++) {
    const ax = f >> 1, s = f & 1 ? 1 : -1, o = v.length / 6;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const [su, eu] = e(i), [sv, ev] = e(j), c = [0, 0, 0], n = [0, 0, 0], U = (ax + 1) % 3, W = (ax + 2) % 3;
      c[ax] = s; c[U] = su; c[W] = sv; n[ax] = s; n[U] = su * eu; n[W] = sv * ev;
      v.push(...c, ...norm(n));
    }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
      const a = o + j * m + i, b = a + 1, c = a + m, d = c + 1;
      s > 0 ? ix.push(a, b, d, a, d, c) : ix.push(a, d, b, a, c, d);
    }
  }
  return { v: new Float32Array(v), ix: new Uint16Array(ix) };
}
function height(x, z) {
  const r = Math.hypot(x * .7, z);
  return smooth((r - 8) / 34) * (Math.sin(x * .061 + 1.3) * Math.cos(z * .047 - .7) * 1.1 + Math.sin(x * .113 - z * .083) * .45)
    + Math.sin(x * .9 + z * .3) * Math.cos(z * .8 - x * .2) * .05
    + smooth((-z - 38) / 70) * (3 + 2.4 * Math.sin(x * .031 + .6) + 1.4 * Math.sin(x * .073 + 2.2 + z * .02) + .5 * Math.sin(x * .19 + z * .05));
}
const GRASS = 52000;
function plant() {
  const g = new Float32Array(GRASS * 8), rn = random(77), far = tall ? 40 : 18;
  for (let i = 0; i < GRASS; i++) {
    const z = far - Math.pow(rn(), 1.25) * (tall ? 88 : 66), spread = tall ? 8 + (far - z) * .34 : 13 + (far - z) * .60, x = (rn() * 2 - 1) * spread, near = tall ? 0 : smooth((z - 6) / 8);
    const tuft = Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2) * .5 + .5;
    g.set([x, height(x, z) - .04, z, rn() * 6.28, (.42 + rn() * .62 + tuft * .34) * (1 - near * .45), .12 + rn() * .3, rn(), Math.pow(rn(), .7)], i * 8);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, G.grass.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, g);
}
function buildGeometry() {
  const box = boxGeometry(), vb = buffer(box.v), ib = gl.createBuffer(), instB = buffer(inst.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
  G.stone = vao(() => {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, box.ix, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); attr(0, 3, 6, 0); attr(1, 3, 6, 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, instB); attr(2, 3, IS, 0, 1); attr(3, 4, IS, 3, 1); attr(4, 3, IS, 7, 1); attr(5, 4, IS, 10, 1); attr(6, 4, IS, 14, 1);
    return { n: box.ix.length, instB };
  });
  // Жер: алыстаған сайын сирек тор
  const nx = 110, nz = 100, gv = [], gi = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const t = j / nz, u = i / nx * 2 - 1, z = t < .1 ? mix(84, 22, t / .1) : 22 - Math.pow((t - .1) / .9, 2.1) * 190; gv.push(u * Math.abs(u) ** .35 * (26 + t * 190), z); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; gi.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); }
  G.ground = vao(() => { buffer(new Float32Array(gv)); attr(0, 2, 2, 0); buffer(new Uint16Array(gi), gl.ELEMENT_ARRAY_BUFFER); return { n: gi.length }; });
  // Селеу шөп
  const side = [];
  for (let s = 0; s < 4; s++) side.push(-1, s / 4, 1, s / 4); side.push(0, 1);
  G.grass = vao(() => { buffer(new Float32Array(side)); attr(0, 2, 2, 0); const b = buffer(GRASS * 32); attr(1, 4, 8, 0, 1); attr(2, 4, 8, 4, 1); return { n: 9, b }; });
  G.empty = gl.createVertexArray();
}

// ── Кадр буферлері ──
const LEVELS = [
  { mp: .5, msaa: 0, grass: 9000, shadow: 1024, half: 4, dust: 0 },
  { mp: 1.2, msaa: 2, grass: 20000, shadow: 1024, half: 4, dust: 120 },
  { mp: 2.2, msaa: 4, grass: 36000, shadow: 2048, half: 2, dust: 220 },
  { mp: 3.4, msaa: 4, grass: 52000, shadow: 2048, half: 2, dust: 280 },
];
let F = {}, W = 0, H = 0, vw = 0, vh = 0;
function target(w, h, fmt) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt || gl.RGBA16F, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { t, f, w, h };
}
function freeTargets() {
  const drop = o => { if (!o) return; if (o.t) gl.deleteTexture(o.t); if (o.f) gl.deleteFramebuffer(o.f); (o.rb || []).forEach(r => gl.deleteRenderbuffer(r)); };
  [F.ms, F.hdr, F.r0, F.r1, F.sh, ...(F.b || []), ...(F.u || []), ...(F.d || [])].forEach(drop); F = {};
}
function resize() {
  const q = LEVELS[Qi], r = canvas.getBoundingClientRect(); vw = Math.max(1, r.width); vh = Math.max(1, r.height);
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(q.mp * 1e6 / (vw * vh))), w =   // mp — мегапиксель шегі
    Math.round(vw * dpr), h = Math.round(vh * dpr);
  if (w === W && h === H && F.level === Qi) return;
  W = w; H = h; canvas.width = w; canvas.height = h; freeTargets(); F.level = Qi;
  F.hdr = target(w, h);
  const smp = Math.min(q.msaa, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] || 0);
  const c = gl.createRenderbuffer(), d = gl.createRenderbuffer(), f = gl.createFramebuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smp, gl.RGBA16F, w, h);
  gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smp, gl.DEPTH_COMPONENT24, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('кадр буфері толық емес');
  F.ms = { f, rb: [c, d] };
  const rw = Math.ceil(w / q.half), rh = Math.ceil(h / q.half); F.r0 = target(rw, rh); F.r1 = target(rw, rh);
  F.d = Qi ? [target(w >> 1, h >> 1), target(w >> 2, h >> 2)] : [];
  F.b = []; F.u = []; for (let i = 0, bw = w, bh = h; i < 6; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); F.b.push(target(bw, bh)); if (i < 5) F.u.push(target(bw, bh)); }
  const t = gl.createTexture(), sf = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, q.shadow, q.shadow);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  F.sh = { t, f: sf, w: q.shadow };
}

// ── Уақыт сызығы: беттегі [data-stop] бөлімдері ──
let stops = [], pRaw = 0, p = 0, cover = null, tall = null, roomy = null, texts = null;
function adapt() {                                          // тік және жатық экранға бөлек шөп, әріптер және белгілер
  const room = innerWidth > 760;
  if (labels.length && room !== roomy) { labels.forEach(l => l.el.remove()); labels = []; makeLabels(texts); }
  roomy = room;
  const now = innerWidth / innerHeight < .86; if (now === tall) return; tall = now;
  plant();
  STATE.letters = tall ? sampled([[...'ӘҒҚ'], [...'ҢӨҰ'], [...'ҮҺІ']], { weight: 800, track: .10, lead: 1.22, w: 8.4, base: .4, cell: 12, glow: 0 })
    : sampled([[...'ӘҒҚҢӨҰҮҺІ']], { weight: 800, track: .10, lead: 1.22, w: 17.4, base: 1.6, cell: 12, glow: 0 });
}
function measure() {
  const y = scrollY, ih = innerHeight, list = [];
  document.querySelectorAll('[data-stop]').forEach(el => {
    if (el.hidden) return;
    const r = el.getBoundingClientRect(), t = r.top + y, names = el.dataset.stop.split(' ');
    if (names.length > 1) {
      const L = (r.height - ih) / names.length;
      names.forEach((n, i) => list.push({ n, a: t + (i ? i + .30 : -.12) * L, b: t + (i + .78) * L }));
    } else list.push({ n: names[0], a: t - ih * .28, b: Math.max(t - ih * .27, t + r.height - ih * .80) });
  });
  list.forEach((s, i) => { if (i) { s.a = Math.max(s.a, list[i - 1].b + ih * .22); s.b = Math.max(s.b, s.a + 1); } });
  const old = stops.length && stops[Math.min(stops.length - 1, Math.round(p))];
  stops = list; pRaw = locate(y);
  if (old) { const i = stops.findIndex(s => s.n === old.n); if (i < 0 || Math.abs(i - p) > .51) p = pRaw; } else p = pRaw;
  cover = document.querySelector('[data-cover]');
}
function locate(y) {
  if (!stops.length) return 0;
  for (let i = 0; i < stops.length; i++) {
    if (y <= stops[i].b) { if (!i || y >= stops[i].a) return i; const q = stops[i - 1]; return i - 1 + clamp((y - q.b) / (stops[i].a - q.b)); }
  }
  return stops.length - 1;
}

// ── Тінтуір мен жарық ──
const ptr = { x: 0, y: 0, k: 0, last: -1e9, on: false, hit: [0, 0], gx: 0, gz: 0 }, light = { x: 0, y: 4, vx: 0, vy: 0 }, shock = { t: -9, x: 0, y: 0 };
let scan = null, userTone = 0, introT = -1, lastFrame = 0, active = 0, time = 0, cam = null, frames = [], tone = 'night', onTone = null;
const cur = new Float32Array(N * 9), vel = new Float32Array(N * 6);

function camOf(d, asp) {
  const r = tall ? d.M : d.R, box = tall && d.boxM || d.box, tgt = tall && d.tgtM || d.tgt, tan = Math.tan(d.fov * PI / 360), dist = Math.max(box[1] / 2 / (tan * r[3]), box[0] / 2 / (tan * asp * r[2])) + 1;
  return [d.yaw, d.pitch, dist, tgt[0], tgt[1], tgt[2], d.fov, r[0], r[1], d.T, d.lk, d.lp[0], d.lp[1], d.push, d.dim[0], d.dim[1], tall ? 0 : d.dim[2], tall ? d.veil ?? (d.T > .9 ? 0 : 1) : 0];
}
const palette = T => { const i = T < .5 ? 0 : 1, k = i ? (T - .5) * 2 : T * 2, o = {}; for (const n in PAL[0]) o[n] = PAL[i][n].map((v, c) => mix(v, PAL[i + 1][n][c], k)); return o; };

function stateOf(name) { const d = STOPS[name]; return d.state === 'user' ? (STATE.user || STATE.hero) : d.state === 'rhythm' ? (STATE.rhythm || STATE.user || STATE.hero) : STATE[d.state] || STATE.hero; }

function simulate(dt, A, B, k, push, scanY) {
  const head = A.meta.order || B.meta.order ? time * 8 % (STATE.read.used + 14) - 4 : -99;
  const intro = introT < 0 ? 0 : introT, SP = .85, seed = STATE.seed;
  const sAge = time - shock.t, live = !still;
  for (let j = 0; j < N; j++) {
    const a = j * ST, c9 = j * 9, c6 = j * 6;
    const kj = k <= 0 || A === B ? 0 : k >= 1 ? 1 : smoother(k * (1 + SP) - B[a + 13] * SP);
    let x = mix(A[a], B[a], kj), y = mix(A[a + 1], B[a + 1], kj), z = mix(A[a + 2], B[a + 2], kj);
    let rx = mix(A[a + 3], B[a + 3], kj), ry = mix(A[a + 4], B[a + 4], kj), rz = mix(A[a + 5], B[a + 5], kj);
    let hx = mix(A[a + 6], B[a + 6], kj), hy = mix(A[a + 7], B[a + 7], kj), hz = mix(A[a + 8], B[a + 8], kj);
    let glow = mix(A[a + 9], B[a + 9], kj), tn = mix(A[a + 10], B[a + 10], kj);
    const ra = A[a + 11], rb = B[a + 11], second = kj > .5;
    let th = ra === rb ? mix(A[a + 12], B[a + 12], kj) : second ? B[a + 12] * smooth(kj * 2 - 1) : A[a + 12] * smooth(1 - kj * 2);
    const rect = second ? rb : ra, arc = 4 * kj * (1 - kj);
    if (arc > .001) { y += arc * (.3 + R1[j] * 1.3); z += arc * (R2[j] * 4.2 - .8); x += arc * (R3[j] - .5) * 1.6; rx += arc * (R3[j] - .5) * 2.4; ry += arc * (R4[j] - .5) * 3; rz += arc * (R1[j] - .5) * 1.6; }
    if (intro < 1) {
      const d = A[a + 13], q = smoother(clamp(intro * 1.9 - d * .9)), b = 4 * q * (1 - q);
      x = mix(seed[a], x, q); y = mix(seed[a + 1], y, q) + b * 1.1; z = mix(seed[a + 2], z, q) + b * 1.6;
      rx = mix(seed[a + 3], rx, q); ry = mix(seed[a + 4], ry, q); rz = mix(seed[a + 5], rz, q); glow *= q; th *= q;
      const s = smooth(intro * 8 - d * 2); hx = mix(seed[a + 6] * (hx > 0 ? 1 : 0), hx, q) * s; hy = mix(seed[a + 7] * (hy > 0 ? 1 : 0), hy, q) * s; hz = mix(seed[a + 8] * (hz > 0 ? 1 : 0), hz, q) * s;
    }
    if (live) {
      z += Math.sin(time * .7 + R1[j] * 40) * .022 * push;
      if (ptr.k > .01) {
        const dx = x - ptr.hit[0], dy = y - ptr.hit[1], r2 = dx * dx + dy * dy, f = Math.exp(-r2 / 1.7) * ptr.k * push;
        if (f > .004) { const r = Math.sqrt(r2) + .2; z += f * (.75 + R2[j] * .9); x += dx / r * f * .42; y += dy / r * f * .34; rx += -dy * f * .34; ry += dx * f * .34; rz += (R3[j] - .5) * f * .35; glow += f * .5; }
      }
      if (sAge < 2.2) { const r = Math.hypot(x - shock.x, y - shock.y), f = Math.exp(-((r - sAge * 7.5) ** 2) * 1.1) * Math.exp(-sAge * 1.5); z += f * 1.3; glow += f * 1.4; }
      if (scanY !== null) { const f = Math.exp(-((y - scanY) ** 2) * 2.4); z += f * .42; glow += f * 2.2; }
      if (head > -50 && j < STATE.read.used) glow += 1.7 * Math.exp(-((j - head) ** 2) / 7) * (A.meta.order ? B.meta.order ? 1 : 1 - k : k);
    }
    if (dt > 0) {
      const w = 7.5 + R4[j] * 4.5, e = Math.exp(-w * dt), T6 = [x, y, z, rx, ry, rz];
      for (let i = 0; i < 6; i++) { const d = cur[c9 + i] - T6[i], c = vel[c6 + i] + w * d; cur[c9 + i] = T6[i] + (d + c * dt) * e; vel[c6 + i] = (vel[c6 + i] - w * c * dt) * e; }
      const es = 1 - Math.exp(-dt * 9); cur[c9 + 6] += (hx - cur[c9 + 6]) * es; cur[c9 + 7] += (hy - cur[c9 + 7]) * es; cur[c9 + 8] += (hz - cur[c9 + 8]) * es;
    } else { cur[c9] = x; cur[c9 + 1] = y; cur[c9 + 2] = z; cur[c9 + 3] = rx; cur[c9 + 4] = ry; cur[c9 + 5] = rz; cur[c9 + 6] = hx; cur[c9 + 7] = hy; cur[c9 + 8] = hz; }
    const o = j * IS, X = cur[c9 + 3] / 2, Y = cur[c9 + 4] / 2, Z = cur[c9 + 5] / 2, sx = Math.sin(X), cx = Math.cos(X), sy = Math.sin(Y), cy = Math.cos(Y), sz = Math.sin(Z), cz = Math.cos(Z);
    inst[o] = cur[c9]; inst[o + 1] = cur[c9 + 1]; inst[o + 2] = cur[c9 + 2];
    inst[o + 3] = sx * cy * cz + cx * sy * sz; inst[o + 4] = cx * sy * cz - sx * cy * sz; inst[o + 5] = cx * cy * sz + sx * sy * cz; inst[o + 6] = cx * cy * cz - sx * sy * sz;
    inst[o + 7] = Math.max(0, cur[c9 + 6]); inst[o + 8] = Math.max(0, cur[c9 + 7]); inst[o + 9] = Math.max(0, cur[c9 + 8]);
    const q = rect * 4; inst[o + 10] = atlas.rect[q]; inst[o + 11] = atlas.rect[q + 1]; inst[o + 12] = atlas.rect[q + 2]; inst[o + 13] = atlas.rect[q + 3];
    inst[o + 14] = rect ? Math.min(th, inst[o + 8]) : 0; inst[o + 15] = atlas.asp[rect] || 1; inst[o + 16] = Math.max(0, glow); inst[o + 17] = tn;
  }
}

function quad(o, f, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
const lum = c => c[0] * .2126 + c[1] * .7152 + c[2] * .0722;

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const calm = now - active > 15000 || !document.hasFocus(); // ешкім қозғамаса, бейнекартаны үнемдеу
  if (now - lastFrame < (calm ? 30 : 7.5) || document.hidden) return;   // 144–165 Гц экранда әр екінші кадр
  if (hiddenByPage()) { lastFrame = now; placeLabels(null); return; }
  const raw = now - lastFrame; lastFrame = now;
  if (calm) frames = []; else if (raw < 200) { frames.push(raw); if (frames.length >= 50) tune(); }
  render(Math.min(raw / 1000, .05));
}
function hiddenByPage() { if (!cover) return false; const r = cover.getBoundingClientRect(); return r.top <= 0 && r.bottom >= innerHeight; }
function tune() {
  const s = [...frames].sort((a, b) => a - b), med = s[s.length >> 1]; frames = [];
  if (introT >= 1 && med > 24 && Qi > 0) { Qi--; F.level = -1; resize(); document.documentElement.dataset.gl = Qi; }
}

let VP = null, eye = [0, 0, 0], invVP = null;
function render(dt) {
  time += dt; resize();
  const asp = W / H;
  if (introT >= 0 && introT < 1) introT = Math.min(1, introT + dt / 2.5);
  pRaw = locate(scrollY);
  if (dt === 0 || Math.abs(pRaw - p) > 1.6) p = pRaw; else p += (pRaw - p) * (1 - Math.exp(-dt * 7));
  const i = Math.min(stops.length - 1, Math.floor(p)), k = p - i, a = stops[i], b = stops[Math.min(stops.length - 1, i + 1)];
  const ca = camOf(STOPS[a.n], asp), cb = camOf(STOPS[b.n], asp), e = smoother(k), want = ca.map((v, q) => mix(v, cb[q], e));
  if (!cam || dt === 0) cam = want; else { const s = 1 - Math.exp(-dt * 5.5); cam = cam.map((v, q) => v + (want[q] - v) * s); }
  // Камера
  const idle = performance.now() - ptr.last; ptr.k += ((ptr.on && idle < 3500 ? 1 : 0) - ptr.k) * (1 - Math.exp(-dt * 4));
  const T = cam[9], yaw = cam[0] + ptr.x * .055 * ptr.k + (still ? 0 : Math.sin(time * .13) * .018), pitch = cam[1] - ptr.y * .025 * ptr.k, dist = cam[2] * (introT >= 0 && introT < 1 ? 1 + .16 * (1 - smoother(introT)) : 1);
  const cp = Math.cos(pitch), tgt = [cam[3], cam[4], cam[5]];
  eye = [tgt[0] + Math.sin(yaw) * cp * dist, tgt[1] + Math.sin(pitch) * dist, tgt[2] + Math.cos(yaw) * cp * dist]; eye[1] = Math.max(eye[1], height(eye[0], eye[2]) + 1.5);
  const fov = cam[6] * PI / 180, view = lookAt(eye, tgt), proj = perspective(fov, asp, .3, 320, cam[7], cam[8]);
  VP = mul(proj, view); invVP = invert(VP);
  // Жарық (нұр) тастың артында: тінтуірге ереді, ал талдау кезінде жолдарды аралайды
  const hit = planeHit(ptr.x, ptr.y); if (hit) { ptr.hit = [hit[0], hit[1]]; const gh = groundHit(ptr.x, ptr.y); if (gh) { ptr.gx = gh[0]; ptr.gz = gh[1]; } }
  let sy = null, lx = cam[11] + Math.sin(time * .23) * 1.7, ly = cam[12] + Math.sin(time * .31 + 1) * 1.5;
  if (scan) { const q = (performance.now() - scan.t) / scan.ms, top = (STATE.user || STATE.hero).meta.top; sy = mix(top + .7, -.4, q); lx = Math.sin(q * PI * 3) * .8; ly = sy; if (q >= 1) { scan.done(); scan = null; sy = null; } }
  else if (hit && ptr.k > .01) { lx = mix(lx, clamp(hit[0], -7, 7), ptr.k * .85); ly = mix(ly, clamp(hit[1], .4, 8.5), ptr.k * .85); }
  const ls = dt === 0 ? 1 : 1 - Math.exp(-dt * (scan ? 14 : 4.2)); light.x += (lx - light.x) * ls; light.y += (ly - light.y) * ls;
  simulate(dt, stateOf(a.n), stateOf(b.n), k, cam[13], sy);

  // Тәулік
  const c = palette(T), day = smooth((T - .5) * 2), rise = smooth(T * 2);
  const el = mix(mix(-.05, .085, rise), 1.0, day), azm = mix(-yaw + mix(.07, .03, rise), -2.35, day), sun = [Math.sin(azm) * Math.cos(el), Math.sin(el), -Math.cos(azm) * Math.cos(el)];
  const sunI = mix(smooth((T - .12) / .3) * 1.5, 1.9, day), glowK = mix(mix(.8, 1.1, rise), .25, day), LK = cam[10] * (introT < 0 ? 0 : smooth(introT * 1.6)) * (1 - day * .9), LW = [light.x, light.y, -1.1], lp = project(LW);
  const L = [lp[0], lp[1]], fog = mix(mix(.0050, .0082, rise) * clamp(19 / cam[2], .35, 1), .0165, day), letter = mix(1, .05, day);
  const cm = { uZen: c.zen, uMid: c.mid, uLow: c.low, uHor: c.hor, uCool: c.cool, uSunC: c.sun, uSun: sun, uDay: day, uGlow: glowK, uVP: VP, uEye: eye, uTime: time, uLC: c.lc, uLK: LK, uLW: LW, uAmb: c.amb, uRoot: c.root, uTip: c.tip, uFog: fog, uSunI: sunI, uAsp: asp, uL: L };
  // Көлеңке
  const sd = norm([sun[0], Math.max(sun[1], .05), sun[2]]), sc = [0, 3.6, 0], sv = lookAt([sc[0] + sd[0] * 60, sc[1] + sd[1] * 60, sc[2] + sd[2] * 60], sc), sVP = mul(ortho(11.5, 1, 130), sv), shK = clamp(sunI * 1.4) * .9;
  gl.bindBuffer(gl.ARRAY_BUFFER, G.stone.instB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.sh.f); gl.viewport(0, 0, F.sh.w, F.sh.w); gl.clear(gl.DEPTH_BUFFER_BIT);
  if (shK > .01) { use(P.depth, { uVP: sVP }); gl.bindVertexArray(G.stone.a); gl.drawElementsInstanced(gl.TRIANGLES, G.stone.n, gl.UNSIGNED_SHORT, 0, N); }
  // Негізгі көрініс
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.ms.f); gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT);
  const sh = { uSVP: sVP, uShK: shK };
  use(P.stone, { ...cm, ...sh, uGnd: c.gnd, uStA: c.stA, uStB: c.stB, uWarm: WARM, uCold: COLD, uSpot: 1.35, uLetter: letter });
  tex(P.stone, 'uAt', 0, atlas.t); tex(P.stone, 'uSh', 1, F.sh.t);
  gl.bindVertexArray(G.stone.a); gl.drawElementsInstanced(gl.TRIANGLES, G.stone.n, gl.UNSIGNED_SHORT, 0, N);
  gl.disable(gl.CULL_FACE);
  use(P.ground, { ...cm, ...sh }); tex(P.ground, 'uSh', 1, F.sh.t); gl.bindVertexArray(G.ground.a); gl.drawElements(gl.TRIANGLES, G.ground.n, gl.UNSIGNED_SHORT, 0);
  use(P.grass, { ...cm, ...sh, uPix: 2 * Math.tan(fov / 2) / H, uWind: still ? .5 : 1, uBack: mix(.22, .75, rise), uPtr: [ptr.gx, 0, ptr.gz, ptr.k * (1 - day * .5)] }); tex(P.grass, 'uSh', 1, F.sh.t);
  gl.bindVertexArray(G.grass.a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, G.grass.n, LEVELS[Qi].grass);
  gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  use(P.sky, { ...cm, uInv: invVP }); gl.bindVertexArray(G.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (LEVELS[Qi].dust && LK > .02) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); use(P.dust, { ...cm, uPx: H / Math.tan(fov / 2), uK: LK * .55 }); gl.drawArrays(gl.POINTS, 0, LEVELS[Qi].dust); gl.disable(gl.BLEND); }
  gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.hdr.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  // Сәулелер: үш өтім × 8 сынама
  const px = o => [1 / o.w, 1 / o.h];
  use(P.mask, { uPx: px(F.r0) }); tex(P.mask, 'uT', 0, F.hdr.t); quad(P.mask, F.r0.f, F.r0.w, F.r0.h);
  let s0 = F.r0, s1 = F.r1;
  for (const st of [1 / 8, 1 / 64, 1 / 512]) { use(P.ray, { uL: L, uS: st * .94, uDec: Math.pow(.80, st * 8) }); tex(P.ray, 'uT', 0, s0.t); quad(P.ray, s1.f, s1.w, s1.h); [s0, s1] = [s1, s0]; }
  // Алдыңғы шептің бұлыңғырлығы
  let src = F.hdr;
  F.d.forEach(t => { use(P.down, { uPx: px(src), uTh: 0 }); tex(P.down, 'uT', 0, src.t); quad(P.down, t.f, t.w, t.h); src = t; });
  // Жарқыл
  src = F.hdr;
  F.b.forEach((t, q) => { use(P.down, { uPx: px(src), uTh: q ? 0 : .95 }); tex(P.down, 'uT', 0, src.t); quad(P.down, t.f, t.w, t.h); src = t; });
  for (let q = F.u.length - 1; q >= 0; q--) { const t = F.u[q]; use(P.up, { uPx: px(src), uK: .82 }); tex(P.up, 'uT', 0, src.t); tex(P.up, 'uB', 1, F.b[q].t); quad(P.up, t.f, t.w, t.h); src = t; }
  use(P.final, { uBl: mix(.13, .05, day), uRy: mix(1.35, .3, day) * cam[10], uTime: still ? 0 : time, uDay: day, uAsp: asp, uFade: introT < 0 ? 0 : smooth(introT * 3), uL: L, uDp: F.d.length ? px(F.d[1]) : [0, 0], uDim: [cam[14], cam[15], cam[16], cam[17]] });
  if (F.d.length) tex(P.final, 'uD', 3, F.d[1].t);
  tex(P.final, 'uT', 0, F.hdr.t); tex(P.final, 'uB', 1, F.u[0].t); tex(P.final, 'uR', 2, s0.t); quad(P.final, null, W, H);
  gl.bindVertexArray(null);
  const t2 = T > .72 ? 'day' : 'night'; if (t2 !== tone) { tone = t2; if (onTone) onTone(tone); }
  placeLabels({ a: a.n, b: b.n, k });
}
function project(w) { const m = VP, x = m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12], y = m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13], q = m[3] * w[0] + m[7] * w[1] + m[11] * w[2] + m[15]; return [x / q * .5 + .5, y / q * .5 + .5, q]; }
function ray(x, y) {
  if (!invVP) return null; const m = invVP, f = [0, 1, 2, 3].map(r => m[r] * x + m[4 + r] * y + m[8 + r] + m[12 + r]);
  return [f[0] / f[3] - eye[0], f[1] / f[3] - eye[1], f[2] / f[3] - eye[2]];
}
function planeHit(x, y) { const d = ray(x, y); if (!d || Math.abs(d[2]) < 1e-6) return null; const t = -eye[2] / d[2]; return t > 0 ? [eye[0] + d[0] * t, eye[1] + d[1] * t] : null; }
function groundHit(x, y) { const d = ray(x, y); if (!d || d[1] > -1e-6) return null; const t = -eye[1] / d[1]; return [eye[0] + d[0] * t, eye[2] + d[2] * t]; }

// ── Белгілер: сахнадағы нүктеге байланған шағын жазулар ──
let labels = [], box = null;
function label(stop, at, html, dx, dy, cls) {
  const el = document.createElement('div'); el.className = 'anno' + (cls ? ' ' + cls : ''); el.innerHTML = `<i class="anno-line"></i><span class="anno-text">${html}</span>`; box.append(el);
  const l = { stop, at, el, dx, dy, line: el.firstChild, text: el.lastChild, on: null };
  if (dx || dy) { const len = Math.hypot(dx, dy); l.line.style.width = len + 'px'; l.line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`; } else l.line.remove();
  l.text.style.transform = `translate(${dx}px,${dy}px) translate(${dx < 0 ? '-100%' : dx > 0 ? '0' : '-50%'},-50%)`; if (dx < 0) l.text.style.textAlign = 'right';
  labels.push(l); return l;
}
function dropLabels(stop) { labels = labels.filter(l => { if (l.stop === stop) l.el.remove(); return l.stop !== stop; }); }
function placeLabels(s) {
  for (const l of labels) {
    const on = !!s && introT >= 1 && ((s.a === l.stop && s.k < .16) || (s.b === l.stop && s.k > .86)) && !scan;
    if (on !== l.on) { l.on = on; l.el.classList.toggle('on', on); }
    if (!on || !VP) continue;
    const q = project(typeof l.at === 'function' ? l.at() : l.at), x = Math.round(q[0] * vw * 2) / 2, y = Math.round((1 - q[1]) * vh * 2) / 2;
    if (x !== l.x || y !== l.y) { l.x = x; l.y = y; l.el.style.transform = `translate3d(${x}px,${y}px,0)`; }
  }
}

// ══ Сырттан басқару ══
let heroWords = [], userWords = [], onReady = [];
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function redraw() { if (ready && still) requestAnimationFrame(() => { if (!hiddenByPage()) render(0); }); }

const api = {
  available: false,
  /* Бастау: canvas, белгілер қорабы және нақты деректер {human, ai, points, splits} */
  async init(o) {
    canvas = o.canvas; box = o.labels; onTone = o.onTone; still = reducedMq.matches;
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return false;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info'), name = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
    const soft = /swiftshader|llvmpipe|basic render|software/i.test(name), small = Math.min(screen.width, screen.height) < 600;
    if (soft) still = true;
    Qi = soft ? 0 : small || /intel|uhd|iris|adreno|mali|powervr/i.test(name) ? 1 : 3;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); running = false; dead = true; document.documentElement.classList.add('no-gl'); });
    for (const n in SRC) P[n] = program(n);
    await Promise.all([document.fonts.load(FONT(620), 'Қазақ мәтін'), document.fonts.load(FONT(800), 'Әә Nur')]).catch(() => {});
    await new Promise(r => setTimeout(r, 0));
    for (const n in P) check(P[n]);
    buildGeometry(); atlas = makeAtlas();
    heroWords = splitWords(o.human.sentences); const aiWords = splitWords(o.ai.sentences);
    const excerpt = heroWords.filter(w => w.s < 7);
    STATE.seed = scattered();
    STATE.hero = stele(excerpt, { w: 6.2, h: 8.5, max: .50, base: -.35 });
    STATE.read = exploded(STATE.hero, excerpt);
    STATE.pair = pair(heroWords, aiWords);
    STATE.hist = histogram(heroWords);
    STATE.corpus = corpus(o.splits);
    STATE.scale = scaleState(o.points, o.splits);
    texts = o; adapt();
    STATE.mark = sampled([[...'Nur AI']], { weight: 800, track: -.02, lead: 1, w: 14.6, base: .25, cell: 10, glow: .95 });
    atlas.mark(); atlas.flush();
    makeLabels(o);
    measure(); introT = still ? 1 : 0;
    const s = stateOf(stops.length ? stops[Math.round(p)].n : 'hero');
    for (let j = 0; j < N; j++) for (let q = 0; q < 9; q++) cur[j * 9 + q] = (still ? s : STATE.seed)[j * ST + q];
    if (!still) for (let j = 0; j < N; j++) cur[j * 9 + 6] = cur[j * 9 + 7] = cur[j * 9 + 8] = 0;
    resize(); ready = true; api.available = true;
    addEventListener('resize', () => { adapt(); measure(); redraw(); });
    addEventListener('scroll', redraw, { passive: true });
    new ResizeObserver(() => { measure(); redraw(); }).observe(document.body);
    addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = 1 - e.clientY / innerHeight * 2; ptr.last = performance.now(); ptr.on = e.pointerType !== 'touch' && !(e.target.closest && e.target.closest('[data-solid]')); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { ptr.on = false; });
    addEventListener('pointerdown', e => {
      if (e.target.closest && e.target.closest('a,button,input,textarea,label,summary,[data-solid]')) return;
      ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = 1 - e.clientY / innerHeight * 2; const h = planeHit(ptr.x, ptr.y); if (h && !still) { shock.t = time; shock.x = h[0]; shock.y = h[1]; }
    });
    for (const e of ['pointermove', 'scroll', 'keydown', 'pointerdown', 'focus']) addEventListener(e, () => { active = performance.now(); }, { passive: true });
    active = performance.now();
    if (still) { p = pRaw; render(0); } else { running = true; lastFrame = performance.now(); requestAnimationFrame(frame); }
    onReady.splice(0).forEach(f => f());
    return true;
  },
  /* Пайдаланушы мәтіні, сөйлемдерімен: теріп жатқанда тас өседі */
  setText(sentences) {
    if (!atlas) { onReady = [() => api.setText(sentences)]; return; }
    if (dead) return;
    atlas.makeRoom();
    const before = STATE.user ? STATE.user.used : 0; userWords = splitWords(sentences).slice(0, N); userTone = 0; delete STATE.rhythm; dropLabels('result'); dropLabels('check');
    if (!userWords.length) { delete STATE.user; atlas.flush(); redraw(); return; }
    const st = STATE.user = stele(userWords, { w: 6.0, h: 8.2, max: .52, base: -.30 }); atlas.flush();
    if (ready && !still) for (let j = before; j < st.used; j++) { const c = j * 9, a = j * ST; cur[c] = st[a]; cur[c + 1] = st[a + 1] + 3 + R1[j] * 2.5; cur[c + 2] = st[a + 2] + 1.5; cur[c + 6] = cur[c + 7] = cur[c + 8] = 0; }
    if (innerWidth > 760) label('check', () => [-2.4, STATE.user.meta.top, .2], `<b>${sentences.length}</b> сөйлем`, -26, -26);
    redraw();
  },
  /* Талдау кезіндегі жарық: жоғарыдан төмен */
  scan(ms) { if (!ready || still || dead) return Promise.resolve(); return new Promise(done => { scan = { t: performance.now(), ms, done }; setTimeout(() => { if (scan && scan.done === done) { scan = null; done(); } }, ms + 400); }); },
  /* Нәтиже: score — модель ұпайы [0 адам … 1 AI] */
  result(score, kind) {
    if (!ready || !userWords.length || dead) return;
    userTone = kind === 'uncertain' ? 0 : clamp((score - .5) * 2.2, -1, 1);
    const st = STATE.user; for (let j = 0; j < st.used; j++) st[j * ST + 10] = userTone;
    STATE.rhythm = rhythm(userWords, userTone); atlas.flush(); dropLabels('result');
    const rs = STATE.rhythm.meta.rows, big = rs.reduce((a, b) => b.words > a.words ? b : a), low = rs.reduce((a, b) => b.words < a.words ? b : a);
    if (innerWidth > 760) {
      label('result', [big.x1, big.y, .2], `Ең ұзын: <b>${big.words}</b> сөз`, 22, 0);
      if (low !== big) label('result', [low.x1, low.y, .2], `Ең қысқа: <b>${low.words}</b> сөз`, 22, 0);
    }
    measure(); redraw();
  },
  clear() { if (userTone && STATE.user) { for (let j = 0; j < STATE.user.used; j++) STATE.user[j * ST + 10] = 0; userTone = 0; } delete STATE.rhythm; dropLabels('result'); measure(); redraw(); },
  refresh() { if (ready) { measure(); redraw(); } },
  /* Бет сценарийі үшін: ағымдағы аялдама және араның үлесі */
  get progress() { return { stops: stops.map(s => s.n), p: ready ? p : locate(scrollY), raw: locate(scrollY) }; },
  _debug: { STATE, STOPS, get cam() { return cam; }, get q() { return Qi; }, set q(v) { Qi = v; F.level = -1; }, light, ptr, step(n, dt) { for (let i = 0; i < n; i++) render(dt || 1 / 60); }, get frames() { return frames; } },
};

function makeLabels(o) {
  const wide = innerWidth > 760, M = STATE.pair.meta, big = a => a.reduce((x, y) => y.words > x.words ? y : x), low = a => a.reduce((x, y) => y.words <= x.words ? y : x);
  if (wide) label('hero', () => [-2.5, STATE.hero.meta.top, .2], `${esc(o.human.author)}<br>«${esc(o.human.title)}»`, -30, -22);
  // Бір тақырып, екі қолтаңба
  const ha = big(M.human), hl = low(M.human), aa = big(M.ai), al = low(M.ai);
  label('pair', [-.5, 8.5, 0], 'Абай', -1, 0, 'warm big'); label('pair', [.5, 8.5, 0], 'AI', 1, 0, 'cold big');
  if (wide) {
    label('pair', [ha.x0, ha.y, .2], `<b>${ha.words}</b> сөз`, 0, 24, 'warm'); label('pair', [hl.x0, hl.y, .2], `<b>${hl.words}</b> сөз`, -30, 0, 'warm');
    label('pair', [aa.x1, aa.y, .2], `<b>${aa.words}</b> сөз`, 0, 24, 'cold'); label('pair', [al.x1, al.y, .2], `<b>${al.words}</b> сөз`, 30, 0, 'cold');
  }
  // Сөз ұзындығы
  const cols = STATE.hist.meta.cols, top = cols.reduce((a, b) => b.count > a.count ? b : a), last = cols[cols.length - 1];
  label('hist', [top.x, top.top, .2], `${top.n} әріптен тұратын <b>${top.count}</b> сөз`, 0, -26);
  if (wide) label('hist', [last.x, last.top, .2], `Ең ұзын сөз: <b>${last.n}</b> әріп`, 0, -30);
  // Корпус
  const NAME = { train: 'Оқыту', validation: 'Валидация', test: 'Тест' };
  STATE.corpus.meta.sets.forEach(s => label('corpus', [s.x, s.top + .1, 0], `<b>${s.n}</b><br>${NAME[s.name]}`, 0, -30));
  // Шешім шкаласы
  const X = STATE.scale.meta.X; [[0, '0%'], [.35, '35%'], [.65, '65%'], [1, '100%']].forEach(([s, t]) => label('scale', [X(s), .42, .4], t, 0, 20, 'tick'));
  const bad = STATE.scale.meta.wrong, hb = bad.find(w => !w.l), ab = bad.filter(w => w.l).sort((a, b) => b.s - a.s)[0];
  if (hb) label('scale', hb.p, `Адам мәтіні, ${(hb.s * 100).toFixed(0)}%:<br>модель қателесті`, -44, -84, 'warm note');
  if (ab && wide) label('scale', ab.p, `AI мәтіні, ${(ab.s * 100).toFixed(0)}%:<br>модель қателесті`, 0, -70, 'cold note');
}
window.NUR = api;
})();
