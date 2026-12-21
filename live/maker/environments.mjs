// @ts-check
// Render-only Procedural Architectural Environment System (WebGPU & WebGL 2 compatible).
import * as T from 'three';
import { computeBuildingCymaticBounds } from './cymatics-engine.mjs';

const { abs, atan2, cos, floor, hypot, max, min, PI, sin, sqrt } = Math;
const { BufferAttribute: BA, ConeGeometry: Cone, CylinderGeometry: Cyl, PlaneGeometry: Plane } = T;
const RO = Object.freeze({ renderOnly: true, environment: true });
const lo = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

export const DEFAULT_ENVIRONMENT_ID = 'auto';

/** @type {ReadonlyArray<Readonly<{ id: string, label: string, subtitle: string }>>} */
export const ENVIRONMENT_PRESETS=Object.freeze([['auto','Auto (Match Site)','Automatically chooses the site-appropriate landscape'],['acropolis','Mediterranean Acropolis','Terraced limestone cliff, Aegean sea & cypress groves'],['alpine','Sacred Alpine Lake','Snow-dusted granite peaks, glacial mirror lake & pines'],['desert','Desert Monolith & Oasis','Wind-rippled sandstone dunes, mesas & palm oasis'],['grove','Misty Cathedral Grove','Moss-rimmed stone parvis & sunlit woodland perimeter'],['obsidian-void','Obsidian Mirror Void','Dark reflective infinity water plinth for dramatic showcase'],['studio-plinth','Studio Exhibition Plinth','Clean museum pedestal & gallery sweep for model study']].map(([id,label,subtitle])=>Object.freeze({id,label,subtitle})));

const SITE={};
for(const[e,ks]of[['acropolis','rome athens epidaurus istanbul returning-court'],['desert','karnak cordoba hampi pattadakal'],['grove','paris york nara kanheri'],['alpine','branching-hall excavated-terrace adaptive-grammar'],['obsidian-void','cymatic-hall']])for(const k of ks.split(' '))SITE[k]=e;

const PLINTHS = {
  acropolis:[.84,.02,.52,[[0,-.14,-.65,0xd6ccb8],[1.1,-.62,-1.45,0xc7baa3],[2.4,-1.42,-4.2,0xb5a891],[4.2,-4.15,-11.2,0xa3947d]]],
  alpine:[.82,.04,.58,[[0,-.14,-.62,0x999ea3],[1.2,-.6,-1.5,0x80858c],[2.6,-1.48,-4.2,0x666e75]]],
  desert:[.88,.02,.48,[[0,-.14,-.6,0xd1ad80],[1.3,-.58,-1.5,0xbd9466],[2.6,-1.48,-4,0xa88057]]],
  grove:[.87,.02,.48,[[0,-.14,-.48,0xc2bdb0],[6,-.42,-.85,0xadab9e],[7.2,-.82,-4,0x8f9182]]],
  'obsidian-void':[.42,.22,1.05,[[0,-.14,-.45,0x21262e],[1.2,-.42,-1.15,0x171c24],[2.2,-1.12,-4,0x0f141a]]],
  'studio-plinth':[.72,.03,.55,[[0,-.14,-.52,0xe0d9cc],[.65,-.5,-1.35,0xa38261],[1.35,-1.32,-4,0xccc4b8]]],
};
const LIGHT = {
  morning:[[1,1,1],[1,1.02,1.04],0,1,0xcfc8bc,.36], golden:[[1.06,.94,.82],[1.04,.9,.78],-.02,1.15,0xc9bba6,.56],
  chiaroscuro:[[.82,.79,.75],[.76,.8,.86],-.02,1.05,0x9c968d,.54], twilight:[[.42,.48,.62],[.44,.55,.78],-.03,1.25,0x3b4352,.78],
  nocturne:[[.22,.27,.4],[.24,.34,.54],-.04,1.35,0x1d232e,.92], overcast:[[.92,.94,.96],[.86,.9,.94],.06,.86,0xc2c4c6,.28],
};
const SP = {
  cypress:[[0,[.15,.25,2,6],[0,1,0],0x4c3a2b],[0,[.95,.55,3.2,7],[0,3.1,0],0x263928],[0,[.55,.92,3.6,7],[.03,6.4,-.02],0x2f472f],[1,[.56,2.8,7],[0,9.6,0],0x3b5736]],
  pine:[[0,[.16,.28,2.6,6],[0,1.3,0],0x473326],[1,[2.2,3.8,7],[0,3.9,0],0x1e3528],[1,[1.6,3.3,7],[0,6.4,0],0x284532],[1,[.95,2.7,7],[0,8.9,0],0x425c4c]],
  palm:[[0,[.18,.3,4.2,6],[0,2.1,0],0x70593d,0,[.06,0,.07]],[0,[.12,.18,4.6,6],[-.3,6.3,.28],0x7d6445,0,[.08,0,.07]]],
  broadleaf:[[0,[.25,.42,4.6,6],[0,2.3,0],0x4a3a2b],[2,[2.5,1],[0,6.2,0],0x2e4f2e,[1.15,.85,1.1]],[2,[2,1],[1.2,5.6,.7],0x3b5e36,[1,.82,1]],[2,[1.8,1],[-1,6.8,-.6],0x466b3c,[1,.9,1]]],
};

