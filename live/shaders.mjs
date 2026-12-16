// Radiance here is display-referred. These are art-directed approximations.
export const vertex = `
varying vec3 p, n;
uniform float motion;
uniform float stations[9];
void main() {
  p=position;
  float span=clamp(-p.z*.1875-.5,0.,8.);
  int k=int(span);
  float disp=mix(stations[k],stations[min(8,k+1)],fract(span));
  p.x+=motion*disp*smoothstep(1.,18.,p.y)*.15;
  n=normal;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
export const common = `
uniform float activity, warmth, still;
uniform vec3 stoneColor, trimColor, skyColor;
float rand(vec2 co){
  vec3 p3=fract(co.xyx*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float sat(float x){return clamp(x,0.,1.);}
float grid(float a,float width){
  float aa=max(fwidth(a),.00001);
  return 1.-smoothstep(width,width+aa,abs(fract(a+.5)-.5));
}
float noise(vec2 x){
  vec2 i=floor(x),u=fract(x);
  u=u*u*(3.-2.*u);
  return mix(mix(rand(i),rand(i+vec2(1,0)),u.x),
             mix(rand(i+vec2(0,1)),rand(i+vec2(1,1)),u.x),u.y);
}
float wash(vec3 x){
  float a=x.z-x.x*.69+x.y*.47;
  float shaft=pow(max(0.,sin(a*1.1781+.9)),6.);
  return .22+.78*shaft;
}
vec3 sky(vec3 dir) {
  float sun=pow(max(0.,dot(dir,normalize(vec3(.55,.24,-.95)))),12.);
  float center=pow(max(0.,dot(dir,normalize(vec3(0.,.16,-1.)))),14.);
  vec3 color=mix(vec3(.87,.72,.54),skyColor,smoothstep(-.12,.63,dir.y));
  return color+vec3(.155,.135,.117)*sun+vec3(.065,.076,.08)*center;
}
vec3 mist(vec3 c,vec3 pos){
  vec3 d=pos-cameraPosition;
  float depth=length(d);
  float haze=1.-exp(-depth*(.014+.013*smoothstep(5.,18.,pos.y)));
  return mix(c,mix(vec3(.23,.37,.46),vec3(.65,.59,.51),warmth*.42),haze);
}`;
export const surface =
    common +
    `
varying vec3 p,n;
uniform int role;
uniform float diag;
void main(){
  vec3 v=normalize(cameraPosition-p);
  vec3 N=normalize(cross(dFdx(p),dFdy(p)));
  if(dot(N,v)<0.)N=-N;
  vec3 sun=normalize(vec3(.85,.86,-.51));
  vec3 altar=normalize(vec3(-p.x,8.7-p.y,-48.-p.z));
  float base=smoothstep(-.3,1.4,p.y);
  float grain=noise(p.xz*2.4+p.y*vec2(.18,3.5))-.5;
  float veins=noise(vec2(p.x+.7*p.z,p.y)*vec2(1.35,6.)+grain*.34)-.5;
  float edge=pow(max(0.,1.-abs(dot(v,N))),3.);
  float isMetal=float(role==1);
  vec3 tint=role==0?stoneColor:role==1?trimColor:vec3(.155,.182,.19);
  float side=smoothstep(3.,11.,abs(p.x));
  vec3 ambient=vec3(.109,.175,.25)+(.086+.084*N.y)*vec3(.69,.82,1.);
  ambient+=vec3(.022,.026,.04)*(1.-side);
  float foot=exp(-.4*p.y)*(.1+pow(max(0.,cos(p.z*1.1781)),6.));
  float spots=.5+.5*cos(p.z*1.1781);
  float halo=pow(max(0.,dot(-v,sun)),4.);
  float shine=max(0.,dot(N,sun))*wash(p)*(.78+side*.3);
  float bounce=max(0.,dot(N,normalize(vec3(-sign(p.x),.45,.35))))*.095;
  float dim=.67+.33*smoothstep(2.,13.,p.y);
  vec3 l=ambient*dim+vec3(1.32,1.09,.76)*(shine+bounce+.13*halo);
  float torch=exp(-.57*abs(p.y-2.8)-1.1*abs(abs(p.x)-5.1))*pow(spots,7.);
  l+=vec3(1.2,.68,.29)*(.15*foot+.03*spots+.18*max(0.,dot(N,altar))+.94*torch);
  l+=vec3(.23,.42,.59)*max(0.,dot(normalize(vec3(-.9,.45,-.12)),N))*.45;
  l*=.63+.38*smoothstep(-3.,8.,p.y+.33*p.x);
  l+=vec3(.55,.59,.65)*pow(max(0.,dot(N,normalize(vec3(sign(p.x),.55,-.25)))),5.)*smoothstep(2.,7.,abs(p.x));
  vec3 c=tint*l*(.69+.31*base+grain*.075+veins*.084);
  float reveal=smoothstep(2.,11.,p.y)*(1.-smoothstep(0.,7.,abs(p.x)));
  c+=tint*reveal*pow(max(0.,dot(N,normalize(vec3(1.,.16,-.45)))),2.)*.18;
  c+=vec3(.55,.32,.105)*torch*pow(max(0.,dot(N,normalize(vec3(-sign(p.x),.1,.6)))),4.);
  c+=vec3(1.,.78,.43)*(edge*(.085+.19*isMetal)+
     pow(max(0.,dot(N,normalize(v+sun))),18.+50.*isMetal)*(.16+.5*isMetal));
  if(role==2){
    float panes=max(grid(p.y*.96,.017),grid((p.z+p.x)*.91,.013));
    float honey=.5+.5*sin(p.y*3.3+p.z*1.8+p.x*2.);
    c=mix(sky(-v)*mix(vec3(.71,.87,.94),vec3(1.,.97,.89),honey),trimColor*.78,panes*.46);
    c+=vec3(.28,.20,.12)*(.22+spots+activity*.15);
    c+=vec3(.62,.44,.28)*smoothstep(42.,47.,-p.z);
  }
  if(role==3)c=mix(vec3(1.,.53,.11),vec3(1.,.95,.68),.2+.8*pow(abs(dot(v,N)),2.))*(1.21+activity*.18);
  if(diag>0.)c=mix(c,vec3(.18,.8,.83),.38*diag);
  gl_FragColor=vec4(mist(c,p),1.);
}`;
export const floorShader =
    common +
    `
varying vec3 p,n;
uniform sampler2D reflection;
uniform vec2 viewport;
uniform float spans[9];
void main(){
  vec2 xz=p.xz;
  float x=abs(xz.x), z=-xz.y;
  vec3 dir=normalize(p-cameraPosition);
  float t=noise(xz*vec2(.63,2.25))-.5;
  float f=noise(xz*vec2(11.,77.))-.5;
  float vein=abs(sin(x*.9+z*1.5+noise(xz*.49)*9.+t*.62));
  float tile=max(grid(x*.72,.0015),grid(z*.6,.0015));
  float fillet=1.-smoothstep(.01,.021+fwidth(x),abs(x-2.42));
  fillet+=1.-smoothstep(.008,.014+fwidth(x),abs(x-2.54));
  float medallion=abs(fract(z*.09375)-.5)*10.667;
  float r=length(vec2(x,medallion));
  fillet+=.7*(1.-smoothstep(.008,.014+fwidth(r),abs(r-1.82)));
  fillet+=.45*(1.-smoothstep(.004,.009+fwidth(r),abs(r-1.69)));
  vec2 uv=gl_FragCoord.xy/viewport;
  uv.y=1.-uv.y;
  vec2 perturb=vec2(t*.002,(t+.36*f)*.019);
  vec3 mir=texture2D(reflection,uv+perturb).rgb;
  mir+=texture2D(reflection,uv+perturb+vec2(0,.003)).rgb;
  mir+=texture2D(reflection,uv+perturb-vec2(0,.004)).rgb;
  mir/=3.;
  vec3 rock=mix(vec3(.062,.096,.109),vec3(.083,.111,.127),smoothstep(2.55,2.56,x));
  rock+=.018*vein+.025*t+.014*f-.04*tile;
  rock+=vec3(.089,.078,.054)*wash(p);
  float wetness=mix(.12,.48,pow(1.-abs(dir.y),3.))+f*.03;
  vec3 c=rock+wetness*mir+fillet*trimColor*.55;
  float dist=length(vec2(x-spans[int(clamp(floor(z*.1875+.5),0.,8.))],(fract(z*.1875+.5)-.5)*5.333));
  c*=.23+.77*smoothstep(.58,2.26,dist);
  c*=1.-smoothstep(10.,13.,x)*.4;
  gl_FragColor=vec4(mist(c,p),1.);
}`;
export const skyShader =
    common +
    `
varying vec3 direction;
void main(){
 vec3 d=normalize(direction);
 vec3 c=sky(d);
 c=mix(vec3(.21,.29,.31),c,smoothstep(-.095,.014,d.y));
 gl_FragColor=vec4(c,1.);
}`;
export const finish =
    common +
    `
uniform sampler2D beauty,zTex;
uniform vec2 viewport;
uniform mat4 inverseProject,world;
uniform float quality,air,grain;
varying vec2 tex;
float depthAt(vec2 uv){return .08*180./(180.-texture2D(zTex,uv).x*179.92);}
void main(){
  vec3 c=texture2D(beauty,tex).rgb;
  vec2 px=1./viewport;
  float depth=depthAt(tex);
  vec4 point=inverseProject*vec4(2.*tex-1.,1.,1.);
  vec3 dir=(world*vec4(point.xyz,0.)).xyz;
  float occlusion=0.;
  vec3 bloom=vec3(0.);
  vec2 delta=vec2(.85,.53);
  for(int j=0;j<8;j++){
    float scale=1.7+3.*float(j%3);
    float dz=depth-depthAt(tex+px*delta*scale);
    occlusion+=smoothstep(.025,.16,dz)*(1.-smoothstep(.2,2.,dz));
    bloom+=max(vec3(0.),texture2D(beauty,tex+px*delta*scale*1.44).rgb-.69);
    bloom+=max(vec3(0.),texture2D(beauty,tex+px*delta*scale*3.7).rgb-.68)*.41;
    delta=vec2(-delta.x*.7374-delta.y*.6755,delta.x*.6755-delta.y*.7374);
  }
  c*=1.-.033*occlusion;
  vec3 source=world[3].xyz;
  float dist=min(55.,depth*length(dir));
  dir=normalize(dir);
  vec3 toRose=vec3(0.,8.7,-47.8)-source;
  float halo=pow(max(0.,dot(dir,normalize(toRose))),74.);
  c+=vec3(.19,.132,.063)*halo*smoothstep(.64,.98,dist/length(toRose))*air;
  float beam=0.;
  float offset=.5+.07*(rand(gl_FragCoord.xy)-.5);
  for(int j=0;j<12;j++){
    vec3 p=source+dir*dist*((float(j)+offset)/12.);
    float b=(p.z-.60*(11.-p.x))*1.1781;
    float gate=smoothstep(6.,8.,p.y+(11.-p.x)*.88)*(1.-smoothstep(11.,14.,p.y+(11.-p.x)*.88));
    beam+=gate*pow(max(0.,-cos(b)),9.)*smoothstep(-1.,7.,p.x+6.);
  }
  c+=vec3(1.,.83,.54)*beam*dist*.00068*air;
  c+=bloom*.052;
  c=mix(c,vec3(.026,.049,.068),.045);
  c=(c-.42)*1.11+.42;
  c*=1.035-.32*dot(tex-.5,tex-.5);
  gl_FragColor=vec4(c+grain*(offset-.5)/8.,1.);
}`;