/** @param {string | null | undefined} requestedId @param {string} [proposalId=''] @returns {string} */
export function resolveEnvironmentId(requestedId, proposalId = '') {
  const r = lo(requestedId);
  return r in PLINTHS ? r : (SITE[lo(proposalId)] || 'acropolis');
}

const cl=(v,a,b)=>(v<a?a:v>b?b:v), lp=(a,b,t)=>a+(b-a)*t;
const sm=(a,b,x)=>{const t=cl((x-a)/(b-a||1),0,1);return t*t*(3-2*t);};
const rgb=(h)=>[((h>>16)&255)/255,((h>>8)&255)/255,(h&255)/255];
const mH=(a,b,t)=>{const A=typeof a==='number'?rgb(a):a,B=rgb(b),k=cl(t,0,1);return[lp(A[0],B[0],k),lp(A[1],B[1],k),lp(A[2],B[2],k)];};
const put=(a,i,c)=>{a[i]=cl(c[0],0,1);a[i+1]=cl(c[1],0,1);a[i+2]=cl(c[2],0,1);};
const rng32=(s)=>{let a=s>>>0;return()=>{a=(a+0x6d2b79f5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};};

const n2=(x,z,s=1)=>{const ix=floor(x),iz=floor(z),fx=x-ix,fz=z-iz,ux=fx*fx*(3-2*fx),uz=fz*fz*(3-2*fz),h=(a,b)=>{let k=Math.imul(a,374761393)+Math.imul(b,668265263)+Math.imul(s,1442695041);k=(k^(k>>>13))*1274126177;return((k^(k>>>16))>>>0)/4294967296;};return lp(lp(h(ix,iz),h(ix+1,iz),ux),lp(h(ix,iz+1),h(ix+1,iz+1),ux),uz);};
const fbm=(x,z,oct=4,s=1,r=false)=>{let v=0,a=.5,f=1,n=0;for(let i=0;i<oct;i++){let q=n2(x*f,z*f,s+i*(r?47:31));if(r){q=1-abs(2*q-1);q*=q;}v+=a*q;n+=a;a*=.5;f*=r?2.07:2.03;}return v/(n||1);};

function merge(parts){
  let tot=0,o=0;
  const ls=parts.map(([g0,p,hx,s,r])=>{const g=g0.index?g0.toNonIndexed():g0;if(g!==g0)g0.dispose();if(r)g.rotateX(r[0]).rotateY(r[1]).rotateZ(r[2]);if(s)g.scale(s[0],s[1],s[2]);g.translate(p[0],p[1],p[2]);if(!g.getAttribute('normal'))g.computeVertexNormals();const n=g.getAttribute('position').count;tot+=n;return[g,n,rgb(hx)];});
  const P=new Float32Array(tot*3),N=new Float32Array(tot*3),C=new Float32Array(tot*3),out=new T.BufferGeometry();
  for(const[g,n,c]of ls){P.set(g.getAttribute('position').array,o);N.set(g.getAttribute('normal').array,o);for(let i=0;i<n;i++)C.set(c,o+i*3);o+=n*3;g.dispose();}
  out.setAttribute('position',new BA(P,3));out.setAttribute('normal',new BA(N,3));out.setAttribute('color',new BA(C,3));return out;
}

function speciesGeo(k){
  const G=[Cyl,Cone,T.IcosahedronGeometry],ps=SP[k].map(([t,a,p,hx,s,r])=>[new G[t](...a),p,hx,s,r]);
  if(k==='palm')for(let i=0;i<6;i++){const f=new Cone(.55,3.4,4);f.scale(1,1,.22);f.translate(0,1.5,0);f.rotateX(1.2+(i%2)*.16);f.rotateY((i/6)*PI*2);ps.push([f,[-.46,8.6,.42],i%2?0x3d6633:0x4c783b]);}
  return merge(ps);
}

function mesaGeo(sd){
  const g0=rng32(sd),tR=12+g0()*14,h=24+g0()*21,g=new Cyl(tR,tR*(1.42+g0()*.24),h,10,4),pa=g.getAttribute('position').array,n=pa.length/3,col=new Float32Array(n*3);
  for(let i=0;i<n;i++){let x=pa[i*3],y=pa[i*3+1],z=pa[i*3+2],t=cl((y+h*.5)/h,0,1),a=atan2(z,x),w=.82+.34*n2(cos(a)*2.1+sd,sin(a)*2.1+t*2.2,sd);if(hypot(x,z)>.01){x*=w;z*=w;}pa[i*3]=x;pa[i*3+1]=y+h*.5;pa[i*3+2]=z;put(col,i*3,t>.94?rgb(0xc28f5e):mH(0x9e6340,0xc78c59,t*.8+sin(t*22+sd)*.05));}
  g.setAttribute('color',new BA(col,3));g.computeVertexNormals();return g;
}

/** @param {{ reducedMotion?: boolean }} [opt] */
export function createEnvironmentSystem(opt = {}) {
  const red=Boolean(opt?.reducedMotion),group=new T.Group();
  group.name='cantus-environment';group.userData={renderOnly:true,environment:true};
  let reqId=DEFAULT_ENVIRONMENT_ID,activeId='acropolis',lightId='morning',sunY=.53,el=0,mC=0,iC=0,bKey='',pb=null,geos=[],mats=[],starPts=null;

  const mat=(role,col,r,met=.02,env=.45,vc=false,em=0,ei=0)=>{const m=new T.MeshStandardMaterial({color:col,roughness:r,metalness:met,envMapIntensity:env,vertexColors:vc,...(em?{emissive:em,emissiveIntensity:ei}:{})});m.userData={role,bc:m.color.clone(),br:r,be:env,bg:ei};mats.push(m);return m;};
  const addM=(g,m,n,c=false,rv=true)=>{geos.push(g);const o=new T.Mesh(g,m);o.name=n;o.userData=RO;o.castShadow=c;o.receiveShadow=rv;group.add(o);mC++;return o;};
  const flat=(p,g,m,y,zO,n,rv=true)=>{const o=addM(g,m,n,false,rv);o.rotation.x=-PI/2;o.position.set(p.x,y,p.z+zO);};
  const plane=(p,w,d,y,zO,role,col,r,met,env,n)=>flat(p,new Plane(w,d),mat(role,col,r,met,env),y,zO,n);
  const clear=()=>{group.clear();geos.forEach((g)=>g.dispose());mats.forEach((m)=>m.dispose());geos=[];mats=[];mC=iC=0;starPts=null;};
  function addStarfield(p){
    const count=680,pos=new Float32Array(count*3),col=new Float32Array(count*3),g0=rng32(918273);
    for(let i=0;i<count;i++){
      const u=g0(),v=g0(),th=u*PI*2,sy=.08+Math.pow(v,.72)*.92,sr=sqrt(max(0,1-sy*sy)),R=290;
      pos[i*3]=p.x+cos(th)*sr*R;pos[i*3+1]=p.fy+sy*R;pos[i*3+2]=p.z+sin(th)*sr*R;
      const t=g0(),br=.45+.55*Math.pow(g0(),2.2);
      col[i*3]=br*(t<.35?.76:t>.75?1:.94);col[i*3+1]=br*(t<.35?.88:t>.75?.86:.95);col[i*3+2]=br*(t<.35?1:t>.75?.68:1);
    }
    const sg=new T.BufferGeometry();sg.setAttribute('position',new BA(pos,3));sg.setAttribute('color',new BA(col,3));geos.push(sg);
    const sm=new T.PointsMaterial({size:1.75,sizeAttenuation:false,vertexColors:true,transparent:true,opacity:.92,depthWrite:false,fog:false});mats.push(sm);
    starPts=new T.Points(sg,sm);starPts.name='env-starfield';starPts.userData=RO;starPts.visible=lightId==='nocturne';group.add(starPts);
  }
  const padD=(x,z,p)=>hypot(max(p.x0-x,0,x-p.x1),max(p.z0-z,0,z-p.z1));

  function terrain(p,sz,seg,hFn,cFn,r=.91){
    const g=new Plane(sz,sz,seg,seg);g.rotateX(-PI/2);const pa=g.getAttribute('position').array,n=pa.length/3,gd=(sz/seg)*1.45,mY=p.py-.08;
    for(let i=0;i<n;i++){const lx=pa[i*3],lz=pa[i*3+2],wx=p.x+lx,wz=p.z+lz,rad=hypot(lx,lz),bd=padD(wx,wz,p);let y=hFn(wx,wz,rad,bd);if(!Number.isFinite(y))y=mY;pa[i*3+1]=bd<gd||rad<p.cr?min(y,mY):y;}
    g.computeVertexNormals();const na=g.getAttribute('normal').array,col=new Float32Array(n*3);
    for(let i=0;i<n;i++){const lx=pa[i*3],lz=pa[i*3+2];put(col,i*3,cFn(p.x+lx,p.z+lz,pa[i*3+1],1-cl(na[i*3+1],0,1),hypot(lx,lz)));}
    g.setAttribute('color',new BA(col,3));addM(g,mat('terrain',0xffffff,r,.02,.45,true),'env-terrain').position.set(p.x,0,p.z);
  }

  function scatter(kind,seed,tries,lim,tint,tilt,pick){
    const g0=rng32(seed),ls=[];for(let i=0;i<tries&&ls.length<lim;i++){const it=pick(g0);if(it)ls.push(it);}
    if(!ls.length)return;const g=speciesGeo(kind);geos.push(g);
    const inst=new T.InstancedMesh(g,mat('foliage',0xffffff,.86,.02,.45,true),ls.length),d=new T.Object3D(),c=new T.Color();
    inst.name=`env-${kind}`;inst.userData=RO;inst.castShadow=inst.receiveShadow=true;
    for(let i=0;i<ls.length;i++){const[x,y,z,sx,sy,v]=ls[i];d.position.set(x,y,z);d.rotation.set(tilt?(g0()-.5)*tilt:0,g0()*PI*2,tilt?(g0()-.5)*tilt:0);d.scale.set(sx,sy,sx);d.updateMatrix();inst.setMatrixAt(i,d.matrix);c.setRGB(v*tint[0],v*tint[1],v*tint[2]);inst.setColorAt(i,c);}
    inst.instanceMatrix.needsUpdate=true;if(inst.instanceColor)inst.instanceColor.needsUpdate=true;group.add(inst);mC++;iC+=ls.length;
  }

  const BUILD={
    acropolis(p){
      const sea=p.fy-10.6,h=(wx,wz,r,bd)=>{const lx=wx-p.x,lz=wz-p.z,ce=sm(2,44,bd);let y=p.py-.08-lp(ce,floor(ce*3.6)/3.6,.35)*14.2+(fbm(lx*.028,lz*.028,4,11)-.5)*4.5*sm(4,30,bd);if(r>135){const a=atan2(lz,lx),lb=max(0,sin(a*2.5+.7)*.6+cos(a*4-.4)*.4+.15);y=max(y,sea-1.5+lb*lb*lb*sm(145,195,r)*(1-sm(215,255,r))*(26+22*fbm(lx*.015,lz*.015,3,19,true)));}return y;};
      terrain(p,520,72,h,(wx,wz,y,sl)=>{const n=fbm(wx*.05,wz*.05,3,23);if(y<sea+.9)return rgb(0x57544d);const c=mH(0xc7bda6,0xd9cfb8,n);return sl>.22?mH(c,0xb0997a,sm(.22,.55,sl)):y<p.py-1.2&&y>sea+2.5?mH(c,0x6e7852,sm(.45,.72,n)):c;});
      plane(p,640,640,sea,0,'water',0x1d5a73,.14,.25,1.35,'env-water');
      scatter('cypress',104729,900,90,[.94,1,.92],.06,(g)=>{const a=g()*PI*2,d=p.cr+1+g()*30,x=p.x+cos(a)*d,z=p.z+sin(a)*d,y=h(x,z,d,padD(x,z,p));return y<sea+2.2?null:[x,y-.25,z,.75+g()*.42,.72+g()*.65,.84+g()*.3];});
    },
    alpine(p){
      const lake=p.fy-1.2,sh=max(p.cr+22,68),cwL=max(12,sh-p.sz*.5+8),h=(wx,wz,r,bd)=>{const lx=wx-p.x,lz=wz-p.z,rg=fbm(lx*.011,lz*.011,4,37,true);let y=p.py-.08-sm(1.5,14,bd)*4.8;if(lz>p.sz*.5&&abs(lx)<3.6&&r<sh+12)y=max(y,lake+.25);return max(y,lake-3.6+sm(sh,148,r)*(18+38*rg)+sm(115,225,r)*(32*rg*(.68+.32*sin(atan2(lz,lx)*3+.6))+10*fbm(lx*.032,lz*.032,3,53)));};
      terrain(p,560,80,h,(wx,wz,y,sl)=>{const ry=y-p.fy,n=(fbm(wx*.04,wz*.04,3,61)-.5)*6;if(ry<-.5)return rgb(0x3d454d);let c=mH(0x545e4a,0x6e737d,sm(3,18,ry));if(sl>.28)c=mH(c,0x666e78,sm(.28,.55,sl));return mH(c,0xebf0f7,sm(22+n,31+n,ry)*(1-sm(.36,.62,sl)));},.88);
      addM(new T.BoxGeometry(5.6,1.9,cwL),mat('plinth',0x7c8085,.86,.03,.5),'env-causeway',true,true).position.set(p.x,p.py-1.05,p.z1+cwL*.5-.4);
      plane(p,580,580,lake,0,'water',0x234152,.08,.3,1.5,'env-water');
      scatter('pine',204917,750,120,[.92,1,.96],0,(g)=>{const a=g()*PI*2,d=max(p.cr+4,sh-4)+g()*68,x=p.x+cos(a)*d,z=p.z+sin(a)*d,y=h(x,z,d,padD(x,z,p));return y<lake+.6||y>p.fy+24?null:[x,y-.3,z,.76+g()*.45,.78+g()*.78,.82+g()*.32];});
    },
    desert(p){
      const oY=p.fy-1.05,bZ=max(p.z1-p.z+18,p.cr+10),oZ=(lx)=>bZ+sin(lx*.045)*6.5,h=(wx,wz,r)=>{const lx=wx-p.x,lz=wz-p.z,cd=abs(lz-oZ(lx)),w=fbm(lx*.014,lz*.014,3,71)*3.8;return p.py-.14+sm(p.cr-2,p.cr+36,r)*((1-abs(sin(lx*.036+lz*.019+w)))*10.5+fbm(lx*.012,lz*.012,3,83,true)*11.5+sin(lx*.32+lz*.14+w)*.22)-(1-sm(3.4,11.5,cd))*sm(54,28,abs(lx))*(r>p.cr+1?2.4:0);};
      terrain(p,540,76,h,(wx,wz,y,sl,r)=>{const lx=wx-p.x,lz=wz-p.z,cd=abs(lz-oZ(lx)),n=fbm(wx*.04,wz*.04,3,91);return cd<12&&abs(lx)<52&&r>p.cr+1?mH(0xc9a673,0x75854d,(1-sm(4.5,11.5,cd))*.72):mH(mH(0xd1a66b,0xe8c285,n*.65+cl((y-p.fy)/18,0,.35)),0xad784d,sm(.22,.55,sl));},.93);
      plane(p,118,26,oY,bZ,'water',0x1e7e7a,.12,.22,1.35,'env-oasis');
      const mM=mat('terrain',0xffffff,.91,.02,.42,true);
      for(const[i,a,d]of[[0,-2.55,178],[1,-1.65,212],[2,-.72,168],[3,.42,224],[4,2.32,192]])addM(mesaGeo(301+i*37),mM,`env-mesa-${i}`,true,true).position.set(p.x+cos(a)*d,p.fy-2,p.z+sin(a)*d);
      scatter('palm',319421,320,45,[1,1,.94],.08,(g)=>{const lx=(g()-.5)*96,lz=oZ(lx)+(g()<.5?-1:1)*(5.2+g()*5.8),r=hypot(lx,lz);if(r<p.cr+.5)return null;const x=p.x+lx,z=p.z+lz,y=h(x,z,r);return y<oY+.2?null:[x,y-.2,z,.8+g()*.35,.75+g()*.55,.86+g()*.26];});
    },
    grove(p){
      const h=(wx,wz,r,bd)=>p.py-.12-sm(1.5,9,bd)*.42+sm(p.cr,p.cr+48,r)*(fbm((wx-p.x)*.015,(wz-p.z)*.015,4,107)*14+sm(95,230,r)*9);
      terrain(p,500,64,h,(wx,wz,_y,sl,r)=>{const n=fbm(wx*.045,wz*.045,3,113);let c=mH(0x455e38,0x6e824f,n);if(r>p.cr+18)c=mH(c,0x364d30,sm(p.cr+18,p.cr+65,r)*.45);return mH(c,0x616654,sm(.28,.6,sl)*.5);},.94);
      scatter('broadleaf',411739,480,150,[.92,1,.88],0,(g)=>{const a=g()*PI*2,d=p.cr+2.5+sqrt(g())*118;if(d<p.cr+24&&abs(atan2(sin(a-PI*.5),cos(a-PI*.5)))<.28)return null;const x=p.x+cos(a)*d,z=p.z+sin(a)*d;return[x,h(x,z,d,padD(x,z,p))-.35,z,.85+g()*.75,.95+g()*1.25,.76+g()*.36];});
    },
    'obsidian-void'(p){
      const mY=p.fy-.56,rM=mat('plinth',0x202730,.48,.26,1);
      plane(p,560,560,mY,0,'water',0x0b1016,.06,.42,1.85,'env-mirror');
      for(const[i,dr]of[8,22,48].entries())flat(p,new T.RingGeometry(p.pr+dr,p.pr+dr+.85,72),rM,mY+.03,0,`env-ring-${i}`);
      flat(p,new T.RingGeometry(246,258,96),mat('glow',0x2a1f12,.4,.1,.5,false,0xd4943e,.45),mY+.08,0,'env-glow',false);
    },
    'studio-plinth'(p){plane(p,560,560,p.fy-1.55,0,'studio',0xcfc8bc,.88,.02,.4,'env-sweep');},
  };

  function setLighting(lp0,sun=null){
    const id=lo(typeof lp0==='string'?lp0:lp0?.id);lightId=id in LIGHT?id:'morning';
    if(sun){const sy=Array.isArray(sun)?sun[1]:sun.y;if(Number.isFinite(sy))sunY=sy;}
    const[tM,wM,wr,eM,sH,gw]=LIGHT[lightId],bst=1+(1-cl(sunY,0,1))*.22;
    for(const m of mats){const u=m.userData;if(!u?.role)continue;const r=u.role;if(r==='studio'){m.color.setHex(sH);m.envMapIntensity=u.be*eM;}else if(r==='glow'){m.emissiveIntensity=gw;u.ag=gw;}else{const k=r==='water'?wM:r==='foliage'?[tM[0]*.95,tM[1]*.97,tM[2]*.95]:r==='plinth'?[lp(tM[0],1,.16),lp(tM[1],1,.16),lp(tM[2],1,.16)]:tM;m.color.setRGB(cl(u.bc.r*k[0],0,1),cl(u.bc.g*k[1],0,1),cl(u.bc.b*k[2],0,1));if(r==='water'){m.roughness=cl(u.br+wr,.04,.45);u.ar=m.roughness;m.envMapIntensity=u.be*eM*bst;}else m.envMapIntensity=u.be*eM;}}
    if(starPts)starPts.visible=lightId==='nocturne';
  }

  const getState=()=>({requestedId:reqId,activeId,meshCount:mC,instanceCount:iC,padBounds:pb?{minX:pb.x0,maxX:pb.x1,minZ:pb.z0,maxZ:pb.z1,padY:pb.py,floorY:pb.fy,centerX:pb.x,centerZ:pb.z,spanX:pb.sx,spanZ:pb.sz,padRadius:pb.pr,clearanceRadius:pb.cr}:null});

  function setEnvironment(req=DEFAULT_ENVIRONMENT_ID,mdl=null,lp0=lightId){
    reqId=lo(req)||DEFAULT_ENVIRONMENT_ID;
    const next=resolveEnvironmentId(reqId,mdl?.recipe?.proposalId||mdl?.proposalId||mdl?.meta?.proposalId||''),b=computeBuildingCymaticBounds(mdl),x0=b.minX-4.5,x1=b.maxX+4.5,z0=b.minZ-4.5,z1=b.maxZ+4.5,sx=x1-x0,sz=z1-z0,pr=hypot(sx*.5,sz*.5),key=`${next}|${x0}|${x1}|${z0}|${z1}|${b.floorY}`;
    pb={x0,x1,z0,z1,py:b.floorY-.14,fy:b.floorY,x:b.centerX,z:b.centerZ,sx,sz,pr,cr:pr+6.5};activeId=next;
    if(key!==bKey){clear();const[r,met,env,ts]=PLINTHS[activeId]||PLINTHS['studio-plinth'];addM(merge(ts.map(([e,dt,db,hx])=>[new T.BoxGeometry(sx+e*2,max(.08,dt-db),sz+e*2),[0,pb.fy+db+max(.08,dt-db)*.5,0],hx])),mat('plinth',0xffffff,r,met,env,true),'env-plinth',true,true).position.set(pb.x,0,pb.z);(BUILD[activeId]||BUILD['studio-plinth'])(pb);addStarfield(pb);bKey=key;}
    setLighting(lp0);return getState();
  }

  function update(dt){if(red||!Number.isFinite(dt)||dt<=0)return;el+=cl(dt,0,.1);for(let i=0;i<mats.length;i++){const m=mats[i],u=m.userData;if(u.role==='water')m.roughness=cl((u.ar??u.br)+sin(el*.7+i)*.012,.04,.45);else if(u.role==='glow')m.emissiveIntensity=(u.ag??u.bg)*(.94+.06*sin(el*.55));}}

  return{group,setEnvironment,setLighting,update,getState,dispose:()=>{clear();bKey='';}};
}
